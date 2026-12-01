import "server-only";

import { MOTIFS_D_ARRET } from "@/config/reception-microsoft";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant, type TenantTx } from "@/lib/db/tenant";
import {
  RefusDeJeton,
  type IdentiteReliee,
  type Jetons,
  type NatureDuRefus,
  type Renouvellement,
} from "@/lib/comptes-relies/erreurs";
import { RACCORDS_DE_COMPTE, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { JETONS } from "@/lib/comptes-relies/registre";
import { estUnComptePersonnel } from "@/lib/microsoft365/oauth";

/**
 * Le compte relié d'une personne (Microsoft 365, Google, Dropbox) : ses jetons,
 * chiffrés, et leur renouvellement.
 *
 * ── Tout au même endroit ────────────────────────────────────────────────────
 *
 * C'est ICI que le jeton est gardé, et d'ici qu'il est renouvelé — par le même
 * processus qui l'a obtenu, avec les identifiants de l'application. L'ancien
 * écran faisait renouveler par le site du client un jeton que la plateforme
 * avait émis : il n'avait pas de quoi, et aucune liaison n'a jamais tenu.
 *
 * ── Chaque requête porte la PERSONNE ───────────────────────────────────────
 *
 * ⚠️  La base cloisonne par entreprise ; c'est `user_id`, dans chaque requête
 *     ci-dessous, qui cloisonne par personne. Une fonction qui lirait cette
 *     table sans lui donnerait à un salarié l'agenda Outlook de son Dirigeant.
 */

/** Marge avant l'expiration : un jeton qui meurt en cours d'appel ne sert à rien. */
const MARGE_MS = 120_000;

export interface CompteRelie {
  id: string;
  /** L'adresse du compte relié — pas forcément celle de NØDE OS. */
  compte: string;
  nom: string | null;
  relieLe: string;
  portees: string[];
  /** Le fournisseur a refusé le renouvellement : il faut relier de nouveau. */
  rompue: boolean;
  erreur: string | null;
  /**
   * Un compte PERSONNEL Microsoft (outlook.com, hotmail) — relié pour la
   * messagerie seulement, par une autre application. Lu sur son annuaire.
   * Toujours faux chez Google et Dropbox.
   */
  personnel: boolean;
}

interface Ligne {
  id: string;
  compte: string;
  nom: string | null;
  relie_le: Date;
  portees: string[];
  rompue_le: Date | null;
  erreur: string | null;
  annuaire: string;
}

const COLONNES = "id, compte, nom, relie_le, portees, rompue_le, erreur, annuaire";

const enCompte = (l: Ligne): CompteRelie => ({
  id: l.id,
  compte: l.compte,
  nom: l.nom,
  relieLe: l.relie_le.toISOString(),
  portees: l.portees,
  rompue: l.rompue_le !== null,
  erreur: l.erreur,
  // L'annuaire, lui, ne sort pas d'ici : il n'apprend rien de plus à l'écran.
  personnel: estUnComptePersonnel(l.annuaire),
});

export async function compteDe(tenantId: string, userId: string, fournisseur: FournisseurDeCompte): Promise<CompteRelie | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(`SELECT ${COLONNES} FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2`, [userId, fournisseur]),
  );
  return rows[0] ? enCompte(rows[0]) : null;
}

const expiration = (j: Jetons, maintenant: Date) => new Date(maintenant.getTime() + j.dureeSecondes * 1000);

/**
 * Arrête d'office la relève des boîtes Microsoft 365 de cette personne, et dit
 * pourquoi (`mail_releves_microsoft`, `lib/mail/releve-depot.ts`).
 *
 * ⚠️  Les deux écritures vont ensemble, toujours : `mail_boites.entrant` n'est
 *     vrai que pour une boîte réellement relevée — c'est ce drapeau que lit le
 *     reste du produit.
 */
