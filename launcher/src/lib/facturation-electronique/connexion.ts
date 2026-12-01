import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import {
  ErreurPlateforme,
  adresseDeConsentement,
  jetonDApplication,
  rafraichir,
  revoquer,
  type EntreprisePlateforme,
  type JetonsPlateforme,
} from "@/lib/facturation-electronique/superpdp";
import type { PlanId } from "@/config/plans";
import { decisionAcces, espaceProprietaire } from "@/lib/facturation-electronique/ouverture";

/**
 * La connexion d'une entreprise à sa plateforme agréée : consentement OAuth,
 * jetons chiffrés, renouvellement.
 *
 * ── Le piège de cette intégration : le jeton qui tourne ─────────────────────
 *
 * OAuth 2.1 REMPLACE le jeton de rafraîchissement à chaque usage. Deux
 * renouvellements concurrents — l'écran d'un côté, la tâche de fond de l'autre —
 * et le second présente un jeton déjà consommé : la plateforme le refuse, la
 * connexion est perdue, le client doit la refaire. Et cela n'arrive qu'à la
 * minute où les deux tombent ensemble, donc jamais en essai.
 *
 * `jetonValide` prend donc la ligne de l'entreprise sous `SELECT … FOR UPDATE`,
 * renouvelle, ÉCRIT le nouveau couple, et seulement alors rend le jeton. Le
 * second appelant attend le verrou, puis lit un jeton déjà frais.
 *
 * ⚠️  La transaction reste ouverte pendant un appel réseau, ce que ce dépôt
 *     évite partout ailleurs. Ici c'est le verrou qui est recherché, et l'appel
 *     est borné à vingt secondes.
 */

/** Marge avant l'expiration : un jeton qui meurt en cours d'appel ne sert à rien. */
const MARGE_MS = 90_000;

export type ModeConnexion = "autorisation" | "application";

export interface ConnexionPlateforme {
  /** Comment l'espace a été relié — l'écran le dit, et le renouvellement en dépend. */
  mode: ModeConnexion;
  entrepriseId: number;
  entrepriseNom: string;
  entrepriseNumero: string;
  environnement: "sandbox" | "production";
  connecteLe: string;
  derniereSynchro: string | null;
  erreur: string | null;
  /** La plateforme a refusé le jeton : la connexion est à refaire. */
  rompue: boolean;
}

interface LigneConnexion {
  mode: string;
  entreprise_id: string;
  entreprise_nom: string;
  entreprise_numero: string;
  environnement: "sandbox" | "production";
  connecte_le: Date;
  derniere_synchro: Date | null;
  erreur: string | null;
  rompue_le: Date | null;
}

export async function lireConnexion(tenantId: string): Promise<ConnexionPlateforme | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<LigneConnexion>(
      `SELECT entreprise_id, entreprise_nom, entreprise_numero, environnement,
              connecte_le, derniere_synchro, erreur, rompue_le, mode
         FROM fe_connexions WHERE tenant_id = $1`,
      [tenantId],
    ),
  );
  const l = rows[0];
  if (!l) return null;
  return {
    mode: l.mode === "application" ? "application" : "autorisation",
    entrepriseId: Number(l.entreprise_id),
    entrepriseNom: l.entreprise_nom,
    entrepriseNumero: l.entreprise_numero,
    environnement: l.environnement,
    connecteLe: l.connecte_le.toISOString(),
    derniereSynchro: l.derniere_synchro ? l.derniere_synchro.toISOString() : null,
    erreur: l.erreur,
    rompue: l.rompue_le !== null,
  };
}

// ── Consentement ────────────────────────────────────────────────────────────

function aleatoire(octets: number): string {
  return randomBytes(octets).toString("base64url");
}

/**
 * Ouvre un consentement : pose l'état à usage unique et rend l'adresse où
 * envoyer le navigateur.
 *
 * L'état porte l'ENTREPRISE, parce que le retour arrive sur le domaine racine,
 * sans session : c'est la seule chose qui relie le code reçu à celui qui l'a
 * demandé. Le vérificateur PKCE reste en base, il ne voyage jamais.
 *
 * ── Le témoin, et pourquoi l'état ne suffit pas ────────────────────────────
 *
 * Un état voyage dans une URL, et une URL se transmet. Qui ouvre « Relier »
 * peut relever son état sans aller plus loin, puis faire ouvrir ce même lien à
 * un autre dirigeant, déjà connecté chez la plateforme : c'est le compte de
 * CELUI-LÀ qui se rattacherait à l'espace du premier, qui pourrait dès lors
 * émettre en son nom et lire ses factures d'achat.
 *
 * PKCE n'y change rien : il lie le code au vérificateur, pas le consentement au
 * navigateur qui l'a demandé. D'où un second secret, celui-ci posé dans le
 * NAVIGATEUR, dont la base ne garde que l'empreinte. Sans lui, le retour est
 * refusé — et un lien transmis ne mène nulle part.
 */
