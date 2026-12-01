import "server-only";

import { withTenant } from "@/lib/db/tenant";
import {
  peutAdministrer,
  peutEnvoyerDepuis,
  peutRelever,
  type AccesMail,
} from "@/lib/mail/visibilite";
import type { Signature } from "@/lib/mail/signature";

/**
 * Le registre des boîtes mail de l'entreprise.
 *
 * ── Ce que cette table sait, et ce qu'elle ignore ───────────────────────────
 *
 * Elle sait QUELLES boîtes existent et QUI les relève. Elle ne sait ni les mots
 * de passe (chez Frappe, chiffrés) ni les messages (chez Frappe aussi, dans
 * `Communication`). C'est ce partage qui permet au CRM et à l'ERP de voir les
 * mêmes e-mails que NØDE Mail, sans synchronisation à écrire.
 *
 * ⚠️  Aucune fonction de ce fichier n'interroge `mail_boites` sans coller un
 *     fragment de `lib/mail/visibilite.ts`. C'est la règle qui rend le filtre
 *     par utilisateur vérifiable : il suffit de chercher une requête qui
 *     n'importe pas ce module.
 */

export type PorteeBoite = "personnelle" | "partagee";

/**
 * Par où part un message de cette boîte.
 *
 *   • `frappe`     le SMTP du compte Frappe — toutes les boîtes jusqu'ici ;
 *   • `microsoft`  l'API de Microsoft, avec le jeton que le PROPRIÉTAIRE a donné
 *                  en reliant son compte (`lib/comptes-relies`). Microsoft a
 *                  retiré les mots de passe de ses boîtes : c'est le seul chemin.
 *
 * Une boîte `microsoft` est personnelle et n'est pas relevée — la migration 062
 * le tient par une contrainte, le code n'a pas à s'en souvenir.
 */
export type TransportBoite = "frappe" | "microsoft";

export interface Boite {
  id: string;
  adresse: string;
  libelle: string;
  portee: PorteeBoite;
  proprietaire: string | null;
  proprietaireNom: string | null;
  entrant: boolean;
  sortant: boolean;
  creerProspect: boolean;
  /** Cette boîte porte `enable_automatic_linking`. Une seule par entreprise. */
  adressageDirect: boolean;
  /** Pixel de suivi d'ouverture chez le destinataire. Éteint par défaut. */
  suiviOuverture: boolean;
  compteFrappe: string | null;
  transport: TransportBoite;
  etat: string;
  etatDetail: string | null;
  /** Signature de la boîte : l'identité de l'entreprise ou du service. */
  signature: Signature | null;
  signatureActive: boolean;
  /** Signature nominative du titulaire, pour une boîte personnelle. */
  signatureTitulaire: Signature | null;
  membres: {
    userId: string;
    nom: string;
    peutEnvoyer: boolean;
    /** Signature nominative de ce membre, sur cette boîte. */
    signature: Signature | null;
  }[];
}

interface LigneBoite {
  id: string;
  adresse: string;
  libelle: string;
  portee: PorteeBoite;
  proprietaire: string | null;
  proprietaire_nom: string | null;
  entrant: boolean;
  sortant: boolean;
  creer_prospect: boolean;
  adressage_direct: boolean;
  suivi_ouverture: boolean;
  compte_frappe: string | null;
  transport: TransportBoite;
  etat: string;
  etat_detail: string | null;
  signature: Signature | null;
  signature_active: boolean;
  signature_titulaire: Signature | null;
  membres:
    | { userId: string; nom: string; peutEnvoyer: boolean; signature: Signature | null }[]
    | null;
}

/**
 * Les membres sont agrégés en JSON dans la requête, pas rechargés ensuite.
 *
 * Une seconde requête par boîte donnerait le classique N+1 sur un écran qui en
 * affiche cinq à dix. `FILTER (WHERE m.user_id IS NOT NULL)` évite le `[null]`
 * que produit `json_agg` sur une jointure externe sans correspondance — un
 * tableau d'un élément nul, que le composant afficherait comme un membre.
 */