async function arreterLesReleves(tx: TenantTx, userId: string, motif: string): Promise<void> {
  await tx.query(
    `UPDATE mail_releves_microsoft r
        SET arret_motif = $2, passe_debutee_le = NULL
       FROM mail_boites b
      WHERE b.id = r.boite_id AND b.transport = 'microsoft' AND b.proprietaire = $1 AND r.arret_motif IS NULL`,
    [userId, motif.slice(0, 300)],
  );
  await tx.query("UPDATE mail_boites SET entrant = false, updated_at = now() WHERE transport = 'microsoft' AND proprietaire = $1 AND entrant", [userId]);
}

/**
 * Enregistre la liaison qui vient d'aboutir.
 *
 * ⚠️  Si la personne relie un AUTRE compte que le précédent, le
 *     miroir d'agenda repart de zéro : l'identifiant de calendrier et ceux des
 *     événements appartenaient à l'ancienne boîte, et les présenter à la
 *     nouvelle ne rendrait que des refus — ou pire, rien du tout. Le rangement
 *     des documents de même (`lib/rangement`).
 *
 * ⚠️  Et la lecture des rendez-vous S'ARRÊTE : la personne l'avait demandée
 *     pour l'agenda de l'ancien compte. Celui-ci est un autre agenda — peut-être
 *     le sien à titre personnel — et personne n'a demandé à le lire.
 *
 * ⚠️  La relève de sa boîte Microsoft 365 s'arrête de même, et pour une raison
 *     de plus : le nouveau jeton lit une AUTRE boîte que celle où ses messages
 *     étaient copiés.
 *
 * ⚠️  Et les dossiers ouverts à son assistant sont refermés : ils étaient ceux
 *     de l'ancien stockage, et personne n'a coché quoi que ce soit dans le
 *     nouveau.
 */
export async function enregistrerCompte(o: {
  tenantId: string;
  userId: string;
  fournisseur: FournisseurDeCompte;
  identite: IdentiteReliee;
  jetons: Jetons;
  maintenant: Date;
}): Promise<CompteRelie> {
  const { tenantId, userId, fournisseur, identite, jetons } = o;
  if (!jetons.rafraichissement) throw new Error("Liaison sans jeton de renouvellement.");
  const rafraichissement = jetons.rafraichissement;

  return withTenant(tenantId, async (tx) => {
    const avant = await tx.query<{ id: string; identifiant: string; annuaire: string }>(
      "SELECT id, identifiant, annuaire FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2 FOR UPDATE",
      [userId, fournisseur],
    );
    const ancien = avant.rows[0];
    if (ancien && (ancien.identifiant !== identite.identifiant || ancien.annuaire !== identite.annuaire)) {
      await tx.query("DELETE FROM agenda_miroir_elements WHERE compte_id = $1", [ancien.id]);
      await tx.query(
        "UPDATE agenda_miroirs SET calendrier = NULL, a_jour = 0, arret_motif = NULL, maj_le = now() WHERE compte_id = $1",
        [ancien.id],
      );
      // Le rangement des documents aussi : le dossier, ses sous-dossiers et la
      // liste de ce qui a été déposé appartenaient à l'ANCIEN stockage. Tout
      // repart de son point de départ, dans le nouveau.
      await tx.query("DELETE FROM rangement_fichiers WHERE tenant_id IN (SELECT tenant_id FROM rangements WHERE compte_id = $1)", [ancien.id]);
      await tx.query(
        `UPDATE rangements
            SET racine = NULL, lien = NULL, dossiers = '{}'::jsonb, curseurs = '{}'::jsonb, arret_motif = NULL, maj_le = now()
          WHERE compte_id = $1`,
        [ancien.id],
      );
      await tx.query("DELETE FROM rendezvous_lectures WHERE compte_id = $1", [ancien.id]);
      // Les dossiers ouverts à l'assistant de même (`lib/dossiers`) : leurs
      // identifiants sont ceux de l'ANCIEN stockage. Les garder ferait chercher
      // dans le nouveau des dossiers qui n'y existent pas — ou, pire, qui y
      // portent par hasard le même identifiant.
      await tx.query("DELETE FROM dossiers_ouverts WHERE compte_id = $1", [ancien.id]);
      // La relève de sa boîte aussi (`lib/mail/releve*`) : le jeton qui arrive
      // lit une AUTRE boîte, et la relever copierait le courrier de l'une dans
      // la boîte de l'autre.
      if (fournisseur === "microsoft") await arreterLesReleves(tx, userId, MOTIFS_D_ARRET.compte);
    }

    const { rows } = await tx.query<Ligne>(
      `INSERT INTO comptes_relies
         (tenant_id, user_id, fournisseur, compte, nom, identifiant, annuaire, portees,
          jeton_acces, acces_expire_le, jeton_rafraichissement)
       VALUES ($1, $2, $11, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (user_id, fournisseur) DO UPDATE SET
         compte = EXCLUDED.compte,
         nom = EXCLUDED.nom,
         identifiant = EXCLUDED.identifiant,
         annuaire = EXCLUDED.annuaire,
         portees = EXCLUDED.portees,
         jeton_acces = EXCLUDED.jeton_acces,
         acces_expire_le = EXCLUDED.acces_expire_le,
         jeton_rafraichissement = EXCLUDED.jeton_rafraichissement,
         relie_le = now(),
         maj_le = now(),
         rompue_le = NULL,
         erreur = NULL
       RETURNING ${COLONNES}`,
      [
        tenantId,
        userId,
        identite.compte.slice(0, 254),
        identite.nom?.slice(0, 200) ?? null,
        identite.identifiant.slice(0, 80),
        identite.annuaire.slice(0, 80),
        jetons.portees,
        encryptSecret(jetons.acces),
        expiration(jetons, o.maintenant),
        encryptSecret(rafraichissement),
        fournisseur,
      ],
    );
    return enCompte(rows[0]);
  });
}