export async function ouvrirConsentement(params: {
  tenantId: string;
  userId: string;
  site: string;
  siren: string | null;
}): Promise<{ adresse: string; temoin: string }> {
  const etat = aleatoire(32);
  const verificateur = aleatoire(48);
  const defi = createHash("sha256").update(verificateur).digest("base64url");
  const temoin = aleatoire(32);

  await withoutTenant(async (tx) => {
    await tx.query("DELETE FROM fe_etats_oauth WHERE expire_le < now()");
    await tx.query(
      // ── Une heure, pas dix minutes ─────────────────────────────────────
      //
      // Le parcours de PRODUCTION de la plateforme, pour une entreprise qui
      // n'y a pas encore de compte, compte cinq étapes : adresse, entreprise,
      // accord formel, vérification d'identité, autorisation. Dix minutes n'y
      // suffisent pas ; le retour tombait alors sur « lien expiré », et tout
      // était à refaire. Relevé le 18/09/2026 sur la première connexion réelle.
      // L'état reste à usage unique et lié au navigateur : une heure ne
      // l'affaiblit pas.
      `INSERT INTO fe_etats_oauth (etat, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, expire_le)
       VALUES ($1, $2, $3, $4, $5, $6, now() + interval '1 hour')`,
      [etat, params.tenantId, params.userId, params.site, verificateur, empreinte(temoin)],
    );
  });

  return {
    adresse: adresseDeConsentement({ etat, defi, siren: params.siren }),
    temoin,
  };
}

/** L'empreinte du témoin : la base n'en garde jamais la valeur. */
export function empreinte(temoin: string): string {
  return createHash("sha256").update(temoin).digest("hex");
}

export interface EtatConsomme {
  tenantId: string;
  userId: string | null;
  site: string;
  verificateur: string;
}

/**
 * À USAGE UNIQUE : l'état est détruit en même temps qu'il est lu.
 *
 * Le témoin du navigateur est exigé, et comparé en temps constant. Un état sans
 * empreinte — posé avant que ce contrôle n'existe — est refusé : ces états-là
 * vivent dix minutes, et la sécurité vaut mieux qu'une reconnexion.
 */
export async function consommerEtat(
  etat: string,
  temoin: string | null,
): Promise<EtatConsomme | null> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{
      tenant_id: string;
      user_id: string | null;
      frappe_site: string;
      verificateur: string;
      empreinte_navigateur: string | null;
    }>(
      `DELETE FROM fe_etats_oauth
        WHERE etat = $1 AND expire_le > now()
        RETURNING tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur`,
      [etat],
    ),
  );
  const l = rows[0];
  if (!l) return null;
  if (!l.empreinte_navigateur || !temoin) return null;
  const attendu = Buffer.from(l.empreinte_navigateur, "utf8");
  const recu = Buffer.from(empreinte(temoin), "utf8");
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) return null;
  return { tenantId: l.tenant_id, userId: l.user_id, site: l.frappe_site, verificateur: l.verificateur };
}

function expiration(jetons: JetonsPlateforme): Date {
  return new Date(Date.now() + jetons.dureeSecondes * 1000);
}