const COLONNES = `
  b.id, b.adresse, b.libelle, b.portee, b.proprietaire,
  p.full_name AS proprietaire_nom,
  b.entrant, b.sortant, b.creer_prospect, b.compte_frappe, b.transport,
  b.adressage_direct, b.suivi_ouverture,
  b.etat, b.etat_detail,
  b.signature, b.signature_active, b.signature_titulaire,
  COALESCE(
    (SELECT json_agg(json_build_object(
              'userId', m.user_id, 'nom', mu.full_name,
              'peutEnvoyer', m.peut_envoyer, 'signature', m.signature)
              ORDER BY mu.full_name)
       FROM mail_boite_membres m
       JOIN users mu ON mu.id = m.user_id
      WHERE m.boite_id = b.id),
    '[]'::json) AS membres
`;

function versBoite(l: LigneBoite): Boite {
  return {
    id: l.id,
    adresse: l.adresse,
    libelle: l.libelle,
    portee: l.portee,
    proprietaire: l.proprietaire,
    proprietaireNom: l.proprietaire_nom,
    entrant: l.entrant,
    sortant: l.sortant,
    creerProspect: l.creer_prospect,
    adressageDirect: l.adressage_direct,
    suiviOuverture: l.suivi_ouverture,
    compteFrappe: l.compte_frappe,
    transport: l.transport,
    etat: l.etat,
    etatDetail: l.etat_detail,
    signature: l.signature,
    signatureActive: l.signature_active,
    signatureTitulaire: l.signature_titulaire,
    membres: l.membres ?? [],
  };
}

/**
 * Les boîtes que l'appelant peut ADMINISTRER — l'écran de réglages.
 *
 * Le Dirigeant les voit toutes, un salarié voit la sienne. Un salarié qui n'a
 * pas de boîte personnelle voit une liste vide, ce qui est exact : il n'a rien
 * à régler, même s'il relève `contact@` en tant que membre.
 */
export async function boitesAdministrables(
  tenantId: string,
  acces: AccesMail,
): Promise<Boite[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneBoite>(
      `SELECT ${COLONNES}
         FROM mail_boites b
         LEFT JOIN users p ON p.id = b.proprietaire
        WHERE ${peutAdministrer(acces, 1)}
        ORDER BY b.portee, b.libelle`,
      [acces.userId],
    );
    return rows;
  });
  return lignes.map(versBoite);
}

/** Les boîtes que l'appelant RELÈVE — ce que NØDE Mail lui montre. */
export async function boitesRelevees(tenantId: string, acces: AccesMail): Promise<Boite[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneBoite>(
      `SELECT ${COLONNES}
         FROM mail_boites b
         LEFT JOIN users p ON p.id = b.proprietaire
        WHERE b.entrant AND ${peutRelever(acces, 1)}
        ORDER BY b.portee, b.libelle`,
      [acces.userId],
    );
    return rows;
  });
  return lignes.map(versBoite);
}

/**
 * Les boîtes depuis lesquelles l'appelant peut ENVOYER, en entier.
 *
 * Distincte de `adressesExpedition`, qui ne rend que l'adresse et le libellé
 * pour une liste déroulante. Ici on a besoin de `compte_frappe` : c'est ce qui
 * permet à `/mail` de montrer aussi ce qu'on a ENVOYÉ depuis une boîte dont on
 * ne relève pas la réception.
 */
export async function boitesExpeditrices(
  tenantId: string,
  acces: AccesMail,
): Promise<Boite[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneBoite>(
      `SELECT ${COLONNES}
         FROM mail_boites b
         LEFT JOIN users p ON p.id = b.proprietaire
        WHERE ${peutEnvoyerDepuis(acces, 1)}
        ORDER BY b.portee, b.libelle`,
      [acces.userId],
    );
    return rows;
  });
  return lignes.map(versBoite);
}

