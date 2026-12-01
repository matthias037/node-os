import "server-only";

import { estUnFournisseur, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { withTenant } from "@/lib/db/tenant";

/**
 * Les dossiers que la personne a ouverts à son assistant, en base : la liste,
 * et la trace de ce qui s'y est fait.
 *
 * ⚠️  AUCUN fichier ne passe par ce module. Ce qu'il écrit : l'identifiant d'un
 *     dossier chez son fournisseur, le nom qu'il portait, une date, un nombre.
 *
 * ⚠️  Comme pour les comptes reliés, chaque requête porte la PERSONNE
 *     (`user_id`). La base cloisonne par entreprise, pas par personne : une
 *     requête sans elle ouvrirait à l'assistant d'un salarié les dossiers de
 *     son Dirigeant.
 */

/** Dossiers ouverts par compte relié. Assez pour un métier ; assez peu pour qu'une recherche reste bornée. */
export const DOSSIERS_MAX = 20;

export interface DossierOuvert {
  /** NOTRE identifiant de la ligne — celui que l'écran renvoie pour refermer. */
  id: string;
  /** L'identifiant du dossier chez le fournisseur. */
  dossier: string;
  /** Le nom qu'il portait quand la personne l'a coché. */
  nom: string;
  ouvertLe: string;
  /** La dernière fois que l'assistant y a regardé. */
  luLe: string | null;
  /** Combien de fichiers il y a lus depuis l'ouverture. */
  fichiersLus: number;
}

export interface CompteEtDossiers {
  fournisseur: Fournisseur;
  /** L'adresse du compte relié. */
  compte: string;
  portees: string[];
  rompue: boolean;
  /** Un miroir d'agenda, un rangement ou la lecture des rendez-vous s'appuie sur ce compte : il sert à autre chose. */
  employe: boolean;
  dossiers: DossierOuvert[];
}

interface LigneDeDossier {
  id: string;
  compte_id: string;
  dossier: string;
  nom: string;
  ouvert_le: Date;
  lu_le: Date | null;
  fichiers_lus: number;
}

const enDossier = (l: LigneDeDossier): DossierOuvert => ({
  id: l.id,
  dossier: l.dossier,
  nom: l.nom,
  ouvertLe: l.ouvert_le.toISOString(),
  luLe: l.lu_le?.toISOString() ?? null,
  fichiersLus: l.fichiers_lus,
});

/** Les comptes reliés de la personne et, pour chacun, les dossiers qu'elle y a ouverts. */
export async function comptesEtDossiers(tenantId: string, userId: string): Promise<CompteEtDossiers[]> {
  return withTenant(tenantId, async (tx) => {
    const comptes = await tx.query<{ id: string; fournisseur: string; compte: string; portees: string[]; rompue_le: Date | null; employe: boolean }>(
      `SELECT c.id, c.fournisseur, c.compte, c.portees, c.rompue_le,
              (EXISTS (SELECT 1 FROM agenda_miroirs m WHERE m.compte_id = c.id)
               OR EXISTS (SELECT 1 FROM rangements r WHERE r.compte_id = c.id)
               OR EXISTS (SELECT 1 FROM rendezvous_lectures l WHERE l.compte_id = c.id)) AS employe
         FROM comptes_relies c
        WHERE c.user_id = $1`,
      [userId],
    );
    const dossiers = await tx.query<LigneDeDossier>(
      `SELECT d.id, d.compte_id, d.dossier, d.nom, d.ouvert_le, d.lu_le, d.fichiers_lus
         FROM dossiers_ouverts d JOIN comptes_relies c ON c.id = d.compte_id
        WHERE d.user_id = $1 AND c.user_id = $1
        ORDER BY d.ouvert_le, d.id`,
      [userId],
    );
    return comptes.rows
      .filter((c) => estUnFournisseur(c.fournisseur))
      .map((c) => ({
        fournisseur: c.fournisseur as Fournisseur,
        compte: c.compte,
        portees: c.portees,
        rompue: c.rompue_le !== null,
        employe: c.employe,
        dossiers: dossiers.rows.filter((d) => d.compte_id === c.id).map(enDossier),
      }));
  });
}

/** Les dossiers que la personne a ouverts chez ce fournisseur — ce à quoi son assistant s'en tient. */
export async function dossiersOuverts(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<DossierOuvert[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<LigneDeDossier>(
      `SELECT d.id, d.compte_id, d.dossier, d.nom, d.ouvert_le, d.lu_le, d.fichiers_lus
         FROM dossiers_ouverts d JOIN comptes_relies c ON c.id = d.compte_id
        WHERE d.user_id = $1 AND c.user_id = $1 AND c.fournisseur = $2
        ORDER BY d.ouvert_le, d.id`,
      [userId, fournisseur],
    ),
  );
  return rows.map(enDossier);
}

/** Les fournisseurs chez qui la personne a ouvert au moins un dossier. */
export async function fournisseursAvecDossiers(tenantId: string, userId: string): Promise<Fournisseur[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ fournisseur: string }>(
      `SELECT DISTINCT c.fournisseur
         FROM dossiers_ouverts d JOIN comptes_relies c ON c.id = d.compte_id
        WHERE d.user_id = $1 AND c.user_id = $1`,
      [userId],
    ),
  );
  return rows.map((l) => l.fournisseur).filter(estUnFournisseur);
}

