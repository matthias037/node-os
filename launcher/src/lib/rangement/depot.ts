import "server-only";

import type { FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import { naturesPropres, type NatureId } from "@/lib/rangement/natures";
import { ESSAIS_DE_SUITE, ESSAIS_MAX, type LigneDeFichier, type MemoireDeRangement } from "@/lib/rangement/rangement";

/**
 * Le rangement des documents, en base : son réglage, sa mémoire, la trace de
 * sa dernière passe.
 *
 * ── Un rangement par ENTREPRISE ─────────────────────────────────────────────
 *
 * Contrairement au miroir d'agenda, qui est à chacun, le rangement est à
 * l'entreprise : la clé de `rangements` est l'entreprise elle-même. Il n'y a
 * donc pas de `user_id` dans les requêtes ci-dessous — la base cloisonne par
 * entreprise, et c'est exactement la frontière voulue. Ce sont les ROUTES qui
 * réservent ces gestes au Dirigeant.
 *
 * ⚠️  Le compte chez qui l'on range vient TOUJOURS de la base, par la personne
 *     de la session : jamais d'un identifiant reçu du navigateur.
 */

export interface Rangement {
  fournisseur: FournisseurDeCompte;
  /** L'adresse du compte chez qui l'on range (« prenom@entreprise.fr »). */
  compte: string;
  /** La personne qui l'a mis en place : c'est dans SON stockage que tout va. */
  userId: string;
  parQui: string;
  actif: boolean;
  natures: NatureId[];
  /** L'adresse où ouvrir le dossier, quand le fournisseur l'a donnée. */
  lien: string | null;
  /** Arrêté d'office, et pourquoi. */
  arretMotif: string | null;
  /** La liaison du compte ne vaut plus : la personne doit le relier de nouveau. */
  rompue: boolean;
  creeLe: string;
  dernierePasseLe: string | null;
  dernierSuccesLe: string | null;
  dernierDetail: string | null;
  echecsDeSuite: number;
  /** Documents constatés chez le fournisseur. */
  ranges: number;
  /** Documents qui n'ont pas pu être rangés, et ne seront plus réessayés. */
  abandonnes: string[];
}

interface Ligne {
  fournisseur: FournisseurDeCompte;
  compte: string;
  user_id: string;
  full_name: string | null;
  actif: boolean;
  natures: string[];
  lien: string | null;
  arret_motif: string | null;
  rompue_le: Date | null;
  cree_le: Date;
  derniere_passe_le: Date | null;
  dernier_succes_le: Date | null;
  dernier_detail: string | null;
  echecs_de_suite: number;
  ranges: string;
  abandonnes: string[] | null;
}

/** Un compte relié chez qui l'on range — ou chez qui l'on rangeait : à qui il est, et chez quel fournisseur. */
export interface CompteDeStockage {
  userId: string;
  fournisseur: FournisseurDeCompte;
}

/** Le rangement de l'entreprise, tel que l'écran le montre. */
export async function rangementDe(tenantId: string): Promise<Rangement | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT c.fournisseur, c.compte, r.user_id, u.full_name, r.actif, r.natures, r.lien, r.arret_motif, c.rompue_le,
              r.cree_le, r.derniere_passe_le, r.dernier_succes_le, r.dernier_detail, r.echecs_de_suite,
              (SELECT count(*) FROM rangement_fichiers f WHERE f.tenant_id = r.tenant_id AND f.fichier IS NOT NULL) AS ranges,
              (SELECT array_agg(f.document ORDER BY f.document)
                 FROM (SELECT document FROM rangement_fichiers
                        WHERE tenant_id = r.tenant_id AND fichier IS NULL AND essais >= $1
                        ORDER BY document LIMIT 20) f) AS abandonnes
         FROM rangements r
         JOIN comptes_relies c ON c.id = r.compte_id
         JOIN users u ON u.id = r.user_id
        WHERE r.tenant_id = $2`,
      [ESSAIS_MAX, tenantId],
    ),
  );
  const l = rows[0];
  if (!l) return null;
  return {
    fournisseur: l.fournisseur,
    compte: l.compte,
    userId: l.user_id,
    parQui: l.full_name?.trim() || l.compte,
    actif: l.actif,
    natures: naturesPropres(l.natures),
    lien: l.lien,
    arretMotif: l.arret_motif,
    rompue: l.rompue_le !== null,
    creeLe: l.cree_le.toISOString(),
    dernierePasseLe: l.derniere_passe_le?.toISOString() ?? null,
    dernierSuccesLe: l.dernier_succes_le?.toISOString() ?? null,
    dernierDetail: l.dernier_detail,
    echecsDeSuite: l.echecs_de_suite,
    ranges: Number(l.ranges),
    abandonnes: l.abandonnes ?? [],
  };
}

/**
 * Met le rangement en service chez le compte relié de CETTE personne — ou le
 * remet, ou le reprend.
 *
 * ── Reprendre le rangement d'un autre ──────────────────────────────────────
 *
 * Si un autre Dirigeant l'avait mis en place, le rangement passe chez la
 * personne qui l'active maintenant — et repart de zéro : le dossier, ses
 * sous-dossiers et la liste de ce qui a été déposé appartenaient à l'AUTRE
 * stockage. Les garder ferait croire que les documents sont dans le nouveau.
 *
 * @returns `false` si la personne n'a pas de compte relié utilisable chez ce
 *          fournisseur. Sinon, le compte qui portait le rangement jusque-là
 *          quand il vient d'être remplacé — pour que l'appelant puisse délier
 *          un compte qui ne servait qu'à cela (Dropbox).
 */
export async function activerRangement(o: {
  tenantId: string;
  userId: string;
  fournisseur: FournisseurDeCompte;
  natures: readonly NatureId[];
  /** D'où part le rangement, en horodatage Frappe. Sans effet si le rangement existe déjà chez ce même compte. */
  depuis: string;
}): Promise<false | { remplace: CompteDeStockage | null }> {
  return withTenant(o.tenantId, async (tx) => {
    const compte = await tx.query<{ id: string }>(
      "SELECT id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2 AND rompue_le IS NULL",
      [o.userId, o.fournisseur],
    );
    const compteId = compte.rows[0]?.id;
    if (!compteId) return false;

    const avant = await tx.query<{ compte_id: string }>("SELECT compte_id FROM rangements WHERE tenant_id = $1 FOR UPDATE", [o.tenantId]);
    let remplace: CompteDeStockage | null = null;
    if (avant.rows[0] && avant.rows[0].compte_id !== compteId) {
      const ancien = await tx.query<{ user_id: string; fournisseur: FournisseurDeCompte }>(
        "SELECT user_id, fournisseur FROM comptes_relies WHERE id = $1",
        [avant.rows[0].compte_id],
      );
      if (ancien.rows[0]) remplace = { userId: ancien.rows[0].user_id, fournisseur: ancien.rows[0].fournisseur };
      await tx.query("DELETE FROM rangement_fichiers WHERE tenant_id = $1", [o.tenantId]);
      await tx.query("DELETE FROM rangements WHERE tenant_id = $1", [o.tenantId]);
    }
    await tx.query(
      `INSERT INTO rangements (tenant_id, compte_id, user_id, natures, depuis)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id) DO UPDATE
         SET actif = true, natures = EXCLUDED.natures, arret_motif = NULL, echecs_de_suite = 0, maj_le = now()`,
      [o.tenantId, compteId, o.userId, [...o.natures], o.depuis.slice(0, 26)],
    );
    return { remplace };
  });
}

/** Change ce qui se range. Ce qui a déjà été déposé reste où il est. */
export async function reglerNatures(tenantId: string, natures: readonly NatureId[]): Promise<void> {
  await withTenant(tenantId, (tx) => tx.query("UPDATE rangements SET natures = $2, maj_le = now() WHERE tenant_id = $1", [tenantId, [...natures]]));
}

/** Met en pause : plus aucune passe, rien n'est oublié. */
export async function suspendreRangement(tenantId: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query("UPDATE rangements SET actif = false, arret_motif = NULL, maj_le = now() WHERE tenant_id = $1", [tenantId]),
  );
}

/**
 * Retire le rangement : le réglage et la mémoire de ce qui a été déposé. Les
 * fichiers sont chez la personne et y restent.
 *
 * @returns le compte qui le portait — `null` si rien n'était en place. C'est à
 *          l'appelant de délier ce compte s'il ne servait qu'à cela (Dropbox) :
 *          celui d'un agenda, lui, continue de servir.
 */
export async function retirerRangement(tenantId: string): Promise<CompteDeStockage | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ user_id: string; fournisseur: FournisseurDeCompte }>(
      `DELETE FROM rangements r USING comptes_relies c
        WHERE r.tenant_id = $1 AND c.id = r.compte_id
        RETURNING r.user_id, c.fournisseur`,
      [tenantId],
    );
    return rows[0] ? { userId: rows[0].user_id, fournisseur: rows[0].fournisseur } : null;
  });
}

/**
 * Arrêt D'OFFICE : le dossier a été supprimé, le stockage est plein, l'accord a
 * été retiré, la personne n'est plus Dirigeant. L'écran le dit ; rien ne repart
 * sans un geste.
 *
 * `oublierLeDossier` : il n'existe plus. Ce qu'on en savait — son identifiant,
 * ceux de ses sous-dossiers — est oublié, pour qu'un nouveau soit créé à la
 * remise en service. Ce qui a été DÉPOSÉ reste noté : le redéposer en entier
 * dans le nouveau dossier ferait revenir ce que la personne vient d'enlever.
 */
export async function arreterRangement(tenantId: string, motif: string, oublierLeDossier = false): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE rangements
          SET actif = false, arret_motif = $2, maj_le = now(),
              racine   = CASE WHEN $3 THEN NULL ELSE racine END,
              lien     = CASE WHEN $3 THEN NULL ELSE lien END,
              dossiers = CASE WHEN $3 THEN '{}'::jsonb ELSE dossiers END
        WHERE tenant_id = $1`,
      [tenantId, motif.slice(0, 300), oublierLeDossier],
    ),
  );
}

