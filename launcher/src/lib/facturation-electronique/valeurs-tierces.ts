/**
 * Neutraliser les valeurs d'une facture REÇUE, avant qu'elles touchent la base.
 *
 * ── Pourquoi ce module existe ───────────────────────────────────────────────
 *
 * N'importe qui peut nous adresser une facture : c'est le principe même de la
 * réforme. Son contenu n'est donc pas une donnée de confiance, et PostgreSQL,
 * lui, refuse net ce qui ne rentre pas dans ses colonnes — une date impossible,
 * un montant démesuré, un octet nul dans une chaîne.
 *
 * Ce refus, au milieu d'une relève, ne coûtait pas une facture mais TOUTES : le
 * curseur ne dépassant pas la facture fautive, la plateforme la rendait en
 * premier à chaque passage et la relève re-échouait au même endroit. Plus aucune
 * facture n'arrivait dans l'espace, indéfiniment.
 *
 * Mieux vaut donc une valeur absente qu'une relève bloquée : le contenu complet
 * est conservé à côté, tel que la plateforme l'a remis, et reste consultable.
 */

/** Une date ISO, ou rien. Le format est vérifié ET la date doit exister. */
export function dateSure(valeur: string | null | undefined): string | null {
  if (!valeur || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return null;
  const d = new Date(`${valeur}T00:00:00Z`);
  // `2026-02-31` passe la forme mais donne le 3 mars : la comparaison le voit.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valeur ? valeur : null;
}

/**
 * Un montant qui tient dans `numeric(14, 2)`, ou rien.
 *
 * Le seuil est volontairement bas devant la limite de la colonne : aucune
 * facture réelle n'atteint cent milliards, et un nombre qui les dépasse est un
 * signe d'erreur, pas une donnée à conserver.
 */
export function montantSur(valeur: number): number | null {
  return Number.isFinite(valeur) && Math.abs(valeur) < 1e11 ? valeur : null;
}

/**
 * Retire les octets nuls d'une structure, qu'aucun `jsonb` n'accepte.
 *
 * Passe par une sérialisation : c'est le seul endroit où un octet nul peut se
 * cacher (dans une chaîne, à n'importe quelle profondeur), et c'est exactement
 * la forme sous laquelle la valeur partira vers PostgreSQL.
 */
export function sansOctetNul<T>(valeur: T): T {
  return JSON.parse(JSON.stringify(valeur).replace(/\\u0000/g, "")) as T;
}