/**
 * Les adresses depuis lesquelles l'appelant peut ENVOYER.
 *
 * Consommée par les écrans de l'ERP quand ils expédient un devis ou une
 * facture : la liste déroulante « De : » vient d'ici, et non de l'adresse de
 * connexion. C'est ce qui permet d'envoyer une facture depuis `compta@` plutôt
 * que depuis l'adresse personnelle du comptable.
 */
export async function adressesExpedition(
  tenantId: string,
  acces: AccesMail,
): Promise<{ id: string; adresse: string; libelle: string; portee: PorteeBoite }[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      adresse: string;
      libelle: string;
      portee: PorteeBoite;
    }>(
      `SELECT b.id, b.adresse, b.libelle, b.portee
         FROM mail_boites b
        WHERE ${peutEnvoyerDepuis(acces, 1)}
        ORDER BY b.portee, b.libelle`,
      [acces.userId],
    );
    return rows;
  });
}

/** Une boîte précise, si l'appelant a le droit de l'administrer. */
export async function boiteAdministrable(
  tenantId: string,
  acces: AccesMail,
  id: string,
): Promise<Boite | null> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneBoite>(
      `SELECT ${COLONNES}
         FROM mail_boites b
         LEFT JOIN users p ON p.id = b.proprietaire
        WHERE b.id = $2 AND ${peutAdministrer(acces, 1)}`,
      [acces.userId, id],
    );
    return rows;
  });
  return lignes[0] ? versBoite(lignes[0]) : null;
}

export interface DeclarationBoite {
  adresse: string;
  libelle: string;
  portee: PorteeBoite;
  proprietaire: string | null;
  entrant: boolean;
  sortant: boolean;
  creerProspect: boolean;
  adressageDirect: boolean;
  suiviOuverture: boolean;
  membres: { userId: string; peutEnvoyer: boolean }[];
  /** Absent = `frappe`. */
  transport?: TransportBoite;
}

/**
 * Ramène un identifiant d'utilisateur à `null` s'il n'appartient pas au tenant.
 *
 * ⚠️  LA CLÉ ÉTRANGÈRE NE SUFFIT PAS, et c'est contre-intuitif. `mail_boites`
 *     référence `users(id)`, une table sous RLS — mais PostgreSQL exécute ses
 *     vérifications d'intégrité référentielle EN CONTOURNANT la RLS. Une ligne
 *     invisible en `SELECT` est une cible parfaitement valide de clé étrangère :
 *     l'`INSERT` est accepté, et la jointure d'affichage rend une colonne vide.
 *
 *     Un Dirigeant qui poste l'identifiant d'un salarié d'une AUTRE entreprise
 *     lui ouvrirait donc sa boîte. `remplacerMembres` le savait déjà et joint
 *     sur `users.tenant_id` ; `declarerBoite` et `majBoite`, écrites dans le
 *     même fichier, l'avaient oublié — le commentaire qui expliquait la
 *     précaution se trouvait à cent lignes de l'endroit où elle manquait.
 *
 *     Et la conséquence dépasse la fuite : `ON DELETE CASCADE` sur
 *     `proprietaire` ferait qu'une désactivation de compte chez un client
 *     efface une boîte chez un autre, en laissant l'`Email Account` vivant.
 */
async function proprietaireDuTenant(
  tx: { query: (sql: string, params?: unknown[]) => Promise<{ rows: { id: string }[] }> },
  tenantId: string,
  userId: string | null,
): Promise<string | null> {
  if (!userId) return null;
  const { rows } = await tx.query(
    `SELECT id FROM users WHERE id = $1 AND tenant_id = $2`,
    [userId, tenantId],
  );
  return rows[0]?.id ?? null;
}

/**
 * Enregistre la boîte dans notre base, une fois Frappe d'accord.
 *
 * ── L'ordre des deux écritures, et pourquoi il est celui-là ─────────────────
 *
 * Frappe D'ABORD, nous ensuite. Frappe teste la connexion et refuse un compte
 * invalide ; écrire chez nous en premier laisserait une ligne qui promet une
 * boîte qui ne relève rien.
 *
 * ⚠️  L'inverse reste possible — Frappe accepte, notre `INSERT` échoue — et
 *     laisse un `Email Account` orphelin qui relève une boîte que plus personne
 *     ne voit. `comptesOrphelins` le détecte, et l'écran le signale au
 *     Dirigeant. On ne prétend pas que ça n'arrive jamais ; on le rend visible.
 */