/** Ce qu'une passe doit savoir du rangement et de la personne, en UNE requête. */
export interface ContexteDeRangement {
  userId: string;
  fournisseur: FournisseurDeCompte;
  estDirigeant: boolean;
  site: string;
  actif: boolean;
  natures: NatureId[];
  depuis: string;
  curseurs: Record<string, string>;
  racine: string | null;
  lien: string | null;
  dossiers: Record<string, string>;
}

const enTexte = (valeur: unknown): Record<string, string> =>
  typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
    ? Object.fromEntries(Object.entries(valeur).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""))
    : {};

/**
 * Le rangement de l'entreprise, pour une passe — ou `null` si rien ne doit
 * tourner : pas de rangement, compte NØDE OS désactivé, espace sans site.
 */
export async function contexteDuRangement(tenantId: string): Promise<ContexteDeRangement | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{
      user_id: string;
      fournisseur: FournisseurDeCompte;
      role: string;
      frappe_site: string | null;
      actif: boolean;
      natures: string[];
      depuis: string;
      curseurs: unknown;
      racine: string | null;
      lien: string | null;
      dossiers: unknown;
    }>(
      `SELECT r.user_id, c.fournisseur, u.role, t.frappe_site, r.actif, r.natures, r.depuis, r.curseurs, r.racine, r.lien, r.dossiers
         FROM rangements r
         JOIN comptes_relies c ON c.id = r.compte_id
         JOIN users u   ON u.id = r.user_id
         JOIN tenants t ON t.id = r.tenant_id
        WHERE r.tenant_id = $1 AND u.deactivated_at IS NULL`,
      [tenantId],
    ),
  );
  const l = rows[0];
  if (!l || !l.frappe_site) return null;
  return {
    userId: l.user_id,
    fournisseur: l.fournisseur,
    estDirigeant: l.role === "manager",
    site: l.frappe_site,
    actif: l.actif,
    natures: naturesPropres(l.natures),
    depuis: l.depuis,
    curseurs: enTexte(l.curseurs),
    racine: l.racine,
    lien: l.lien,
    dossiers: enTexte(l.dossiers),
  };
}

