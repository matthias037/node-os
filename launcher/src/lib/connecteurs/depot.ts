import "server-only";

import { EVENEMENTS, genreDeCanal, type EvenementId, type GenreCanal } from "@/config/connecteurs";
import { isPlanId, type PlanId } from "@/config/plans";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant, type TenantTx } from "@/lib/db/tenant";
import type { Reperage } from "@/lib/connecteurs/releve";

/**
 * Les canaux, les curseurs et les envois, en base.
 *
 * ⚠️  Tout passe par `withTenant` : la base refuse elle-même de rendre le canal
 *     d'une autre entreprise. La seule lecture en travers (`espacesARelever`)
 *     n'a droit qu'à deux colonnes, dont aucune n'est un secret.
 */

/** Un canal, tel que l'écran le montre : sans son adresse ni sa clé. */
export interface Canal {
  id: string;
  genre: GenreCanal;
  libelle: string;
  apercu: string;
  evenements: EvenementId[];
  actif: boolean;
  /** Pourquoi il a été coupé d'office. Vide si c'est le Dirigeant qui l'a coupé. */
  coupeMotif: string | null;
  creeLe: string;
  dernierEnvoiLe: string | null;
  dernierSuccesLe: string | null;
  dernierDetail: string | null;
  echecsDeSuite: number;
}

/** Un canal, avec ce qu'il faut pour écrire dedans. Ne sort JAMAIS du serveur. */
export interface CanalOuvert extends Canal {
  adresse: string;
  cle: string | null;
}

interface Ligne {
  id: string;
  genre: string;
  libelle: string;
  adresse_apercu: string;
  adresse_chiffree: string;
  cle_chiffree: string | null;
  evenements: string[];
  actif: boolean;
  coupe_motif: string | null;
  cree_le: Date;
  dernier_envoi_le: Date | null;
  dernier_succes_le: Date | null;
  dernier_detail: string | null;
  echecs_de_suite: number;
}

const COLONNES =
  "id, genre, libelle, adresse_apercu, adresse_chiffree, cle_chiffree, evenements, actif, coupe_motif, " +
  "cree_le, dernier_envoi_le, dernier_succes_le, dernier_detail, echecs_de_suite";

const CONNUS = new Set<string>(EVENEMENTS.map((e) => e.id));

function enCanal(l: Ligne): Canal {
  return {
    id: l.id,
    genre: (genreDeCanal(l.genre)?.genre ?? "webhook") as GenreCanal,
    libelle: l.libelle,
    apercu: l.adresse_apercu,
    evenements: l.evenements.filter((e): e is EvenementId => CONNUS.has(e)),
    actif: l.actif,
    coupeMotif: l.coupe_motif,
    creeLe: l.cree_le.toISOString(),
    dernierEnvoiLe: l.dernier_envoi_le?.toISOString() ?? null,
    dernierSuccesLe: l.dernier_succes_le?.toISOString() ?? null,
    dernierDetail: l.dernier_detail,
    echecsDeSuite: l.echecs_de_suite,
  };
}

function ouvrir(l: Ligne): CanalOuvert {
  return {
    ...enCanal(l),
    adresse: decryptSecret(l.adresse_chiffree),
    cle: l.cle_chiffree ? decryptSecret(l.cle_chiffree) : null,
  };
}

export async function canauxDe(tenantId: string): Promise<Canal[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(`SELECT ${COLONNES} FROM connecteurs_canaux ORDER BY cree_le`);
    return rows.map(enCanal);
  });
}

