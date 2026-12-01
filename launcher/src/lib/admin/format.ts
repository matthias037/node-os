/**
 * Les formats des écrans d'exploitation — partagés par toutes leurs pages,
 * pour qu'un montant s'écrive pareil sur « Revenus » et sur « Vue d'ensemble ».
 */

export const euros = (v: number) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    // Les coûts LLM se comptent en fractions de centime : deux décimales
    // afficheraient « 0,00 € » pour des milliers d'appels bien réels.
    minimumFractionDigits: 2,
    maximumFractionDigits: v !== 0 && Math.abs(v) < 1 ? 4 : 2,
  }).format(v);

export const nombre = (v: number) => new Intl.NumberFormat("fr-FR").format(v);

/** « 0,67 c€ » — le coût d'un tour d'agent se lit en centimes, pas en euros. */
export const centimes = (v: number) =>
  `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} c€`;

/** « 1,50 $ » — les tarifs du fournisseur sont publiés en dollars, et se lisent tels quels. */
export const dollars = (v: number) =>
  `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} $`;

/** « 1 appel », « 2 appels ». En français, zéro reste au singulier. */
export const pluriel = (v: number, singulier: string, plurielForme?: string) =>
  `${nombre(v)} ${Math.abs(v) >= 2 ? (plurielForme ?? `${singulier}s`) : singulier}`;

/** `Intl` lève sur une date invalide ; on préfère un tiret à un écran cassé. */
export function dateCourte(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(d);
}

/** « +12 % », « −8 % », « — » quand la comparaison n'a pas de sens. */
export function signePct(v: number | null): string {
  if (v === null) return "—";
  if (v === 0) return "0 %";
  return `${v > 0 ? "+" : "−"}${Math.abs(v)} %`;
}
