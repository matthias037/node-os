import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";

/**
 * Où en est la relève de chaque boîte Microsoft 365 (`mail_releves_microsoft`).
 *
 * ── Ce que la base tient ────────────────────────────────────────────────────
 *
 * Aucun message : ils sont chez Frappe. Ici, le curseur d'une boîte et la
 * trace de sa dernière passe — la preuve que l'écran montre.
 *
 * ── Une règle, tenue à CHAQUE écriture ──────────────────────────────────────
 *
 * ⚠️  `mail_boites.entrant` est vrai SI ET SEULEMENT SI la relève est en
 *     service : une ligne ici, sans motif d'arrêt. Tout le reste du produit lit
 *     ce drapeau — la liste des boîtes relevées, le tri, et surtout les
 *     séquences commerciales, qui s'en remettent à lui pour « s'arrêter dès
 *     qu'on répond ». Un drapeau resté vrai sur une boîte qui ne relève plus
 *     ferait relancer quelqu'un qui a déjà répondu, sans que rien ne le dise.
 *     Les deux écritures se font donc toujours dans LA MÊME transaction.
 */

export interface EtatDeReleve {
  boiteId: string;
  demandeLe: string;
  /** La réception, chez Microsoft, du plus ancien message copié. */
  depuis: string;
  copies: number;
  /** Arrêtée d'office, et pourquoi. `null` : en service. */
  arretMotif: string | null;
  dernierePasseLe: string | null;
  dernierSuccesLe: string | null;
  dernierDetail: string | null;
  echecsDeSuite: number;
}

interface Ligne {
  boite_id: string;
  demande_le: Date;
  depuis: Date;
  copies: number;
  arret_motif: string | null;
  derniere_passe_le: Date | null;
  dernier_succes_le: Date | null;
  dernier_detail: string | null;
  echecs_de_suite: number;
}

const COLONNES =
  "r.boite_id, r.demande_le, r.depuis, r.copies, r.arret_motif, r.derniere_passe_le, r.dernier_succes_le, r.dernier_detail, r.echecs_de_suite";

const enEtat = (l: Ligne): EtatDeReleve => ({
  boiteId: l.boite_id,
  demandeLe: l.demande_le.toISOString(),
  depuis: l.depuis.toISOString(),
  copies: l.copies,
  arretMotif: l.arret_motif,
  dernierePasseLe: l.derniere_passe_le?.toISOString() ?? null,
  dernierSuccesLe: l.dernier_succes_le?.toISOString() ?? null,
  dernierDetail: l.dernier_detail,
  echecsDeSuite: l.echecs_de_suite,
});

/**
 * La relève de la boîte Microsoft 365 de CETTE personne — la sienne, jamais
 * celle d'un autre : la preuve d'une relève dit quand et combien, et cela ne
 * regarde que son titulaire.
 */