export async function enregistrerConnexion(params: {
  tenantId: string;
  userId: string | null;
  jetons: JetonsPlateforme;
  entreprise: EntreprisePlateforme;
  /** `application` : l'espace propriétaire, relié sans consentement ni jeton de rafraîchissement. */
  mode?: ModeConnexion;
}): Promise<void> {
  const { tenantId, userId, jetons, entreprise } = params;
  const mode: ModeConnexion = params.mode ?? "autorisation";
  if (mode === "autorisation" && !jetons.rafraichissement) {
    // Sans lui, la connexion mourrait dans la demi-heure sans pouvoir renaître.
    throw new ErreurPlateforme("La plateforme n'a pas fourni de quoi renouveler la connexion.", 502);
  }
  // Par l'application, il n'y en a pas : le jeton d'accès se redemande.
  const rafraichissement = mode === "application" ? null : jetons.rafraichissement;
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO fe_connexions (
         tenant_id, entreprise_id, entreprise_nom, entreprise_numero, numero_schema,
         environnement, jeton_acces, acces_expire_le, jeton_rafraichissement, connecte_par, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tenant_id) DO UPDATE SET
         entreprise_id = EXCLUDED.entreprise_id,
         entreprise_nom = EXCLUDED.entreprise_nom,
         entreprise_numero = EXCLUDED.entreprise_numero,
         numero_schema = EXCLUDED.numero_schema,
         environnement = EXCLUDED.environnement,
         jeton_acces = EXCLUDED.jeton_acces,
         acces_expire_le = EXCLUDED.acces_expire_le,
         jeton_rafraichissement = EXCLUDED.jeton_rafraichissement,
         mode = EXCLUDED.mode,
         connecte_par = EXCLUDED.connecte_par,
         connecte_le = now(),
         -- Une AUTRE entreprise, ou un autre environnement : ses identifiants de
         -- facture n'ont rien à voir avec les précédents, les curseurs repartent.
         dernier_id_facture = CASE WHEN fe_connexions.entreprise_id = EXCLUDED.entreprise_id
                                    AND fe_connexions.environnement = EXCLUDED.environnement
                                   THEN fe_connexions.dernier_id_facture ELSE 0 END,
         dernier_id_evenement = CASE WHEN fe_connexions.entreprise_id = EXCLUDED.entreprise_id
                                      AND fe_connexions.environnement = EXCLUDED.environnement
                                     THEN fe_connexions.dernier_id_evenement ELSE 0 END,
         erreur = NULL,
         rompue_le = NULL`,
      [
        tenantId,
        entreprise.id,
        entreprise.nom.slice(0, 200),
        entreprise.numero.slice(0, 40),
        entreprise.schemaNumero.slice(0, 40),
        entreprise.environnement,
        encryptSecret(jetons.acces),
        expiration(jetons),
        rafraichissement ? encryptSecret(rafraichissement) : null,
        userId,
        mode,
      ],
    ),
  );
}

// ── Jeton d'accès ───────────────────────────────────────────────────────────

export class ConnexionAbsente extends Error {
  constructor(message = "Cet espace n'est pas connecté à une plateforme agréée.") {
    super(message);
    this.name = "ConnexionAbsente";
  }
}

export interface JetonEtContexte {
  jeton: string;
  environnement: "sandbox" | "production";
  entrepriseId: number;
}

/** Un jeton d'accès utilisable, renouvelé SOUS VERROU s'il le faut. */
export async function jetonValide(tenantId: string): Promise<JetonEtContexte> {
  const issue = await renouvelerSousVerrou(tenantId);
  if (issue !== "refuse") return issue;

  // ⚠️  Marqué dans une AUTRE transaction, et c'est le point : lever une erreur
  //     dans la première l'annule tout entière — la marque « rompue » partait
  //     avec, et la tâche de fond retentait un jeton mort à chaque minute.
  await withTenant(tenantId, (tx) =>
    tx.query(
      "UPDATE fe_connexions SET rompue_le = now(), erreur = $2 WHERE tenant_id = $1",
      [tenantId, "La plateforme a refusé le renouvellement de la connexion."],
    ),
  );
  throw new ConnexionAbsente(
    "La connexion à la plateforme agréée a expiré : reconnectez-la depuis les paramètres.",
  );
}

async function renouvelerSousVerrou(tenantId: string): Promise<JetonEtContexte | "refuse"> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      jeton_acces: string;
      acces_expire_le: Date;
      jeton_rafraichissement: string | null;
      environnement: "sandbox" | "production";
      entreprise_id: string;
      rompue_le: Date | null;
      mode: string;
    }>(
      `SELECT jeton_acces, acces_expire_le, jeton_rafraichissement, environnement,
              entreprise_id, rompue_le, mode
         FROM fe_connexions WHERE tenant_id = $1 FOR UPDATE`,
      [tenantId],
    );
    const l = rows[0];
    if (!l) throw new ConnexionAbsente();
    if (l.rompue_le) {
      throw new ConnexionAbsente(
        "La connexion à la plateforme agréée a été interrompue : reconnectez-la depuis les paramètres.",
      );
    }
    const contexte = { environnement: l.environnement, entrepriseId: Number(l.entreprise_id) };
    if (l.acces_expire_le.getTime() - Date.now() > MARGE_MS) {
      return { jeton: decryptSecret(l.jeton_acces), ...contexte };
    }

    const parApplication = l.mode === "application";
    // ── L'accès par l'application se re-mérite à chaque renouvellement ─────
    //
    // Il ouvre l'entreprise de l'exploitant : si l'espace propriétaire change
    // sur le serveur, l'ancien ne doit pas garder la main une demi-heure de
    // plus à chaque fois, indéfiniment.
    if (parApplication && !espaceProprietaire(tenantId)) {
      throw new ConnexionAbsente(
        "Cet espace n'est plus celui qui détient l'application : reliez-le par l'autorisation habituelle.",
      );
    }
    let frais: JetonsPlateforme;
    try {
      frais = parApplication
        ? await jetonDApplication()
        : await rafraichir(decryptSecret(l.jeton_rafraichissement ?? ""));
    } catch (err) {
      // Refus net : inutile de réessayer à chaque minute. La ligne reste, avec
      // ce qu'elle a déjà synchronisé ; l'écran demandera de reconnecter.
      if (err instanceof ErreurPlateforme && err.jetonRefuse) return "refuse" as const;
      throw err;
    }

    await tx.query(
      `UPDATE fe_connexions
          SET jeton_acces = $2, acces_expire_le = $3,
              jeton_rafraichissement = $4, erreur = NULL
        WHERE tenant_id = $1`,
      [
        tenantId,
        encryptSecret(frais.acces),
        expiration(frais),
        // La plateforme en rend un neuf à chaque fois ; à défaut, on garde l'ancien.
        // Par l'application, il n'y en a jamais.
        parApplication
          ? null
          : frais.rafraichissement
            ? encryptSecret(frais.rafraichissement)
            : l.jeton_rafraichissement,
      ],
    );
    return { jeton: frais.acces, ...contexte };
  });
}

export async function deconnecter(tenantId: string): Promise<void> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ jeton_rafraichissement: string | null }>(
      "DELETE FROM fe_connexions WHERE tenant_id = $1 RETURNING jeton_rafraichissement",
      [tenantId],
    ),
  );
  const chiffre = rows[0]?.jeton_rafraichissement;
  if (!chiffre) return;
  try {
    await revoquer(decryptSecret(chiffre));
  } catch {
    /* la connexion locale est déjà supprimée : c'est ce qui compte */
  }
}

export async function noterSynchro(
  tenantId: string,
  curseurs: { facture?: number; evenement?: number },
  erreur: string | null,
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE fe_connexions
          SET dernier_id_facture = GREATEST(dernier_id_facture, $2),
              dernier_id_evenement = GREATEST(dernier_id_evenement, $3),
              derniere_synchro = now(),
              erreur = $4
        WHERE tenant_id = $1`,
      [tenantId, curseurs.facture ?? 0, curseurs.evenement ?? 0, erreur],
    ),
  );
}

