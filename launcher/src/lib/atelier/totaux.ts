/**
 * Les totaux d'une liste, calculés par le CODE.
 *
 * ── Pourquoi une liste rend aussi ses sommes ───────────────────────────────
 *
 * Le banc d'essai du 01/10/2026 : à « quelles factures sont en retard, et pour
 * combien ? », le modèle a lu trois factures — 3 120 €, 900 € et 5 100 € — et
 * annoncé « un total de 8 120 € ». Les trois lignes étaient justes ; l'addition,
 * faite de tête, était fausse de mille euros.
 *
 * La consigne lui dit de demander ses totaux à la base. Il ne le fait pas
 * toujours, et il ne le fera jamais à coup sûr. La liste rend donc elle-même la
 * somme de ses colonnes chiffrées : le chiffre exact est sous ses yeux, il n'a
 * plus rien à calculer.
 *
 * PUR : partagé par l'outil et par le banc d'essai.
 */

/** Les colonnes dont la somme a un sens : des montants et des quantités. */
const ADDITIONNABLE = /(total|amount|montant|value|valeur|paid|qty|quantit|outstanding|balance|heures|hours)/i;

export function totauxDesLignes(
  lignes: readonly Record<string, unknown>[],
  champs: readonly string[],
): Record<string, number> | undefined {
  if (lignes.length < 2) return undefined;
  const totaux: Record<string, number> = {};
  for (const champ of champs) {
    if (!ADDITIONNABLE.test(champ)) continue;
    const valeurs = lignes.map((l) => l[champ]);
    if (!valeurs.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
    // Au centime : des flottants additionnés tels quels rendent 9119,999999.
    totaux[champ] = Math.round((valeurs as number[]).reduce((s, v) => s + v, 0) * 100) / 100;
  }
  return Object.keys(totaux).length ? totaux : undefined;
}