export async function maReleve(tenantId: string, userId: string): Promise<EtatDeReleve | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES}
         FROM mail_releves_microsoft r
         JOIN mail_boites b ON b.id = r.boite_id
        WHERE b.transport = 'microsoft' AND b.proprietaire = $1
        ORDER BY r.demande_le DESC
        LIMIT 1`,
      [userId],
    ),
  );
  return rows[0] ? enEtat(rows[0]) : null;
}

/**
 * Les boîtes dont la relève s'est arrêtée d'office, et pourquoi — pour la liste
 * des réglages, où le Dirigeant doit voir qu'une boîte ne reçoit plus.
 */
export async function relevesArretees(tenantId: string, boiteIds: readonly string[]): Promise<Map<string, string>> {
  if (boiteIds.length === 0) return new Map();
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ boite_id: string; arret_motif: string }>(
      "SELECT boite_id, arret_motif FROM mail_releves_microsoft WHERE boite_id = ANY($1::uuid[]) AND arret_motif IS NOT NULL",
      [[...boiteIds]],
    ),
  );
  return new Map(rows.map((l) => [l.boite_id, l.arret_motif]));
}

/** La boîte Microsoft 365 de cette personne à CETTE adresse — celle du compte qu'elle a relié. */
export async function boiteARelever(tenantId: string, userId: string, adresse: string): Promise<string | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ id: string }>(
      `SELECT id FROM mail_boites
        WHERE transport = 'microsoft' AND proprietaire = $1 AND LOWER(adresse) = $2
          AND compte_frappe IS NOT NULL AND compte_frappe <> ''`,
      [userId, adresse.toLowerCase()],
    ),
  );
  return rows[0]?.id ?? null;
}

/**
 * Met la relève en service sur la boîte de cette personne.
 *
 * `depuis` : l'instant d'où part une PREMIÈRE relève — son plancher : rien de
 * ce qui a été reçu avant n'est copié. Une relève arrêtée d'office qui repart
 * reprend où elle s'était arrêtée, sauf si `depuis` est PLUS RÉCENT que son
 * curseur : après un long arrêt, elle saute là, et son plancher avec elle — ni
 * un trou pour un arrêt d'une heure, ni des mois de retard à copier d'un coup.
 *
 * @returns faux si la boîte n'est pas (ou plus) la sienne.
 */
export async function activerReleve(tenantId: string, userId: string, boiteId: string, depuis: Date): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    // ⚠️  Le titulaire, et lui seul : c'est SON jeton qui lit, et son courrier.
    const { rows } = await tx.query(
      `UPDATE mail_boites
          SET entrant = true, updated_at = now()
        WHERE id = $1 AND transport = 'microsoft' AND proprietaire = $2
          AND compte_frappe IS NOT NULL AND compte_frappe <> ''
        RETURNING id`,
      [boiteId, userId],
    );
    if (rows.length === 0) return false;
    await tx.query(
      `INSERT INTO mail_releves_microsoft (boite_id, tenant_id, depuis, curseur)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT (boite_id) DO UPDATE SET
         demande_le = now(),
         curseur = GREATEST(mail_releves_microsoft.curseur, EXCLUDED.curseur),
         -- Le plancher ne monte que si le curseur SAUTE (un long arrêt) : ce qui
         -- est arrivé entre-temps au-delà des cent derniers messages n'a pas à
         -- être copié — ni par la passe, ni, une heure après, par le rattrapage.
         depuis = CASE WHEN EXCLUDED.curseur > mail_releves_microsoft.curseur THEN EXCLUDED.depuis ELSE mail_releves_microsoft.depuis END,
         arret_motif = NULL,
         echecs_de_suite = 0,
         -- Ce qui est entré dans la boîte pendant l'arrêt sans être neuf : le
         -- premier rattrapage le prend, sans attendre une heure.
         rattrapage_le = NULL,
         passe_debutee_le = NULL`,
      [boiteId, tenantId, depuis],
    );
    return true;
  });
}

/**
 * Le titulaire ne veut plus recevoir ici : la relève est RETIRÉE, curseur
 * compris. Les messages déjà copiés restent chez Frappe.
 *
 * @returns faux s'il n'y avait rien à arrêter.
 */
export async function arreterReleve(tenantId: string, userId: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query(
      `DELETE FROM mail_releves_microsoft r
        USING mail_boites b
        WHERE b.id = r.boite_id AND b.transport = 'microsoft' AND b.proprietaire = $1
        RETURNING r.boite_id`,
      [userId],
    );
    // Le drapeau tombe pour TOUTES ses boîtes Microsoft, ligne ou non : c'est
    // l'état sûr, et il répare au passage une ligne qui aurait disparu seule.
    await tx.query("UPDATE mail_boites SET entrant = false, updated_at = now() WHERE transport = 'microsoft' AND proprietaire = $1 AND entrant", [userId]);
    return rows.length > 0;
  });
}

/**
 * La relève s'arrête D'OFFICE : autorisation retirée, compte délié, plus de
 * boîte. Le curseur reste — elle reprendra où elle en était si son titulaire la
 * remet en service — et le motif est ce qu'il lira.
 */
export async function arreterDOffice(tenantId: string, boiteId: string, motif: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query("UPDATE mail_boites SET entrant = false, updated_at = now() WHERE id = $1 AND transport = 'microsoft'", [boiteId]);
    await tx.query("UPDATE mail_releves_microsoft SET arret_motif = $2, passe_debutee_le = NULL WHERE boite_id = $1", [boiteId, motif.slice(0, 300)]);
  });
}

/** Ce qu'une passe doit savoir de la boîte et de son titulaire, en UNE requête. */
export interface ContexteDeReleve {
  boiteId: string;
  adresse: string;
  compteFrappe: string;
  proprietaire: string;
  titulaireActif: boolean;
  site: string;
  /** D'où la relève est partie : rien n'est copié qui ait été reçu avant. */
  depuis: number;
  curseur: number;
  /** Le dernier rattrapage abouti — `null` s'il n'y en a jamais eu. */
  rattrapageLe: number | null;
  arretMotif: string | null;
}

export async function contexteDeReleve(tenantId: string, boiteId: string): Promise<ContexteDeReleve | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{
      boite_id: string;
      adresse: string;
      compte_frappe: string | null;
      proprietaire: string | null;
      titulaire_actif: boolean;
      site: string | null;
      depuis_ms: string;
      curseur_ms: string;
      rattrapage_le: Date | null;
      arret_motif: string | null;
    }>(
      `SELECT r.boite_id, b.adresse, b.compte_frappe, b.proprietaire,
              (u.id IS NOT NULL AND u.deactivated_at IS NULL) AS titulaire_actif,
              t.frappe_site AS site,
              -- En millisecondes entières : Microsoft date à la seconde, et le
              -- curseur revient tel qu'il est parti.
              round(EXTRACT(EPOCH FROM r.curseur) * 1000)::bigint AS curseur_ms,
              round(EXTRACT(EPOCH FROM r.depuis) * 1000)::bigint AS depuis_ms,
              r.rattrapage_le,
              r.arret_motif
         FROM mail_releves_microsoft r
         JOIN mail_boites b ON b.id = r.boite_id
         JOIN tenants t ON t.id = r.tenant_id
         LEFT JOIN users u ON u.id = b.proprietaire
        WHERE r.boite_id = $1 AND b.transport = 'microsoft'`,
      [boiteId],
    ),
  );
  const l = rows[0];
  if (!l || !l.compte_frappe || !l.proprietaire) return null;
  return {
    boiteId: l.boite_id,
    adresse: l.adresse,
    compteFrappe: l.compte_frappe,
    proprietaire: l.proprietaire,
    titulaireActif: l.titulaire_actif,
    site: l.site ?? "",
    depuis: Number(l.depuis_ms),
    curseur: Number(l.curseur_ms),
    rattrapageLe: l.rattrapage_le?.getTime() ?? null,
    arretMotif: l.arret_motif,
  };
}

/**
 * Réserve la passe d'une boîte. Une date et non un verrou : la passe traverse
 * plusieurs transactions, et une passe morte en route se périme seule.
 */
export async function prendreLaPasse(tenantId: string, boiteId: string, perimeApresS = 900): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE mail_releves_microsoft
          SET passe_debutee_le = now()
        WHERE boite_id = $1 AND arret_motif IS NULL
          AND (passe_debutee_le IS NULL OR passe_debutee_le < now() - make_interval(secs => $2))
        RETURNING 1`,
      [boiteId, perimeApresS],
    ),
  );
  return rows.length > 0;
}