export async function lireCurseurs(
  tenantId: string,
): Promise<{ facture: number; evenement: number } | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ dernier_id_facture: string; dernier_id_evenement: string }>(
      "SELECT dernier_id_facture, dernier_id_evenement FROM fe_connexions WHERE tenant_id = $1",
      [tenantId],
    ),
  );
  const l = rows[0];
  return l ? { facture: Number(l.dernier_id_facture), evenement: Number(l.dernier_id_evenement) } : null;
}

/**
 * Les entreprises à synchroniser, lues EN TRAVERS du parc.
 *
 * ⚠️  Une tâche de fond n'a pas de contexte d'entreprise : sous RLS elle verrait
 *     zéro ligne, sans erreur. D'où le rôle d'exploitation, en lecture seule. Le
 *     forfait est rendu avec : un espace redescendu en Freemium garde sa ligne,
 *     mais ne doit plus rien synchroniser.
 */
/**
 * Prend la relève d'une entreprise, ou renonce si une autre la tient déjà.
 *
 * ── Pourquoi une date en base, et pas un verrou ────────────────────────────
 *
 * Une relève enchaîne plusieurs transactions (curseurs, réceptions, brouillons,
 * encaissements) ; un verrou consultatif meurt avec la sienne et ne couvrirait
 * qu'un fragment. Un verrou de session, lui, immobiliserait une connexion du
 * pool pendant toute la relève.
 *
 * La date, elle, tient à travers tout : elle survit à un redémarrage, vaut pour
 * plusieurs instances, et se périme d'elle-même si un processus meurt en route
 * — sans quoi une entreprise resterait verrouillée pour toujours.
 */
export interface SanteFacturation {
  /** Connexions que la plateforme a refusées : l'entreprise ne reçoit plus rien. */
  rompues: number;
  /** Entreprises reliées dont la relève n'a pas abouti depuis plus d'une heure. */
  endormies: number;
  /** Factures reçues qu'on n'a pas su ranger, passé un jour. */
  receptionsEnEchec: number;
  /** Envois dont l'issue reste inconnue, passé une heure. */
  envoisIncertains: number;
}

