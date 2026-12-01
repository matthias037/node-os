import "server-only";

import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

import { withTenant } from "@/lib/db/tenant";
import { dossiersDans } from "./depot-dossiers";
import { cheminDe, dossiersVisibles, type Personne } from "./dossiers";
import {
  PASSAGES_PAR_DOCUMENT,
  sansAccents,
  type EtatDeDocument,
  type ModeDeRecherche,
  type NatureDeDocument,
  type Passage,
  type PassageTrouve,
} from "./regles";

/**
 * Où vivent les Documents d'entreprise : la base (texte, passages, compteur)
 * et le volume `documents_entreprise` (les originaux).
 *
 * ⚠️  Tout passe par `withTenant` : la RLS forcée de la migration 092 borne
 *     chaque requête à l'entreprise de la session, même si une condition
 *     `tenant_id` venait à manquer ici.
 */

export interface DocumentEntreprise {
  id: string;
  nom: string;
  nature: NatureDeDocument;
  type: string;
  octets: number;
  chemin: string;
  etat: EtatDeDocument;
  motif: string | null;
  pages: number | null;
  pagesLues: number;
  caracteres: number;
  /** Écrit par un tiers (migration 093) : ses passages se lisent comme un texte extérieur. */
  tiers: boolean;
  /** Son dossier (migration 095) ; absent ou `null` : à la racine. */
  dossierId?: string | null;
  deposePar: string | null;
  deposeLe: Date;
  majLe: Date;
}

interface Ligne {
  id: string;
  nom: string;
  nature: NatureDeDocument;
  type: string;
  octets: number;
  chemin: string;
  etat: EtatDeDocument;
  motif: string | null;
  pages: number | null;
  pages_lues: number;
  caracteres: number;
  tiers: boolean;
  dossier_id: string | null;
  auteur: string | null;
  depose_le: Date;
  maj_le: Date;
}

const COLONNES = `d.id, d.nom, d.nature, d.type, d.octets, d.chemin, d.etat, d.motif, d.pages, d.pages_lues,
  d.caracteres, d.tiers, d.dossier_id, u.full_name AS auteur, d.depose_le, d.maj_le`;

const enDocument = (l: Ligne): DocumentEntreprise => ({
  id: l.id,
  nom: l.nom,
  nature: l.nature,
  type: l.type,
  octets: l.octets,
  chemin: l.chemin,
  etat: l.etat,
  motif: l.motif,
  pages: l.pages,
  pagesLues: l.pages_lues,
  caracteres: l.caracteres,
  tiers: l.tiers,
  dossierId: l.dossier_id,
  deposePar: l.auteur,
  deposeLe: l.depose_le,
  majLe: l.maj_le,
});

/** Ce dont le service a besoin en base — passé, pour l'éprouver sans base. */
export interface DepotDesDocuments {
  lister(tenantId: string): Promise<DocumentEntreprise[]>;
  un(tenantId: string, id: string): Promise<DocumentEntreprise | null>;
  compter(tenantId: string): Promise<number>;
  parEmpreinte(tenantId: string, empreinte: string): Promise<{ id: string; nom: string } | null>;
  /** Les documents de ce nom DANS ce dossier (`null` : la racine) — ceux qu'un dépôt remplace. */
  parNom(tenantId: string, nom: string, dossierId?: string | null): Promise<string[]>;
  pagesDuMois(tenantId: string, mois: string): Promise<number>;
  ajouterPagesDuMois(tenantId: string, mois: string, pages: number): Promise<void>;
  creer(
    tenantId: string,
    d: {
      id: string; nom: string; nature: NatureDeDocument; type: string; octets: number; empreinte: string; chemin: string;
      pages: number | null; tiers: boolean; deposePar: string; dossierId?: string | null;
    },
  ): Promise<void>;
  terminer(tenantId: string, id: string, r: { passages: readonly Passage[]; pages: number | null; pagesLues: number; motif: string | null }): Promise<boolean>;
  echouer(tenantId: string, id: string, motif: string): Promise<void>;
  /** Retire le document et ses passages ; rend le chemin de l'original à effacer. */
  supprimer(tenantId: string, id: string): Promise<string | null>;
  /** Dit le document écrit par un tiers, ou non. Faux s'il n'existe pas. */
  marquerTiers(tenantId: string, id: string, tiers: boolean): Promise<boolean>;
}