export async function declarerBoite(
  tenantId: string,
  acces: AccesMail,
  d: DeclarationBoite,
  compteFrappe: string,
): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    // ⚠️  `adressage_direct` est mis à 0 sur l'ancienne boîte AVANT d'écrire la
    //     nouvelle. Frappe n'autorise `enable_automatic_linking` que sur un seul
    //     compte par site, et notre index partiel dit la même chose : sans cette
    //     libération, l'INSERT viole l'index et l'erreur remonte à l'utilisateur
    //     après plusieurs secondes de test de connexion réussi.
    if (d.adressageDirect) {
      await tx.query(`UPDATE mail_boites SET adressage_direct = false WHERE adressage_direct`);
    }
    const proprietaire = await proprietaireDuTenant(tx, tenantId, d.proprietaire);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO mail_boites
         (tenant_id, adresse, libelle, portee, proprietaire,
          entrant, sortant, creer_prospect, adressage_direct, suivi_ouverture,
          compte_frappe, etat, etat_le, cree_par, transport)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'active', now(), $12, $13)
       RETURNING id`,
      [
        tenantId,
        d.adresse,
        d.libelle,
        d.portee,
        proprietaire,
        d.entrant,
        d.sortant,
        d.creerProspect,
        d.adressageDirect,
        d.suiviOuverture,
        compteFrappe,
        acces.userId,
        d.transport ?? "frappe",
      ],
    );
    const id = rows[0].id;
    await remplacerMembres(tx, tenantId, id, d.portee === "partagee" ? d.membres : []);
    return id;
  });
}

/** Met à jour la ligne, après accord de Frappe. */
export async function majBoite(
  tenantId: string,
  acces: AccesMail,
  id: string,
  d: DeclarationBoite,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    if (d.adressageDirect) {
      await tx.query(
        `UPDATE mail_boites SET adressage_direct = false WHERE adressage_direct AND id <> $1`,
        [id],
      );
    }
    const proprietaire = await proprietaireDuTenant(tx, tenantId, d.proprietaire);
    const { rowCount } = await tx.query(
      `UPDATE mail_boites b
          SET libelle = $3, portee = $4, proprietaire = $5,
              entrant = $6, sortant = $7, creer_prospect = $8,
              adressage_direct = $9, suivi_ouverture = $10,
              etat = 'active', etat_detail = NULL, etat_le = now(),
              updated_at = now()
        WHERE b.id = $2 AND ${peutAdministrer(acces, 1)}`,
      [
        acces.userId,
        id,
        d.libelle,
        d.portee,
        proprietaire,
        d.entrant,
        d.sortant,
        d.creerProspect,
        d.adressageDirect,
        d.suiviOuverture,
      ],
    );
    if (!rowCount) return false;
    await remplacerMembres(tx, tenantId, id, d.portee === "partagee" ? d.membres : []);
    return true;
  });
}

/**
 * Consigne un échec constaté, sans toucher au reste.
 *
 * Une boîte dont le mot de passe a expiré ne doit pas disparaître de l'écran :
 * elle doit s'y afficher en défaut, avec la raison. La supprimer ferait perdre
 * ses membres et sa configuration pour un mot de passe à ressaisir.
 */
export async function marquerEnDefaut(
  tenantId: string,
  id: string,
  detail: string,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE mail_boites SET etat = 'en_defaut', etat_detail = $2, etat_le = now() WHERE id = $1`,
      [id, detail.slice(0, 500)],
    );
  });
}