/**
 * Ce que l'exploitant doit savoir sans avoir à ouvrir l'écran d'un client.
 *
 * ── Pourquoi cette fonction existe ─────────────────────────────────────────
 *
 * Recevoir ses factures est une OBLIGATION du client, pas un confort. Or une
 * entreprise dont la connexion casse sort silencieusement de la passe
 * (`entreprisesConnectees` écarte les rompues) : elle cesse de recevoir, et le
 * seul signal était un bandeau sur un écran de paramètres que personne
 * n'ouvre. Ces quatre nombres remontent jusqu'à l'ordonnanceur, qui alerte.
 */
export async function santeFacturation(): Promise<SanteFacturation> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{
      tenant_id: string;
      plan: PlanId;
      rompue: boolean;
      endormie: boolean;
      receptions: string;
      envois: string;
    }>(
      `SELECT t.id AS tenant_id, t.plan,
              EXISTS (SELECT 1 FROM fe_connexions c
                       WHERE c.tenant_id = t.id AND c.rompue_le IS NOT NULL) AS rompue,
              -- Depuis la dernière relève, ou à défaut depuis la connexion :
              -- une entreprise reliée il y a trente secondes n'est pas en panne.
              EXISTS (SELECT 1 FROM fe_connexions c
                       WHERE c.tenant_id = t.id AND c.rompue_le IS NULL
                         AND coalesce(c.derniere_synchro, c.connecte_le) < now() - interval '1 hour') AS endormie,
              (SELECT count(*) FROM fe_factures f
                WHERE f.tenant_id = t.id AND f.sens = 'recue' AND f.document IS NULL
                  AND f.erreur IS NOT NULL AND f.cree_le < now() - interval '1 day') AS receptions,
              (SELECT count(*) FROM fe_factures f
                WHERE f.tenant_id = t.id AND f.sens = 'emise' AND f.id_plateforme IS NULL
                  AND f.etat = 'api:envoi_en_cours' AND f.cree_le < now() - interval '1 hour') AS envois
         FROM tenants t
        WHERE EXISTS (SELECT 1 FROM fe_connexions c WHERE c.tenant_id = t.id)
           OR EXISTS (SELECT 1 FROM fe_factures f WHERE f.tenant_id = t.id)`,
    ),
  );

  // ── On ne compte que ce que la relève a la charge de traiter ─────────────
  //
  // Une entreprise sortie de l'ouverture progressive, ou dont le forfait n'a
  // plus la gestion, n'est plus relevée : sa connexion garde sa dernière date,
  // et au bout d'une heure elle passait pour une relève « en panne ». Relevé le
  // 18/09/2026 à la bascule en production : test1, laissé hors de la liste,
  // aurait déclenché l'alerte à tort toutes les cinq minutes.
  //
  // La même décision que la passe (`decisionAcces`) : le bilan de santé mesure
  // exactement ce que la passe est censée faire, ni plus ni moins.
  const suivies = rows.filter((l) => decisionAcces(l.plan, l.tenant_id) === "ouvert");
  return {
    rompues: suivies.filter((l) => l.rompue).length,
    endormies: suivies.filter((l) => l.endormie).length,
    receptionsEnEchec: suivies.reduce((n, l) => n + Number(l.receptions), 0),
    envoisIncertains: suivies.reduce((n, l) => n + Number(l.envois), 0),
  };
}

export async function prendreLaReleve(tenantId: string, perimeApres = 900): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE fe_connexions
          SET synchro_debutee_le = now()
        WHERE tenant_id = $1
          AND (synchro_debutee_le IS NULL OR synchro_debutee_le < now() - make_interval(secs => $2))
        RETURNING 1`,
      [tenantId, perimeApres],
    ),
  );
  return rows.length > 0;
}

export async function rendreLaReleve(tenantId: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query("UPDATE fe_connexions SET synchro_debutee_le = NULL WHERE tenant_id = $1", [tenantId]),
  ).catch(() => undefined);
}

export async function entreprisesConnectees(): Promise<Array<{ tenantId: string; plan: PlanId }>> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string; plan: PlanId }>(
      // `NULLS FIRST` : jamais synchronisée = servie en premier. Sans ordre, les
      // dernières de la liste seraient affamées en permanence le jour où une
      // passe ne tiendrait plus dans son intervalle.
      `SELECT c.tenant_id, t.plan
         FROM fe_connexions c JOIN tenants t ON t.id = c.tenant_id
        WHERE c.rompue_le IS NULL
        ORDER BY c.derniere_synchro ASC NULLS FIRST`,
    ),
  );
  return rows.map((l) => ({ tenantId: l.tenant_id, plan: l.plan }));
}
