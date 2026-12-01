/**
 * Le prix que Stripe encaissera porte-t-il EXACTEMENT la grille que la page affiche ?
 *
 * Depuis le 29/09/2026 les forfaits se vendent par TRANCHES (voir `GRILLES`
 * dans `config/plans.ts`) : un prix Stripe « tiered », mode « graduated ». La
 * caisse comparait un montant unique ; elle compare désormais la grille
 * entière — nombre de tranches, bornes et montants — avant d'ouvrir un
 * paiement. Au moindre écart, elle REFUSE : une caisse fermée dix minutes vaut
 * mieux qu'un prélèvement faux (voir `api/stripe/checkout`).
 *
 * Module PUR : il ne lit que l'objet renvoyé par `stripe.prices.retrieve(id,
 * { expand: ["tiers"] })`, ce qui le rend testable sans réseau.
 */
import type { BillingInterval, Tranche } from "@/config/plans";

/** Ce que la caisse lit d'un prix Stripe — le sous-ensemble utile. */
export interface PrixStripeLu {
  currency: string;
  active: boolean;
  billing_scheme?: string | null;
  tiers_mode?: string | null;
  recurring?: { interval?: string | null } | null;
  tiers?: Array<{ up_to: number | null; unit_amount: number | null; flat_amount?: number | null }> | null;
}

/**
 * `null` si le prix Stripe est conforme à la grille attendue ; sinon une courte
 * raison, destinée au journal (jamais au client).
 */
export function ecartDePrix(
  prix: PrixStripeLu,
  attendu: readonly Tranche[] | null,
  interval: BillingInterval,
): string | null {
  if (attendu === null) return "aucune grille attendue pour ce forfait";
  if (!prix.active) return "prix inactif";
  if (prix.currency !== "eur") return `devise ${prix.currency}`;
  if ((prix.recurring?.interval ?? null) !== interval) return `périodicité ${prix.recurring?.interval ?? "aucune"}`;
  if (prix.billing_scheme !== "tiered") return `mode de facturation ${prix.billing_scheme ?? "inconnu"} (attendu : tiered)`;
  if (prix.tiers_mode !== "graduated") return `mode de tranches ${prix.tiers_mode ?? "inconnu"} (attendu : graduated)`;

  const tiers = prix.tiers ?? [];
  if (tiers.length !== attendu.length) return `${tiers.length} tranches chez Stripe, ${attendu.length} attendues`;
  for (let i = 0; i < attendu.length; i++) {
    const t = tiers[i];
    const a = attendu[i];
    if ((t.up_to ?? null) !== a.jusqua) return `tranche ${i + 1} : borne ${t.up_to ?? "∞"}, attendue ${a.jusqua ?? "∞"}`;
    if (t.unit_amount !== a.cents) return `tranche ${i + 1} : ${t.unit_amount} centimes, attendus ${a.cents}`;
    // Un montant forfaitaire par tranche ferait payer plus que la page n'annonce.
    if (t.flat_amount) return `tranche ${i + 1} : montant forfaitaire ${t.flat_amount} inattendu`;
  }
  return null;
}