/** Prend la passe, ou renonce si une autre la tient déjà. Une DATE, pas un verrou — voir `agenda/miroir-depot.ts`. */
export async function prendreLaPasse(tenantId: string, perimeApresS = 900): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE rangements
          SET passe_debutee_le = now()
        WHERE tenant_id = $1
          AND (passe_debutee_le IS NULL OR passe_debutee_le < now() - make_interval(secs => $2))
        RETURNING 1`,
      [tenantId, perimeApresS],
    ),
  );
  return rows.length > 0;
}

/** Note l'issue d'une passe et rend la main. */
export async function noterPasse(tenantId: string, o: { succes: boolean; detail: string }): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE rangements
          SET passe_debutee_le = NULL,
              derniere_passe_le = now(),
              dernier_succes_le = CASE WHEN $2 THEN now() ELSE dernier_succes_le END,
              dernier_detail = $3,
              echecs_de_suite = CASE WHEN $2 THEN 0 ELSE echecs_de_suite + 1 END
        WHERE tenant_id = $1`,
      [tenantId, o.succes, o.detail.slice(0, 300)],
    ),
  ).catch((err) => {
    // La trace n'a pas pu être écrite : la passe, elle, a eu lieu.
    console.error("[rangement] issue de la passe non notée", err instanceof Error ? err.name : err);
  });
}

/** Combien de documents sont constatés chez le fournisseur. */
export async function nombreDeRanges(tenantId: string): Promise<number> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ n: string }>("SELECT count(*) AS n FROM rangement_fichiers WHERE tenant_id = $1 AND fichier IS NOT NULL", [tenantId]),
  );
  return Number(rows[0]?.n ?? 0);
}