export type IssueDOuverture = "ouvert" | "deja" | "plein" | "sans_compte";

/**
 * La personne ouvre un dossier à son assistant.
 *
 * Le compte est pris sous verrou le temps de compter : deux clics simultanés ne
 * font pas passer la liste au-delà de sa borne.
 *
 * ⚠️  Ne vérifie PAS que le dossier existe chez le fournisseur, ni qu'il est à
 *     la personne : c'est à l'appelant de l'avoir constaté, par un appel réel
 *     (`lib/dossiers/service.ts`). Ici on n'écrit que ce qu'il a établi.
 */
export async function ouvrirDossier(
  tenantId: string,
  userId: string,
  fournisseur: Fournisseur,
  o: { dossier: string; nom: string },
): Promise<IssueDOuverture> {
  // ⚠️  Jamais tronqué : un identifiant coupé désignerait un AUTRE dossier, ou
  //     aucun. L'appelant écarte ce qui dépasse (`identifiantPlausible`), et la
  //     colonne refuse le reste à grand bruit.
  const dossier = o.dossier;
  return withTenant(tenantId, async (tx): Promise<IssueDOuverture> => {
    const compte = await tx.query<{ id: string }>("SELECT id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2 FOR UPDATE", [userId, fournisseur]);
    const compteId = compte.rows[0]?.id;
    if (!compteId) return "sans_compte";

    // Déjà ouvert : on rafraîchit seulement son nom, qui a pu changer chez le fournisseur.
    const deja = await tx.query("UPDATE dossiers_ouverts SET nom = $3 WHERE compte_id = $1 AND dossier = $2 AND user_id = $4", [
      compteId,
      dossier,
      o.nom.slice(0, 200),
      userId,
    ]);
    if ((deja.rowCount ?? 0) > 0) return "deja";

    const compteur = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM dossiers_ouverts WHERE compte_id = $1 AND user_id = $2", [
      compteId,
      userId,
    ]);
    if ((compteur.rows[0]?.n ?? 0) >= DOSSIERS_MAX) return "plein";

    await tx.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, $4, $5)", [
      compteId,
      tenantId,
      userId,
      dossier,
      o.nom.slice(0, 200),
    ]);
    return "ouvert";
  });
}

/** La personne referme UN dossier. Plus rien n'y est lu dès cet instant. */
export async function fermerDossier(tenantId: string, userId: string, id: string): Promise<boolean> {
  const { rowCount } = await withTenant(tenantId, (tx) => tx.query("DELETE FROM dossiers_ouverts WHERE id = $2 AND user_id = $1", [userId, id]));
  return (rowCount ?? 0) > 0;
}

/** La personne referme TOUS ses dossiers chez ce fournisseur. */
export async function fermerLesDossiers(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<number> {
  const { rowCount } = await withTenant(tenantId, (tx) =>
    tx.query(
      `DELETE FROM dossiers_ouverts
        WHERE user_id = $1
          AND compte_id IN (SELECT id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2)`,
      [userId, fournisseur],
    ),
  );
  return rowCount ?? 0;
}

/**
 * Note que l'assistant vient de REGARDER dans ces dossiers ouverts : une liste,
 * une recherche.
 *
 * ⚠️  Une date — jamais ce qui a été cherché, ni ce qui a été trouvé.
 */
export async function noterRegards(tenantId: string, userId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await withTenant(tenantId, (tx) =>
    tx.query("UPDATE dossiers_ouverts SET lu_le = now() WHERE user_id = $1 AND id = ANY($2::uuid[])", [userId, [...ids]]),
  );
}

/**
 * Note que l'assistant vient de LIRE un fichier de ce dossier ouvert.
 *
 * ⚠️  Une date, un de plus au compteur — jamais le nom du fichier, ni son contenu.
 */
export async function noterFichierLu(tenantId: string, userId: string, id: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query("UPDATE dossiers_ouverts SET lu_le = now(), fichiers_lus = fichiers_lus + 1 WHERE id = $2 AND user_id = $1", [userId, id]),
  );
}