/**
 * Supprime la liaison, jetons compris. Le miroir d'agenda part avec (cascade).
 *
 * Le jeton de renouvellement est RENDU à l'appelant, déchiffré, pour le seul
 * usage qui reste : le faire révoquer chez le fournisseur quand celui-ci le
 * permet (Google). Microsoft n'offre pas de quoi révoquer un jeton isolé : le
 * nôtre est détruit ici, et cesse d'exister où que ce soit d'utilisable — la
 * personne peut en plus retirer NØDE OS de ses applications
 * (myapps.microsoft.com), l'écran le lui dit.
 *
 * @returns `null` si rien n'était relié.
 */
export async function delierCompte(
  tenantId: string,
  userId: string,
  fournisseur: FournisseurDeCompte,
): Promise<{ rafraichissement: string | null } | null> {
  const { rows } = await withTenant(tenantId, async (tx) => {
    const supprime = await tx.query<{ jeton_rafraichissement: string }>(
      "DELETE FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2 RETURNING jeton_rafraichissement",
      [userId, fournisseur],
    );
    // Sans jeton, plus rien ne relève sa boîte : on le dit TOUT DE SUITE, dans
    // la même transaction, plutôt que de laisser la prochaine passe le découvrir
    // — d'ici là la boîte passerait encore pour « relevée ».
    if (supprime.rows[0] && fournisseur === "microsoft") await arreterLesReleves(tx, userId, MOTIFS_D_ARRET.delie);
    return supprime;
  });
  if (!rows[0]) return null;
  try {
    return { rafraichissement: decryptSecret(rows[0].jeton_rafraichissement) };
  } catch {
    // Illisible (clé changée) : la liaison est supprimée, c'est ce qui compte.
    return { rafraichissement: null };
  }
}

/** La liaison n'est pas utilisable, et la personne doit agir : relier de nouveau, ou faire approuver. */
export class LiaisonInutilisable extends Error {
  readonly nature: "absente" | Extract<NatureDuRefus, "rompue" | "accord">;

  constructor(nature: "absente" | Extract<NatureDuRefus, "rompue" | "accord">, message: string) {
    super(message);
    this.name = "LiaisonInutilisable";
    this.nature = nature;
  }
}