/**
 * Note l'issue d'une passe et rend la main.
 *
 * ⚠️  Le curseur et le compte avancent MÊME quand la passe a échoué en chemin :
 *     ce qui a été copié avant la panne l'est, et le recopier serait du travail
 *     perdu (jamais un doublon — Frappe le reconnaîtrait).
 */
export async function noterPasse(
  tenantId: string,
  boiteId: string,
  o: { succes: boolean; detail: string; curseur?: number; copies?: number; rattrape?: boolean },
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE mail_releves_microsoft
          SET passe_debutee_le = NULL,
              derniere_passe_le = now(),
              dernier_succes_le = CASE WHEN $2 THEN now() ELSE dernier_succes_le END,
              dernier_detail = $3,
              echecs_de_suite = CASE WHEN $2 THEN 0 ELSE echecs_de_suite + 1 END,
              -- Jamais en arrière : une passe lancée avec un curseur plus ancien
              -- (deux passes qui se croisent) ne doit pas faire reculer l'autre.
              curseur = GREATEST(curseur, COALESCE(to_timestamp($4::double precision / 1000.0), curseur)),
              copies = copies + $5,
              -- Posée seulement quand le rattrapage est allé AU BOUT : s'il en
              -- reste, le prochain passage reprend sans attendre une heure.
              rattrapage_le = CASE WHEN $6 THEN now() ELSE rattrapage_le END
        WHERE boite_id = $1`,
      [boiteId, o.succes, o.detail.slice(0, 300), o.curseur ?? null, Math.max(0, Math.trunc(o.copies ?? 0)), o.rattrape === true],
    ),
  ).catch((err) => {
    // La trace n'a pas pu être écrite : la passe, elle, a eu lieu.
    console.error("[releve-microsoft] issue de la passe non notée", err instanceof Error ? err.name : err);
  });
}

/**
 * Les relèves en service, pour la passe de fond — en travers des entreprises.
 *
 * Le rôle d'exploitation ne lit de cette table que de quoi répondre à cette
 * question (migration 067) : ni curseur, ni détail d'une passe.
 */
export async function relevesAFaire(): Promise<Array<{ tenantId: string; boiteId: string }>> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string; boite_id: string }>(
      // `NULLS FIRST` : jamais relevée = servie en premier.
      `SELECT tenant_id, boite_id
         FROM mail_releves_microsoft
        WHERE arret_motif IS NULL
        ORDER BY derniere_passe_le ASC NULLS FIRST`,
    ),
  );
  return rows.map((l) => ({ tenantId: l.tenant_id, boiteId: l.boite_id }));
}