/** Retire la boîte du registre, et rend le nom du compte Frappe à supprimer. */
export async function retirerBoite(
  tenantId: string,
  acces: AccesMail,
  id: string,
): Promise<string | null | false> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ compte_frappe: string | null }>(
      `DELETE FROM mail_boites b
        WHERE b.id = $2 AND ${peutAdministrer(acces, 1)}
        RETURNING b.compte_frappe`,
      [acces.userId, id],
    );
    return rows.length ? rows[0].compte_frappe : false;
  });
}

/**
 * Les `Email Account` de Frappe qu'aucune ligne à nous ne réclame.
 *
 * ⚠️  Ce ne sont pas des débris théoriques : ils RELÈVENT. Un compte laissé par
 *     une déclaration à moitié faite, ou créé jadis à la main dans le Desk,
 *     continue d'aspirer une boîte et de créer des `Communication` que NØDE Mail
 *     n'attribue à personne. Le Dirigeant doit pouvoir les voir pour trancher.
 */
export async function comptesOrphelins(
  tenantId: string,
  nomsChezFrappe: string[],
): Promise<string[]> {
  if (nomsChezFrappe.length === 0) return [];
  const connus = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ compte_frappe: string }>(
      // ⚠️  `<> ''` en plus de `IS NOT NULL` : la chaîne vide se comporte comme
      //     une valeur absente en TypeScript et comme une valeur présente en
      //     SQL. La contrainte de la migration 033 l'interdit désormais, mais
      //     ce prédicat reste la ceinture : une ligne écrite par un chemin
      //     futur qui la contournerait ne doit pas masquer un orphelin.
      `SELECT compte_frappe FROM mail_boites
        WHERE compte_frappe IS NOT NULL AND compte_frappe <> ''`,
    );
    return new Set(rows.map((r) => r.compte_frappe));
  });
  return nomsChezFrappe.filter((n) => !connus.has(n));
}

/** Les collaborateurs actifs, pour composer la liste des membres. */
export async function collaborateurs(
  tenantId: string,
): Promise<{ id: string; nom: string; email: string }[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; nom: string; email: string }>(
      `SELECT id, full_name AS nom, email
         FROM users
        WHERE tenant_id = $1 AND deactivated_at IS NULL
        ORDER BY full_name`,
      [tenantId],
    );
    return rows;
  });
}

/**
 * Remplace la liste des membres, EN CONSERVANT leurs signatures.
 *
 * ── Pourquoi ce n'est plus un simple DELETE puis INSERT ─────────────────────
 *
 * Ça l'était, et c'était défendable tant que la table ne portait qu'une date
 * d'ajout. Depuis la migration 033 elle porte la signature nominative de chaque
 * membre : un DELETE effacerait la signature des DEUX autres personnes de
 * `compta@` chaque fois que le Dirigeant en ajoute une troisième — sans erreur,
 * et sans que personne ne fasse le lien entre les deux gestes.
 *
 * `ON CONFLICT … DO UPDATE` sur le seul droit d'envoi, puis un DELETE de ce qui
 * n'est plus dans la liste : les lignes qui restent ne sont jamais recréées,
 * donc jamais vidées.
 */
async function remplacerMembres(
  tx: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  tenantId: string,
  boiteId: string,
  membres: { userId: string; peutEnvoyer: boolean }[],
): Promise<void> {
  if (membres.length === 0) {
    await tx.query(`DELETE FROM mail_boite_membres WHERE boite_id = $1`, [boiteId]);
    return;
  }

  // ⚠️  `SELECT … FROM users WHERE tenant_id` et non `VALUES` : l'identifiant
  //     vient du navigateur. Sans cette jointure, un Dirigeant pourrait poster
  //     l'identifiant d'un utilisateur d'une AUTRE entreprise et lui ouvrir sa
  //     boîte. La RLS ne l'arrêterait pas : elle contrôle le `tenant_id` que
  //     nous écrivons, pas la provenance du `user_id`.
  const valeurs = membres
    .map((_, i) => `($${i * 2 + 3}::uuid, $${i * 2 + 4}::boolean)`)
    .join(", ");
  const parametres = [boiteId, tenantId, ...membres.flatMap((m) => [m.userId, m.peutEnvoyer])];

  await tx.query(
    `INSERT INTO mail_boite_membres (boite_id, tenant_id, user_id, peut_envoyer)
     SELECT $1, $2, v.uid, v.envoi
       FROM (VALUES ${valeurs}) AS v(uid, envoi)
       JOIN users u ON u.id = v.uid AND u.tenant_id = $2
     ON CONFLICT (boite_id, user_id)
     DO UPDATE SET peut_envoyer = EXCLUDED.peut_envoyer`,
    parametres,
  );

  // Puis retirer ceux qui ne sont plus dans la liste. Le `NOT IN` porte sur les
  // identifiants postés : un membre absent de la liste perd l'accès, et sa
  // signature avec — ce qui est correct, il n'est plus sur cette boîte.
  const places = membres.map((_, i) => `$${i + 2}::uuid`).join(", ");
  await tx.query(
    `DELETE FROM mail_boite_membres
      WHERE boite_id = $1 AND user_id NOT IN (${places})`,
    [boiteId, ...membres.map((m) => m.userId)],
  );
}