export interface JetonEtCompte {
  jeton: string;
  compteId: string;
  portees: string[];
}

/**
 * Un jeton d'accès utilisable pour le compte de CETTE personne, renouvelé sous
 * verrou s'il le faut.
 *
 * ── Le verrou ───────────────────────────────────────────────────────────────
 *
 * La ligne est prise par `SELECT … FOR UPDATE`, le jeton renouvelé, le nouveau
 * couple ÉCRIT, et seulement alors le jeton est rendu. Deux renouvellements
 * concurrents — l'écran d'un côté, la passe de fond de l'autre — ne produisent
 * donc qu'un appel : le second attend, puis lit un jeton déjà frais. La
 * transaction reste ouverte pendant un appel réseau, ce que ce dépôt évite
 * ailleurs ; ici c'est le verrou qui est recherché, et l'appel est borné à
 * quinze secondes (même dessin que la facturation électronique).
 *
 * ── Ce qui marque la liaison « rompue », et ce qui ne le fait PAS ──────────
 *
 * ⚠️  Seul un refus qui concerne CE compte (`rompue`, `accord`) la marque. Un
 *     refus de notre application (secret expiré) ou une panne de Microsoft la
 *     laissent intacte : marquer rompues toutes les liaisons le jour où notre
 *     secret expire obligerait chaque client à relier de nouveau, pour une
 *     panne qui se répare chez nous en deux minutes.
 *
 * @throws LiaisonInutilisable la personne doit agir.
 * @throws RefusDeJeton      nature `application` ou `passager` : rien à lui demander.
 */
export async function jetonValide(
  tenantId: string,
  userId: string,
  fournisseur: FournisseurDeCompte,
  maintenant: Date = new Date(),
  o: { renouvellement?: Renouvellement; forcer?: boolean } = {},
): Promise<JetonEtCompte> {
  const raccord = JETONS[fournisseur];
  type Issue =
    | { ok: true; rendu: JetonEtCompte }
    | { ok: false; refus: "absente" | "rompue" | "accord" }
    | { ok: false; refus: "deja"; message: string };

  const issue = await withTenant(tenantId, async (tx): Promise<Issue> => {
    const { rows } = await tx.query<{
      id: string;
      annuaire: string;
      portees: string[];
      jeton_acces: string;
      acces_expire_le: Date;
      jeton_rafraichissement: string;
      rompue_le: Date | null;
      erreur: string | null;
    }>(
      `SELECT id, annuaire, portees, jeton_acces, acces_expire_le, jeton_rafraichissement, rompue_le, erreur
         FROM comptes_relies
        WHERE user_id = $1 AND fournisseur = $2
        FOR UPDATE`,
      [userId, fournisseur],
    );
    const l = rows[0];
    if (!l) return { ok: false, refus: "absente" };
    if (l.rompue_le) return { ok: false, refus: "deja", message: l.erreur ?? raccord.messages.rompue };

    if (!o.forcer && l.acces_expire_le.getTime() - maintenant.getTime() > MARGE_MS) {
      return { ok: true, rendu: { jeton: decryptSecret(l.jeton_acces), compteId: l.id, portees: l.portees } };
    }

    // L'application qui a relié CE compte : celle des comptes personnels, pour
    // une boîte outlook.com — l'annuaire gardé avec la liaison le dit.
    const identifiants = await raccord.identifiants({ annuaire: l.annuaire });
    if (!identifiants) throw new RefusDeJeton("application", "identifiants_absents");

    let frais: Jetons;
    try {
      frais = await (o.renouvellement ?? raccord.renouveler)({
        clientId: identifiants.clientId,
        clientSecret: identifiants.clientSecret,
        annuaire: l.annuaire,
        rafraichissement: decryptSecret(l.jeton_rafraichissement),
        portees: raccord.porteesDeRenouvellement(l.portees),
      });
    } catch (err) {
      if (err instanceof RefusDeJeton && (err.nature === "rompue" || err.nature === "accord")) {
        return { ok: false, refus: err.nature };
      }
      throw err;
    }

    await tx.query(
      `UPDATE comptes_relies
          SET jeton_acces = $2, acces_expire_le = $3, jeton_rafraichissement = $4,
              portees = $5, maj_le = now()
        WHERE id = $1`,
      [
        l.id,
        encryptSecret(frais.acces),
        expiration(frais, maintenant),
        // Microsoft en rend un neuf à chaque usage ; à défaut, on garde l'ancien.
        frais.rafraichissement ? encryptSecret(frais.rafraichissement) : l.jeton_rafraichissement,
        frais.portees.length > 0 ? frais.portees : l.portees,
      ],
    );
    return {
      ok: true,
      rendu: { jeton: frais.acces, compteId: l.id, portees: frais.portees.length > 0 ? frais.portees : l.portees },
    };
  });

  if (issue.ok) return issue.rendu;
  if (issue.refus === "absente") {
    throw new LiaisonInutilisable("absente", `Aucun compte ${RACCORDS_DE_COMPTE[fournisseur].nom} n'est relié.`);
  }
  if (issue.refus === "deja") throw new LiaisonInutilisable("rompue", issue.message);

  // ⚠️  Marquée dans une AUTRE transaction, et c'est le point : lever une erreur
  //     dans la première l'annulerait tout entière — la marque partirait avec,
  //     et la passe de fond retenterait un jeton mort toutes les cinq minutes.
  const message = raccord.messages[issue.refus];
  await marquerRompue(tenantId, userId, fournisseur, message);
  throw new LiaisonInutilisable(issue.refus, message);
}