/** La mémoire du rangement de l'entreprise, telle que la passe la manipule. */
export function memoireDuRangement(tenantId: string): MemoireDeRangement {
  const q = <T extends Record<string, unknown>>(sql: string, valeurs: unknown[]) => withTenant(tenantId, (tx) => tx.query<T>(sql, valeurs));

  return {
    async connus(nature, documents) {
      if (documents.length === 0) return new Set();
      const { rows } = await q<{ document: string }>(
        "SELECT document FROM rangement_fichiers WHERE tenant_id = $1 AND nature = $2 AND document = ANY($3::text[])",
        [tenantId, nature, [...documents]],
      );
      return new Set(rows.map((l) => l.document));
    },

    async aReprendre(max) {
      if (max <= 0) return [];
      const { rows } = await q<{ nature: string; document: string; chemin: string; nom: string; cle: string }>(
        // Trois essais d'affilée, puis un par jour, dix en tout. Les plus
        // anciens d'abord ; jamais essayé = servi en premier.
        `SELECT nature, document, chemin, nom, cle
           FROM rangement_fichiers
          WHERE tenant_id = $1 AND fichier IS NULL
            AND (essais < $2 OR (essais < $3 AND (essaye_le IS NULL OR essaye_le < now() - interval '24 hours')))
          ORDER BY essaye_le ASC NULLS FIRST, document
          LIMIT $4`,
        [tenantId, ESSAIS_DE_SUITE, ESSAIS_MAX, max],
      );
      return rows.flatMap((l): LigneDeFichier[] => {
        const [nature] = naturesPropres([l.nature]);
        return nature ? [{ nature, document: l.document, chemin: l.chemin, nom: l.nom, cle: l.cle }] : [];
      });
    },

    async preparer(l) {
      await q(
        `INSERT INTO rangement_fichiers (tenant_id, nature, document, chemin, nom, cle)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, nature, document) DO NOTHING`,
        [tenantId, l.nature, l.document.slice(0, 140), l.chemin.slice(0, 80), l.nom.slice(0, 260), l.cle.slice(0, 40)],
      );
    },

    async tenter(nature, document) {
      await q("UPDATE rangement_fichiers SET essaye_le = now() WHERE tenant_id = $1 AND nature = $2 AND document = $3", [
        tenantId,
        nature,
        document.slice(0, 140),
      ]);
    },

    async confirmer(nature, document, fichier) {
      await q(
        `UPDATE rangement_fichiers SET fichier = $4, erreur = NULL, range_le = now()
          WHERE tenant_id = $1 AND nature = $2 AND document = $3`,
        [tenantId, nature, document.slice(0, 140), fichier],
      );
    },

    async echouer(nature, document, motif, definitif) {
      await q(
        `UPDATE rangement_fichiers
            SET essais = CASE WHEN $5 THEN $6 ELSE essais + 1 END, erreur = $4
          WHERE tenant_id = $1 AND nature = $2 AND document = $3`,
        [tenantId, nature, document.slice(0, 140), motif, definitif, ESSAIS_MAX],
      );
    },

    async poserRacine(id, lien) {
      await q("UPDATE rangements SET racine = $2, lien = $3, maj_le = now() WHERE tenant_id = $1", [tenantId, id, lien]);
    },

    async poserDossier(chemin, id) {
      await q(
        id === null
          ? "UPDATE rangements SET dossiers = dossiers - $2::text, maj_le = now() WHERE tenant_id = $1"
          : "UPDATE rangements SET dossiers = jsonb_set(dossiers, ARRAY[$2::text], to_jsonb($3::text)), maj_le = now() WHERE tenant_id = $1",
        id === null ? [tenantId, chemin] : [tenantId, chemin, id],
      );
    },

    async poserCurseur(nature, horodatage) {
      await q("UPDATE rangements SET curseurs = jsonb_set(curseurs, ARRAY[$2::text], to_jsonb($3::text)), maj_le = now() WHERE tenant_id = $1", [
        tenantId,
        nature,
        horodatage.slice(0, 26),
      ]);
    },
  };
}

/**
 * Les entreprises dont le rangement est à relever, lues EN TRAVERS du parc.
 *
 * ⚠️  Une passe de fond n'a pas d'entreprise courante : sous RLS elle verrait
 *     zéro ligne, sans erreur. D'où le rôle d'exploitation, qui ne lit ici que
 *     QUI relever — ni dossier, ni nom de document (migration 065).
 */
export async function rangementsARelever(): Promise<string[]> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string }>(
      // `NULLS FIRST` : jamais relevé = servi en premier.
      `SELECT r.tenant_id
         FROM rangements r
         JOIN comptes_relies c ON c.id = r.compte_id
        WHERE r.actif AND c.rompue_le IS NULL
        ORDER BY r.derniere_passe_le ASC NULLS FIRST`,
    ),
  );
  return rows.map((l) => l.tenant_id);
}