/**
 * La boîte depuis laquelle l'appelant expédie, avec tout ce qu'il faut pour le faire.
 *
 * ── Pourquoi `adressesExpedition` ne suffisait pas ──────────────────────────
 *
 * Elle ne rend que l'adresse et le libellé. L'envoi a besoin de trois choses de
 * plus : le nom du compte Frappe (pour vérifier son état et pour rattacher), et
 * les DEUX signatures — celle de la boîte et la nominative de l'expéditeur.
 *
 * ⚠️  La signature est lue ICI, côté serveur, jamais reçue du navigateur. La
 *     composer côté client comme le fait le Desk de Frappe la rendrait éditable
 *     par l'appelant : un POST forgé partirait signé du bloc d'une autre boîte.
 *     Le Desk peut se le permettre — ses boîtes n'ont aucun modèle d'accès. Les
 *     nôtres en ont un, et il ne vaut que s'il n'est pas contournable.
 */
export interface BoiteExpeditrice {
  id: string;
  adresse: string;
  libelle: string;
  compteFrappe: string | null;
  /** Par où le message part. `expedier()` aiguille dessus. */
  transport: TransportBoite;
  /**
   * Le titulaire d'une boîte personnelle. Pour une boîte `microsoft`, c'est
   * SON jeton qui envoie — pas celui de l'appelant.
   */
  proprietaire: string | null;
  entrant: boolean;
  suiviOuverture: boolean;
  signatureBoite: Signature | null;
  signatureExpediteur: Signature | null;
}

export async function boiteExpeditrice(
  tenantId: string,
  acces: AccesMail,
  boiteId: string,
): Promise<BoiteExpeditrice | null> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      adresse: string;
      libelle: string;
      compte_frappe: string | null;
      transport: TransportBoite;
      entrant: boolean;
      suivi_ouverture: boolean;
      signature: Signature | null;
      signature_active: boolean;
      signature_titulaire: Signature | null;
      proprietaire: string | null;
      signature_membre: Signature | null;
    }>(
      `SELECT b.id, b.adresse, b.libelle, b.compte_frappe, b.transport, b.entrant,
              b.suivi_ouverture, b.signature, b.signature_active,
              b.signature_titulaire, b.proprietaire,
              (SELECT m.signature FROM mail_boite_membres m
                WHERE m.boite_id = b.id AND m.user_id = $1) AS signature_membre
         FROM mail_boites b
        WHERE b.id = $2 AND ${peutEnvoyerDepuis(acces, 1)}`,
      [acces.userId, boiteId],
    );
    return rows;
  });
  const l = lignes[0];
  if (!l) return null;
  return {
    id: l.id,
    adresse: l.adresse,
    libelle: l.libelle,
    compteFrappe: l.compte_frappe,
    transport: l.transport,
    proprietaire: l.proprietaire,
    entrant: l.entrant,
    suiviOuverture: l.suivi_ouverture,
    signatureBoite: l.signature_active ? l.signature : null,
    // Le titulaire d'une boîte personnelle n'est pas dans la table des membres :
    // sa signature nominative vit sur la boîte. Les deux chemins se rejoignent
    // ici plutôt que chez chaque appelant.
    signatureExpediteur:
      l.proprietaire === acces.userId ? l.signature_titulaire : l.signature_membre,
  };
}

