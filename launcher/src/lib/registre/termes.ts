/**
 * Les bornes d'une recherche au registre — ce que l'écran et le serveur
 * partagent, sans rien d'autre : un écran qui les prendrait dans `candidat.ts`
 * embarquerait les nomenclatures dans le navigateur (voir `siren.ts`).
 *
 * ⚠️  PUR, et sans aucun import.
 */

/** Cinq propositions : au-delà, le nom cherché est trop vague — mieux vaut le préciser que faire défiler. */
export const CANDIDATS_MAX = 5;

/** Deux caractères au moins : en dessous, le registre rend n'importe quoi. */
export const TERMES_MIN = 2;

/** Ce que la personne cherche, mis aux bornes : du texte sur une ligne, cent vingt caractères au plus. */
export function termesPropres(q: unknown): string {
  if (typeof q !== "string") return "";
  return (
    q
      // Les caractères de contrôle d'abord : un retour à la ligne collé avec le nom ne part pas au registre.
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120)
  );
}