export async function nombreDeCanaux(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM connecteurs_canaux`);
    return Number(rows[0]?.n ?? 0);
  });
}

export async function canalOuvert(tenantId: string, id: string): Promise<CanalOuvert | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(`SELECT ${COLONNES} FROM connecteurs_canaux WHERE id = $1`, [id]);
    return rows[0] ? ouvrir(rows[0]) : null;
  });
}

/**
 * Les canaux en service, prêts à l'envoi.
 *
 * Un canal dont le secret ne se déchiffre plus (clé de chiffrement changée) est
 * écarté et signalé, sans empêcher les autres de partir.
 */
export async function canauxEnService(tenantId: string): Promise<CanalOuvert[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(`SELECT ${COLONNES} FROM connecteurs_canaux WHERE actif ORDER BY cree_le`);
    return rows;
  });
  const ouverts: CanalOuvert[] = [];
  for (const l of lignes) {
    try {
      ouverts.push(ouvrir(l));
    } catch (err) {
      console.error(`[connecteurs] canal ${l.id} : adresse illisible, canal ignoré`, err);
    }
  }
  return ouverts;
}

export interface CanalACreer {
  genre: GenreCanal;
  libelle: string;
  adresse: string;
  apercu: string;
  cle: string | null;
  evenements: readonly EvenementId[];
  /** Absent quand la personne qui a créé l'invitation a quitté l'entreprise depuis. */
  creePar: string | null;
  detail: string;
}

/**
 * Inscrit un canal DANS une transaction déjà ouverte.
 *
 * Un canal WhatsApp naît avec autre chose — l'invitation est marquée acceptée,
 * les empreintes du destinataire sont posées (`lib/connecteurs/whatsapp/depot.ts`) :
 * tout cela tient ou tombe ensemble, donc dans la même transaction.
 */
export async function insererCanal(tx: TenantTx, tenantId: string, c: CanalACreer): Promise<Canal> {
  const { rows } = await tx.query<Ligne>(
    `INSERT INTO connecteurs_canaux
       (tenant_id, genre, libelle, adresse_chiffree, adresse_apercu, cle_chiffree, evenements, cree_par,
        dernier_envoi_le, dernier_succes_le, dernier_detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now(), $9)
     RETURNING ${COLONNES}`,
    [
      tenantId,
      c.genre,
      c.libelle,
      encryptSecret(c.adresse),
      c.apercu,
      c.cle ? encryptSecret(c.cle) : null,
      [...c.evenements],
      c.creePar,
      c.detail.slice(0, 300),
    ],
  );
  return enCanal(rows[0]);
}

export async function creerCanal(tenantId: string, c: CanalACreer & { creePar: string }): Promise<Canal> {
  return withTenant(tenantId, (tx) => insererCanal(tx, tenantId, c));
}

/** Le canal, tel que l'écran le montre, relu dans une transaction déjà ouverte. */
export async function canalDansTx(tx: TenantTx, id: string): Promise<Canal | null> {
  const { rows } = await tx.query<Ligne>(`SELECT ${COLONNES} FROM connecteurs_canaux WHERE id = $1`, [id]);
  return rows[0] ? enCanal(rows[0]) : null;
}

/**
 * Modifie le libellé, les événements ou l'état d'un canal.
 *
 * ⚠️  Couper un canal ABANDONNE ce qui l'attendait. Sinon, le rallumer une
 *     semaine plus tard déverserait dans le salon une semaine de nouvelles
 *     périmées, d'un seul coup.
 */
export async function modifierCanal(
  tenantId: string,
  id: string,
  m: { libelle?: string; evenements?: readonly EvenementId[]; actif?: boolean },
): Promise<Canal | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `UPDATE connecteurs_canaux
          SET libelle    = COALESCE($2, libelle),
              evenements = COALESCE($3, evenements),
              actif      = COALESCE($4, actif),
              -- Rallumé par le Dirigeant : le motif de la coupure d'office est levé,
              -- et le compteur d'échecs repart de zéro.
              coupe_motif     = CASE WHEN $4 IS TRUE THEN NULL ELSE coupe_motif END,
              echecs_de_suite = CASE WHEN $4 IS TRUE THEN 0 ELSE echecs_de_suite END,
              maj_le = now()
        WHERE id = $1
        RETURNING ${COLONNES}`,
      [id, m.libelle ?? null, m.evenements ? [...m.evenements] : null, m.actif ?? null],
    );
    if (rows[0] && m.actif === false) await abandonnerLAttente(tx, id, "Canal coupé.");
    return rows[0] ? enCanal(rows[0]) : null;
  });
}

export async function supprimerCanal(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(`DELETE FROM connecteurs_canaux WHERE id = $1`, [id]);
    return rowCount > 0;
  });
}

export async function abandonnerLAttente(tx: TenantTx, canalId: string, detail: string): Promise<void> {
  await tx.query(
    `UPDATE connecteurs_envois
        SET etat = 'abandonne', termine_le = now(), detail = $2
      WHERE canal_id = $1 AND etat = 'attente'`,
    [canalId, detail.slice(0, 300)],
  );
}

/** Coupure D'OFFICE : l'adresse ne répond plus, et l'écran doit dire pourquoi. */
export async function couperCanal(tenantId: string, id: string, motif: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(`UPDATE connecteurs_canaux SET actif = false, coupe_motif = $2, maj_le = now() WHERE id = $1`, [
      id,
      motif.slice(0, 300),
    ]);
    await abandonnerLAttente(tx, id, motif);
  });
}

export interface Sante {
  echecsDeSuite: number;
  dernierSuccesLe: Date | null;
  creeLe: Date;
}

/** Note la dernière réponse du canal, et rend ce qu'il faut pour décider de le couper. */
export async function noterResultat(tenantId: string, id: string, succes: boolean, detail: string): Promise<Sante | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ echecs_de_suite: number; dernier_succes_le: Date | null; cree_le: Date }>(
      `UPDATE connecteurs_canaux
          SET dernier_envoi_le  = now(),
              dernier_detail    = $3,
              dernier_succes_le = CASE WHEN $2 THEN now() ELSE dernier_succes_le END,
              echecs_de_suite   = CASE WHEN $2 THEN 0 ELSE echecs_de_suite + 1 END
        WHERE id = $1
        RETURNING echecs_de_suite, dernier_succes_le, cree_le`,
      [id, succes, detail.slice(0, 300)],
    );
    const l = rows[0];
    return l ? { echecsDeSuite: l.echecs_de_suite, dernierSuccesLe: l.dernier_succes_le, creeLe: l.cree_le } : null;
  });
}

/**
 * Écrit ce qui vient de se passer sur un canal, SANS le compter pour ou contre lui.
 *
 * ── Pourquoi une troisième écriture ─────────────────────────────────────────
 *
 * `noterResultat` dit « ce canal a répondu » ou « ce canal a refusé », et douze
 * refus de suite le coupent. Or un envoi par WhatsApp peut échouer sans que le
 * téléphone visé y soit pour rien : notre jeton, notre modèle, notre plafond.
 * Il faut alors le DIRE sur l'écran — taire un message qui n'est pas parti
 * serait mentir — sans que cela pèse sur le canal.
 *
 * Ni le compteur d'échecs ni la date du dernier succès ne bougent.
 */
export async function signalerCanal(tenantId: string, id: string, detail: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(`UPDATE connecteurs_canaux SET dernier_envoi_le = now(), dernier_detail = $2 WHERE id = $1`, [
      id,
      detail.slice(0, 300),
    ]);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// La relève
// ─────────────────────────────────────────────────────────────────────────────

/** Les entreprises qui ont au moins un canal en service — les seules qu'on relève. */
export async function espacesARelever(): Promise<string[]> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string }>(`SELECT DISTINCT tenant_id FROM connecteurs_canaux WHERE actif`),
  );
  return rows.map((r) => r.tenant_id);
}

export interface Espace {
  plan: PlanId;
  nom: string;
  site: string;
}

export async function espaceDe(tenantId: string): Promise<Espace | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: string; name: string; frappe_site: string | null }>(
      `SELECT plan, name, frappe_site FROM tenants WHERE id = $1`,
      [tenantId],
    );
    const l = rows[0];
    if (!l || !l.frappe_site || !isPlanId(l.plan)) return null;
    return { plan: l.plan, nom: l.name, site: l.frappe_site };
  });
}

export interface Curseur {
  curseur: string;
  actifDepuis: string;
  releveLe: Date;
}

export async function curseursDe(tenantId: string): Promise<Map<string, Curseur>> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ evenement: string; curseur: string; actif_depuis: string; releve_le: Date }>(
      `SELECT evenement, curseur, actif_depuis, releve_le FROM connecteurs_curseurs`,
    );
    return new Map(rows.map((r) => [r.evenement, { curseur: r.curseur, actifDepuis: r.actif_depuis, releveLe: r.releve_le }]));
  });
}

export async function poserCurseur(tenantId: string, evenement: string, curseur: string, actifDepuis: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO connecteurs_curseurs (tenant_id, evenement, curseur, actif_depuis)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, evenement) DO UPDATE
         SET curseur = EXCLUDED.curseur, actif_depuis = EXCLUDED.actif_depuis, releve_le = now()`,
      [tenantId, evenement, curseur, actifDepuis],
    );
  });
}