export const DEPOT_REEL: DepotDesDocuments = {
  lister: (tenantId) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<Ligne>(
        `SELECT ${COLONNES}
           FROM documents_entreprise d
           LEFT JOIN users u ON u.id = d.depose_par AND u.tenant_id = d.tenant_id
          ORDER BY d.depose_le DESC`,
      );
      return rows.map(enDocument);
    }),

  un: (tenantId, id) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<Ligne>(
        `SELECT ${COLONNES}
           FROM documents_entreprise d
           LEFT JOIN users u ON u.id = d.depose_par AND u.tenant_id = d.tenant_id
          WHERE d.id = $1`,
        [id],
      );
      return rows[0] ? enDocument(rows[0]) : null;
    }),

  compter: (tenantId) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM documents_entreprise");
      return Number(rows[0]?.n ?? 0);
    }),

  parEmpreinte: (tenantId, empreinte) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ id: string; nom: string }>(
        "SELECT id, nom FROM documents_entreprise WHERE empreinte = $1",
        [empreinte],
      );
      return rows[0] ?? null;
    }),

  parNom: (tenantId, nom, dossierId) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "SELECT id FROM documents_entreprise WHERE lower(nom) = lower($1) AND dossier_id IS NOT DISTINCT FROM $2",
        [nom, dossierId ?? null],
      );
      return rows.map((r) => r.id);
    }),

  pagesDuMois: (tenantId, mois) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ pages: number }>("SELECT pages FROM documents_ocr_mois WHERE mois = $1", [mois]);
      return rows[0]?.pages ?? 0;
    }),

  ajouterPagesDuMois: async (tenantId, mois, pages) => {
    if (pages <= 0) return;
    await withTenant(tenantId, (tx) =>
      tx.query(
        `INSERT INTO documents_ocr_mois (tenant_id, mois, pages) VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, mois) DO UPDATE SET pages = documents_ocr_mois.pages + EXCLUDED.pages`,
        [tenantId, mois, pages],
      ),
    );
  },

  creer: async (tenantId, d) => {
    await withTenant(tenantId, (tx) =>
      tx.query(
        `INSERT INTO documents_entreprise (id, tenant_id, nom, nature, type, octets, empreinte, chemin, pages, tiers, depose_par, dossier_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [d.id, tenantId, d.nom, d.nature, d.type, d.octets, d.empreinte, d.chemin, d.pages, d.tiers, d.deposePar, d.dossierId ?? null],
      ),
    );
  },

  terminer: (tenantId, id, r) =>
    withTenant(tenantId, async (tx) => {
      // Le document a pu être retiré pendant sa lecture : on n'écrit rien pour lui.
      const { rowCount } = await tx.query(
        `UPDATE documents_entreprise
            SET etat = 'lu', motif = $2, pages = COALESCE($3, pages), pages_lues = $4, caracteres = $5, maj_le = now()
          WHERE id = $1 AND etat = 'en_lecture'`,
        [id, r.motif, r.pages, r.pagesLues, r.passages.reduce((n, p) => n + p.texte.length, 0)],
      );
      if (!rowCount) return false;
      // Les passages d'un coup. L'index est calculé ICI, sur le texte sans
      // accents : `unaccent()` n'est pas utilisable dans un index (migration 092).
      await tx.query(
        `INSERT INTO documents_passages (tenant_id, document_id, rang, page, texte, recherche)
         SELECT $1, $2, x.rang, x.page, x.texte, to_tsvector('french', x.plat)
           FROM unnest($3::int[], $4::int[], $5::text[], $6::text[]) AS x(rang, page, texte, plat)`,
        [
          tenantId,
          id,
          r.passages.map((p) => p.rang),
          r.passages.map((p) => p.page),
          r.passages.map((p) => p.texte),
          r.passages.map((p) => sansAccents(p.texte)),
        ],
      );
      return true;
    }),

  echouer: async (tenantId, id, motif) => {
    await withTenant(tenantId, (tx) =>
      tx.query(
        "UPDATE documents_entreprise SET etat = 'illisible', motif = $2, maj_le = now() WHERE id = $1",
        [id, motif.slice(0, 300)],
      ),
    );
  },

  supprimer: (tenantId, id) =>
    withTenant(tenantId, async (tx) => {
      // Les passages partent avec le document (clé étrangère en cascade).
      const { rows } = await tx.query<{ chemin: string }>(
        "DELETE FROM documents_entreprise WHERE id = $1 RETURNING chemin",
        [id],
      );
      return rows[0]?.chemin ?? null;
    }),

  marquerTiers: (tenantId, id, tiers) =>
    withTenant(tenantId, async (tx) => {
      const { rowCount } = await tx.query("UPDATE documents_entreprise SET tiers = $2, maj_le = now() WHERE id = $1", [id, tiers]);
      return (rowCount ?? 0) > 0;
    }),
};

// ── La recherche (lot 2) ─────────────────────────────────────────────────────

/** Ce dont la recherche a besoin en base — passé, pour l'éprouver sans base. */
export interface RechercheDesDocuments {
  /** L'entreprise a-t-elle au moins un document LU ? Sans lui, rien à chercher ni à reformuler. */
  aDesDocumentsLus(tenantId: string): Promise<boolean>;
  /**
   * Les passages qui répondent à ces mots (`motsDeRecherche`), les meilleurs
   * d'abord : ceux qui portent le plus de mots cherchés, puis la densité.
   */
  rechercher(tenantId: string, mots: string, limite: number, mode: ModeDeRecherche, personne?: Personne): Promise<PassageTrouve[]>;
}

/**
 * ── Comment la requête juge un passage ──────────────────────────────────────
 *
 * Les mots sont réduits à leur racine par le français de PostgreSQL (« délais »
 * → « delai »), qui retire aussi ses mots vides. Un passage est CANDIDAT s'il
 * en porte au moins un (un OU, servi par l'index GIN), RETENU s'il en porte
 * assez (`motsExiges`, recopié en SQL ci-dessous), puis classé : le nombre de
 * mots trouvés d'abord, `ts_rank_cd` ensuite.
 *
 * ⚠️  Les racines sont recollées en requête par `quote_literal` : chacune est
 *     un littéral, jamais de la syntaxe. Les mots arrivent déjà réduits à des
 *     lettres et des chiffres (`motsDeRecherche`) ; c'est la seconde garde.
 */
const REQUETE_DE_RECHERCHE = `
  WITH q AS (
    SELECT l.racines, cardinality(l.racines) AS cherches,
           CASE WHEN cardinality(l.racines) > 0
                THEN array_to_string(ARRAY(SELECT quote_literal(x) FROM unnest(l.racines) x), ' | ')::tsquery
           END AS requete
      FROM (SELECT tsvector_to_array(to_tsvector('french', $1)) AS racines) l
  ), candidats AS (
    SELECT p.document_id, p.page, p.rang, p.texte, d.nom, d.tiers, d.dossier_id,
           (SELECT count(*) FROM unnest(q.racines) x WHERE p.recherche @@ quote_literal(x)::tsquery)::int AS trouves,
           q.cherches,
           ts_rank_cd(p.recherche, q.requete, 32) AS score
      FROM q, documents_passages p
      JOIN documents_entreprise d ON d.id = p.document_id AND d.tenant_id = p.tenant_id
     WHERE q.cherches > 0 AND d.etat = 'lu' AND p.recherche @@ q.requete
       -- Les dossiers que la personne voit (095) ; NULL : le Dirigeant, tous.
       AND (d.dossier_id IS NULL OR $5::uuid[] IS NULL OR d.dossier_id = ANY($5::uuid[]))
  ), retenus AS (
    SELECT *, row_number() OVER (PARTITION BY document_id ORDER BY trouves DESC, score DESC, rang) AS dans_le_document
      FROM candidats
     WHERE trouves >= CASE
             WHEN $3 = 'mots_cles' THEN least(cherches, 2)
             WHEN cherches <= 2 THEN cherches
             ELSE ceil(cherches / 2.0)
           END
  )
  SELECT document_id, nom, page, texte, tiers, dossier_id
    FROM retenus
   WHERE dans_le_document <= $4
   ORDER BY trouves DESC, score DESC, document_id, rang
   LIMIT $2`;

/**
 * Le forfait de l'entreprise, relu en base — pour un appelant qui n'a pas de
 * session sous la main (un outil d'assistant). `null` si la ligne est
 * illisible : dans le doute, la fonction reste fermée.
 */
export async function forfaitDe(tenantId: string): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: string }>("SELECT plan FROM tenants WHERE id = $1", [tenantId]);
    return rows[0]?.plan ?? null;
  });
}

export const RECHERCHE_REELLE: RechercheDesDocuments = {
  aDesDocumentsLus: (tenantId) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query("SELECT 1 FROM documents_entreprise WHERE etat = 'lu' LIMIT 1");
      return rows.length > 0;
    }),

  rechercher: (tenantId, mots, limite, mode, personne) =>
    withTenant(tenantId, async (tx) => {
      // Sans personne dite, seuls les documents de la racine : un appelant qui
      // oublierait de dire pour qui il cherche ne verrait pas un dossier fermé.
      const dossiers = personne ? await dossiersDans(tx) : [];
      const visibles = personne ? dossiersVisibles(dossiers, personne) : new Set<string>();
      // Désaccentué comme l'index l'a été (`terminer`) : « délai » trouve « delai ».
      const { rows } = await tx.query<{ document_id: string; nom: string; page: number | null; texte: string; tiers: boolean; dossier_id: string | null }>(
        REQUETE_DE_RECHERCHE,
        [sansAccents(mots), limite, mode, PASSAGES_PAR_DOCUMENT, visibles === null ? null : [...visibles]],
      );
      return rows.map((r) => {
        const dossier = r.dossier_id ? cheminDe(dossiers, r.dossier_id).map((d) => d.nom).join(" / ") : "";
        return { documentId: r.document_id, nom: r.nom, page: r.page, texte: r.texte, tiers: r.tiers, ...(dossier ? { dossier } : {}) };
      });
    }),
};

// ── Le volume des originaux ──────────────────────────────────────────────────

/** Racine du volume. Surchargée en production par la variable. */
const racine = () => process.env.DOCUMENTS_DIR?.trim() || "/data/documents";

/**
 * Chemin absolu d'un original, avec garde anti-traversée.
 *
 * Le chemin vient de la base, donc de nous — `<tenant>/<document>`, deux UUID
 * que nous tirons, contrôlés par la migration. La vérification ferme tout de
 * même la question pour de bon.
 */
export function cheminAbsolu(relatif: string): string {
  const base = normalize(racine());
  const absolu = normalize(join(base, relatif));
  if (!absolu.startsWith(base + "/")) throw new Error("Chemin de document hors du volume.");
  return absolu;
}

/** Ce dont le service a besoin sur le disque — passé, pour l'éprouver sans disque. */
export interface VolumeDesOriginaux {
  ecrire(chemin: string, octets: Buffer): Promise<void>;
  lire(chemin: string): Promise<Buffer>;
  effacer(chemin: string): Promise<void>;
}

export const VOLUME_REEL: VolumeDesOriginaux = {
  ecrire: async (chemin, octets) => {
    const absolu = cheminAbsolu(chemin);
    await mkdir(dirname(absolu), { recursive: true });
    await writeFile(absolu, octets);
  },
  lire: (chemin) => readFile(cheminAbsolu(chemin)),
  effacer: async (chemin) => {
    try {
      await unlink(cheminAbsolu(chemin));
    } catch (err) {
      // Déjà absent : l'objectif est atteint. Une erreur ici ne doit pas
      // empêcher le retrait du document, qui deviendrait impossible à effacer.
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error("[documents] original non effacé", err);
    }
  },
};

/**
 * Efface le dossier d'une entreprise sur le volume — à sa suppression.
 *
 * La cascade de la base ne touche pas le disque : sans cet appel, les
 * originaux d'un espace supprimé y resteraient.
 */
export async function effacerLesOriginauxDe(tenantId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) return;
  await rm(cheminAbsolu(tenantId), { recursive: true, force: true });
}
