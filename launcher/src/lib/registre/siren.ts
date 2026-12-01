/**
 * Deux lectures du registre qui ne demandent aucune table : le nom d'une
 * entreprise qui a refusé sa diffusion, et le SIREN tiré d'un identifiant.
 *
 * ── Pourquoi un module à part ───────────────────────────────────────────────
 *
 * ⚠️  `fiche.ts` importe les nomenclatures du registre (`nomenclatures.ts`,
 *     60 Ko de libellés). Un écran qui y prendrait `sirenDe` les embarquerait
 *     dans le navigateur — vu le 12/10/2026 dans la construction de
 *     production : le bandeau « Compléter » pesait 76 Ko pour cette raison.
 *     Ce qui tourne dans le navigateur prend ses outils ICI ; un essai suit
 *     les imports de chaque écran et refuse que les tables en soient
 *     atteintes.
 *
 * ⚠️  PUR, et sans aucun import.
 */

/**
 * Le nom d'une entreprise au registre — ou rien, quand elle a demandé qu'il ne
 * soit pas diffusé (relevé le 12/10/2026 sur la fiche de l'exploitant
 * lui-même : « [NON-DIFFUSIBLE] »).
 */
export function nomDiffusible(nom: string): string {
  return /non[\s-]*diffusible/i.test(nom) ? "" : nom.trim();
}

/**
 * Les neuf chiffres d'un SIREN, tirés d'un SIREN ou d'un SIRET tels qu'un avis
 * les écrit (espaces, points). Vide quand ce n'est ni l'un ni l'autre : on ne
 * devine pas un identifiant.
 */
export function sirenDe(identifiant: string | null | undefined): string {
  const chiffres = (identifiant ?? "").replace(/[\s.-]/g, "");
  return /^\d{14}$/.test(chiffres) || /^\d{9}$/.test(chiffres) ? chiffres.slice(0, 9) : "";
}
