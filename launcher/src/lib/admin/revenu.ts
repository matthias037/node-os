import { MOIS_OFFERTS_ANNUEL, PLANS, estPayant, prixMensuelCents, type PlanId } from "@/config/plans";

/**
 * Ce qu'une entreprise RAPPORTE par mois — la seule définition du produit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LES TROIS DÉFAUTS QUE CE MODULE REMPLACE (relevés le 04/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Ce jour-là, l'espace d'exploitation affichait 643 € de revenu mensuel sur une
 * carte et 675 € sur la courbe de la même page — pour un parc où AUCUNE
 * entreprise n'avait d'abonnement. Trois fautes, une par chiffre :
 *
 *   1. LES PLACES ÉTAIENT ADDITIONNÉES PAR FORFAIT avant d'être tarifées. Depuis
 *      les prix dégressifs (29/09/2026), la 5ᵉ place coûte moins que la 1ʳᵉ :
 *      onze places réparties sur deux entreprises ne valent pas onze places
 *      d'une seule. La grille se lit PAR ENTREPRISE.
 *
 *   2. UN FORFAIT ACCORDÉ COMPTAIT POUR UN REVENU. Un forfait posé par
 *      l'exploitant — son propre espace, un bac à sable, un geste commercial —
 *      n'est facturé par personne. Le revenu récurrent, c'est ce que Stripe
 *      prélève : un abonnement en cours, ou rien. Ce que valent les forfaits
 *      accordés est dit À PART, pour ce que c'est : un tarif public, non perçu.
 *
 *   3. UN ABONNEMENT ANNUEL COMPTAIT DOUZE MOIS. Il en paie dix
 *      (`MOIS_OFFERTS_ANNUEL`) : ramené au mois, il vaut dix douzièmes du tarif
 *      mensuel.
 *
 * Et le nombre de « clients payants » comptait les FORFAITS présents (deux au
 * plus), pas les entreprises.
 *
 * ⚠️  PUR : importé par la vue d'ensemble, par l'instantané quotidien et par les
 *     tests. Une seule définition — deux donneraient deux chiffres, et c'est la
 *     façon la plus sûre de ne plus croire ni l'un ni l'autre.
 */

export type Periodicite = "month" | "year";

/** Une entreprise, réduite à ce qui décide de ce qu'elle paie. */
export interface LigneDeRevenu {
  plan: PlanId;
  /** Les places OCCUPÉES — un compte désactivé n'en occupe pas : c'est la quantité que Stripe facture. */
  sieges: number;
  periodicite: Periodicite;
  /** Un abonnement Stripe est-il enregistré ? Sans lui, personne ne paie. */
  avecAbonnement: boolean;
}

/**
 * Le tarif de CE forfait pour CE nombre de places, ramené au mois, en centimes.
 *
 * Zéro pour le gratuit et pour le sur-devis : le premier ne rapporte rien, le
 * second n'a pas de prix public — l'inventer serait pire que de ne pas le compter.
 *
 * ⚠️  Ce n'est PAS encore un revenu : c'est ce que l'entreprise paierait. Voir
 *     `revenuDuParc`, qui ne retient que celles qui ont un abonnement.
 */
export function tarifMensuelCents(plan: PlanId, sieges: number, periodicite: Periodicite): number {
  if (!estPayant(plan)) return 0;
  const mensuel = prixMensuelCents(plan, Math.max(0, Math.floor(sieges)));
  if (mensuel === null) return 0;
  return periodicite === "year" ? Math.round((mensuel * (12 - MOIS_OFFERTS_ANNUEL)) / 12) : mensuel;
}

export interface RevenuDuParc {
  /** Ce que les abonnements en cours rapportent par mois, en centimes. */
  mrrCents: number;
  /** Les entreprises qui ont un abonnement sur un forfait payant. */
  clientsPayants: number;
  /** Dont celles qui paient à l'année. */
  clientsAnnuels: number;
  /**
   * Les forfaits payants que PERSONNE ne paie : accordés par l'exploitant.
   * Leur valeur est celle du tarif public — dite pour mémoire, jamais ajoutée.
   */
  accordes: { entreprises: number; valeurCents: number };
  /** Les entreprises sur un forfait sans prix public (« sur devis ») : comptées, jamais chiffrées. */
  surDevis: number;
}

export function revenuDuParc(lignes: readonly LigneDeRevenu[]): RevenuDuParc {
  const r: RevenuDuParc = {
    mrrCents: 0,
    clientsPayants: 0,
    clientsAnnuels: 0,
    accordes: { entreprises: 0, valeurCents: 0 },
    surDevis: 0,
  };
  for (const l of lignes) {
    if (PLANS[l.plan].tranches === null) {
      r.surDevis += 1;
      continue;
    }
    if (!estPayant(l.plan)) continue;
    const tarif = tarifMensuelCents(l.plan, l.sieges, l.periodicite);
    if (l.avecAbonnement) {
      r.mrrCents += tarif;
      r.clientsPayants += 1;
      if (l.periodicite === "year") r.clientsAnnuels += 1;
    } else {
      r.accordes.entreprises += 1;
      r.accordes.valeurCents += tarif;
    }
  }
  return r;
}