/**
 * Oublie les curseurs des événements que plus aucun canal ne suit.
 *
 * Sans cela, un événement décoché puis recoché un mois plus tard reprendrait là
 * où il s'était arrêté — et annoncerait un mois de fiches d'un coup.
 */
export async function oublierCurseurs(tenantId: string, suivis: readonly string[]): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(`DELETE FROM connecteurs_curseurs WHERE NOT (evenement = ANY($1::text[]))`, [[...suivis]]);
  });
}

/**
 * Enregistre ce qui vient d'être repéré, et ouvre un envoi par canal abonné.
 *
 * ⚠️  Une occurrence déjà connue n'ouvre AUCUN envoi, pour aucun canal — même un
 *     canal créé depuis. C'est ce qui empêche une facture retouchée d'être
 *     annoncée une seconde fois, et un canal neuf de recevoir de vieilles
 *     nouvelles.
 *
 * @returns Le nombre d'occurrences réellement nouvelles.
 */
export async function enregistrerReperages(
  tenantId: string,
  evenement: string,
  reperages: readonly Reperage[],
  canalIds: readonly string[],
): Promise<number> {
  if (reperages.length === 0) return 0;
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO connecteurs_occurrences (tenant_id, evenement, occurrence, document)
       SELECT $1, $2, r.occurrence, r.document
         FROM unnest($3::text[], $4::text[]) AS r(occurrence, document)
       ON CONFLICT (tenant_id, evenement, occurrence) DO NOTHING
       RETURNING id::text`,
      [tenantId, evenement, reperages.map((r) => r.occurrence.slice(0, 140)), reperages.map((r) => r.document.slice(0, 140))],
    );
    if (rows.length > 0 && canalIds.length > 0) {
      await tx.query(
        `INSERT INTO connecteurs_envois (occurrence_id, canal_id, tenant_id)
         SELECT o, c, $1 FROM unnest($2::bigint[]) AS o CROSS JOIN unnest($3::uuid[]) AS c
         ON CONFLICT DO NOTHING`,
        [tenantId, rows.map((r) => r.id), [...canalIds]],
      );
    }
    return rows.length;
  });
}

export interface EnvoiEnAttente {
  occurrenceId: string;
  canalId: string;
  evenement: string;
  document: string;
  tentatives: number;
}

export async function envoisEnAttente(tenantId: string, limite: number): Promise<EnvoiEnAttente[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      occurrence_id: string;
      canal_id: string;
      evenement: string;
      document: string;
      tentatives: number;
    }>(
      `SELECT e.occurrence_id::text, e.canal_id, o.evenement, o.document, e.tentatives
         FROM connecteurs_envois e
         JOIN connecteurs_occurrences o ON o.id = e.occurrence_id
         JOIN connecteurs_canaux c      ON c.id = e.canal_id
        WHERE e.etat = 'attente' AND e.prochaine_le <= now() AND c.actif
        ORDER BY e.cree_le, e.occurrence_id
        LIMIT $1`,
      [limite],
    );
    return rows.map((r) => ({
      occurrenceId: r.occurrence_id,
      canalId: r.canal_id,
      evenement: r.evenement,
      document: r.document,
      tentatives: r.tentatives,
    }));
  });
}

/** Clôt des envois : partis, ou abandonnés. */
export async function conclureEnvois(
  tenantId: string,
  canalId: string,
  occurrenceIds: readonly string[],
  etat: "envoye" | "abandonne",
  detail: string,
): Promise<void> {
  if (occurrenceIds.length === 0) return;
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE connecteurs_envois
          SET etat = $3, termine_le = now(), detail = $4, tentatives = tentatives + 1
        WHERE canal_id = $1 AND occurrence_id = ANY($2::bigint[]) AND etat = 'attente'`,
      [canalId, [...occurrenceIds], etat, detail.slice(0, 300)],
    );
  });
}

/** Remet des envois à plus tard, en comptant la tentative. */
export async function reporterEnvois(
  tenantId: string,
  canalId: string,
  occurrenceIds: readonly string[],
  secondes: number,
  detail: string,
): Promise<void> {
  if (occurrenceIds.length === 0) return;
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE connecteurs_envois
          SET tentatives = tentatives + 1, prochaine_le = now() + make_interval(secs => $3), detail = $4
        WHERE canal_id = $1 AND occurrence_id = ANY($2::bigint[]) AND etat = 'attente'`,
      [canalId, [...occurrenceIds], secondes, detail.slice(0, 300)],
    );
  });
}
