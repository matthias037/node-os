/**
 * La grille de prix dégressive, dite en français — pour l'affichage.
 *
 * Depuis le 29/09/2026, les forfaits se paient par TRANCHES de places (voir
 * `GRILLES` dans `config/plans.ts`) : « 39 € pour la 1re personne, 33 € de la
 * 2e à la 4e… ». Cette phrase apparaît sur le site, à l'inscription, dans la
 * facturation et à l'écran d'équipe : elle vit ici, une seule fois, pour que
 * les quatre disent exactement la même chose que la grille.
 *
 * Module PUR (aucun accès réseau ni base) : utilisable côté client, et testé.
 */
import {
  GRILLES,
  PLANS,
  PREMIER_MOIS_ESSENTIEL_CENTS,
  estPayant,
  planAllows,
  planRank,
  type PlanId,
  type TrancheAffichee,
} from "@/config/plans";

/** « 39 € », « 28,50 € » : l'euro rond s'écrit sans décimales. */
export function eurosDe(cents: number): string {
  const entier = cents % 100 === 0;
  const valeur = entier
    ? (cents / 100).toLocaleString("fr-FR")
    : (cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // L'espace fine insécable de toLocaleString (milliers) reste ; l'euro suit
  // après une espace insécable, pour ne jamais passer seul à la ligne.
  return `${valeur} €`;
}

/** 1 → « 1re », 2 → « 2e » : l'abréviation française des rangs. */
export function rang(n: number): string {
  return n === 1 ? "1re" : `${n}e`;
}

/**
 * « 39 € pour la 1re personne, 33 € de la 2e à la 4e, 28 € de la 5e à la 7e ».
 *
 * `null` quand il n'y a rien à dire (forfait sur devis, grille vide).
 */
export function grilleEnPhrase(tranches: readonly TrancheAffichee[]): string | null {
  if (tranches.length === 0) return null;
  // Un prix POUR L'ENTREPRISE (Essentiel : 24,90 €, la seconde place à 0) : « 0 €
  // pour la 2e » se lirait comme une erreur. On dit ce que l'entreprise paie.
  if (prixDEntreprise(tranches)) {
    const a = tranches[tranches.length - 1].a;
    return `${eurosDe(tranches[0].cents)} pour l'entreprise, jusqu'à ${a} personne${a > 1 ? "s" : ""}`;
  }
  const morceaux = tranches.map((t, i) => {
    const prix = eurosDe(t.cents);
    if (t.de === t.a) return i === 0 ? `${prix} pour la ${rang(t.de)} personne` : `${prix} pour la ${rang(t.de)}`;
    return i === 0
      ? `${prix} de la ${rang(t.de)} à la ${rang(t.a)} personne`
      : `${prix} de la ${rang(t.de)} à la ${rang(t.a)}`;
  });
  return morceaux.join(", ");
}

/**
 * Une grille dont seule la première place se paie : un prix pour l'entreprise,
 * pas par personne (Essentiel, 16/10/2026).
 */
export function prixDEntreprise(tranches: readonly TrancheAffichee[]): boolean {
  return tranches.length > 1 && tranches[0].cents > 0 && tranches.slice(1).every((t) => t.cents === 0);
}

/**
 * L'offre d'Essentiel, dite une seule fois pour toutes les pages : « 1 € le
 * premier mois, puis 24,90 € par mois », jusqu'à deux personnes. Lue dans la
 * grille et dans la remise — jamais écrite à la main.
 */
export const OFFRE_ESSENTIEL = {
  premierMois: eurosDe(PREMIER_MOIS_ESSENTIEL_CENTS),
  parMois: eurosDe(GRILLES.essentiel[0].cents),
  places: PLANS.essentiel.maxSeats,
} as const;

/** Une tranche sur une ligne de tarif : « de la 2e à la 4e » … « 33 € ». */
export interface LigneDeGrille {
  places: string;
  prix: string;
}

/**
 * La grille en lignes, pour les cartes de la page publique : une tranche par
 * ligne, le prix aligné à droite. Écrite en phrase, la grille du Pro Business
 * passait sur trois lignes dans une carte étroite, et débordait de la hauteur
 * réservée (vu le 29/09/2026) ; en lignes, sa hauteur ne dépend plus de la
 * largeur de la carte.
 */
export function lignesDeGrille(tranches: readonly TrancheAffichee[]): LigneDeGrille[] {
  return tranches.map((t) => ({
    places: t.de === t.a ? `la ${rang(t.de)}` : `de la ${rang(t.de)} à la ${rang(t.a)}`,
    prix: eurosDe(t.cents),
  }));
}

/** « de 39 € à 28 € par personne et par mois » — la fourchette d'une grille. */
export function fourchette(tranches: readonly TrancheAffichee[]): { haut: string; bas: string } | null {
  if (tranches.length === 0) return null;
  return { haut: eurosDe(tranches[0].cents), bas: eurosDe(tranches[tranches.length - 1].cents) };
}

/**
 * Combien des `n` premières places tombent dans chaque tranche : 5 personnes au
 * Starter → [1, 3, 1] (la 1re, trois de la 2e à la 4e, la 5e). C'est ce que
 * le curseur des tarifs met en évidence, ligne par ligne. Au-delà du plafond,
 * les tranches restent pleines : le forfait ne s'étend pas.
 */
export function repartition(tranches: readonly TrancheAffichee[], n: number): number[] {
  return tranches.map((t) => Math.max(0, Math.min(n, t.a) - t.de + 1));
}

/** Les forfaits qui se souscrivent en ligne, du plus petit au plus grand. */
function forfaitsEnLigne(): PlanId[] {
  return (Object.keys(PLANS) as PlanId[]).filter(estPayant).sort((a, b) => planRank(a) - planRank(b));
}

/** Le plus grand nombre de places qu'on peut souscrire en ligne (20, au Pro Business). */
export function placesMaxEnLigne(): number {
  return Math.max(...forfaitsEnLigne().map((p) => PLANS[p].maxSeats));
}

/**
 * Le forfait à proposer à une équipe de `n` personnes : le premier forfait
 * PAYANT dont le plafond l'accueille, l'Enterprise au-delà. Jamais Essentiel
 * (ni, avant lui, le Freemium) : il n'a ni devis ni factures, et c'est ce que
 * viennent chercher les équipes qui regardent les tarifs.
 */
export function forfaitConseille(n: number): PlanId {
  return (
    forfaitsEnLigne().find((p) => planAllows(p, "erp") && PLANS[p].maxSeats >= n) ?? "enterprise"
  );
}