/**
 * La boîte à laquelle appartient un compte Frappe, si l'appelant y a accès.
 *
 * Sert à retrouver de quelle boîte vient un message relevé, pour proposer d'y
 * répondre depuis la bonne adresse plutôt que depuis celle de connexion.
 */
export async function boiteDuCompte(
  tenantId: string,
  acces: AccesMail,
  compteFrappe: string,
): Promise<{
  id: string;
  adresse: string;
  libelle: string;
  peutEnvoyer: boolean;
  suiviActif: boolean;
} | null> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      adresse: string;
      libelle: string;
      peut_envoyer: boolean;
      suivi_ouverture: boolean;
    }>(
      `SELECT b.id, b.adresse, b.libelle, b.suivi_ouverture,
              ${peutEnvoyerDepuis(acces, 1)} AS peut_envoyer
         FROM mail_boites b
        WHERE b.compte_frappe = $2 AND ${peutRelever(acces, 1)}`,
      [acces.userId, compteFrappe],
    );
    return rows;
  });
  const l = lignes[0];
  return l
    ? {
        id: l.id,
        adresse: l.adresse,
        libelle: l.libelle,
        peutEnvoyer: l.peut_envoyer,
        suiviActif: l.suivi_ouverture,
      }
    : null;
}

/**
 * Enregistre la signature d'une BOÎTE — réservée à qui l'administre.
 *
 * C'est l'identité de l'entreprise ou du service : un membre de `compta@` ne
 * doit pas pouvoir réécrire la raison sociale au bas des messages de ses deux
 * collègues.
 */
export async function enregistrerSignatureBoite(
  tenantId: string,
  acces: AccesMail,
  boiteId: string,
  signature: Signature | null,
  active: boolean,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE mail_boites b
          SET signature = $3::jsonb, signature_active = $4, updated_at = now()
        WHERE b.id = $2 AND ${peutAdministrer(acces, 1)}`,
      [acces.userId, boiteId, signature ? JSON.stringify(signature) : null, active],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Enregistre SA PROPRE signature nominative sur une boîte.
 *
 * ⚠️  N'exige PAS `peutAdministrer` : un membre de `compta@` doit pouvoir dire
 *     qui il est, sans passer par le Dirigeant. Mais il ne peut écrire que la
 *     SIENNE — l'identifiant vient de la session, jamais du corps de la requête,
 *     et le prédicat exige qu'il puisse déjà écrire depuis cette boîte.
 *
 * Deux cibles selon la nature de la boîte : le titulaire d'une boîte
 * personnelle n'a pas de ligne de membre, sa signature vit sur la boîte.
 */
export async function enregistrerSignatureExpediteur(
  tenantId: string,
  acces: AccesMail,
  boiteId: string,
  signature: Signature | null,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const charge = signature ? JSON.stringify(signature) : null;

    const { rowCount: surBoite } = await tx.query(
      `UPDATE mail_boites b
          SET signature_titulaire = $3::jsonb, updated_at = now()
        WHERE b.id = $2 AND b.proprietaire = $1 AND ${peutEnvoyerDepuis(acces, 1)}`,
      [acces.userId, boiteId, charge],
    );
    if (surBoite) return true;

    const { rowCount: surMembre } = await tx.query(
      `UPDATE mail_boite_membres m
          SET signature = $3::jsonb
        WHERE m.boite_id = $2 AND m.user_id = $1
          AND EXISTS (SELECT 1 FROM mail_boites b
                       WHERE b.id = m.boite_id AND ${peutEnvoyerDepuis(acces, 1)})`,
      [acces.userId, boiteId, charge],
    );
    return (surMembre ?? 0) > 0;
  });
}