export async function marquerRompue(tenantId: string, userId: string, fournisseur: FournisseurDeCompte, message: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE comptes_relies SET rompue_le = now(), erreur = $2, maj_le = now()
        WHERE user_id = $1 AND fournisseur = $3 AND rompue_le IS NULL`,
      [userId, message.slice(0, 300), fournisseur],
    ),
  );
}

// ── L'approbation de l'administrateur (Microsoft 365 seulement) ─────────────

export interface Approbation {
  approuveLe: string;
  /** Les fonctions que l'approbation couvrait (« agenda », « courrier »). */
  usages: string[];
}

export async function approbationDe(tenantId: string): Promise<Approbation | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ approuve_le: Date; usages: string[] }>(
      "SELECT approuve_le, usages FROM comptes_relies_approbations WHERE tenant_id = $1 AND fournisseur = 'microsoft'",
      [tenantId],
    ),
  );
  return rows[0] ? { approuveLe: rows[0].approuve_le.toISOString(), usages: rows[0].usages ?? [] } : null;
}

/**
 * Note que l'administrateur a approuvé.
 *
 * ⚠️  Une INFORMATION pour l'écran, jamais une autorisation : elle est écrite
 *     sur la foi d'un paramètre d'adresse. Voir la migration 061.
 */
export async function noterApprobation(tenantId: string, annuaire: string | null, usages: readonly string[]): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      // Les fonctions approuvées S'AJOUTENT à celles d'avant : chez Microsoft,
      // une approbation ne retire pas la précédente.
      `INSERT INTO comptes_relies_approbations (tenant_id, fournisseur, annuaire, usages)
       VALUES ($1, 'microsoft', $2, $3::text[])
       ON CONFLICT (tenant_id, fournisseur) DO UPDATE
         SET annuaire = EXCLUDED.annuaire,
             usages = ARRAY(SELECT DISTINCT u FROM unnest(comptes_relies_approbations.usages || EXCLUDED.usages) AS u ORDER BY u),
             approuve_le = now()`,
      [tenantId, annuaire?.slice(0, 80) ?? null, [...usages]],
    ),
  );
}

/** Combien de liaisons les fournisseurs ont refusées, en travers du parc — pour l'exploitant. */
export async function liaisonsRompues(): Promise<number> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ n: string }>(
      "SELECT count(*) AS n FROM comptes_relies WHERE rompue_le IS NOT NULL",
    ),
  );
  return Number(rows[0]?.n ?? 0);
}
