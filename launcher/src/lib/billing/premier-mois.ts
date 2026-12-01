/**
 * Le premier mois d'Essentiel à 1 € (16/10/2026).
 *
 * Une remise Stripe d'un montant fixe, valable une fois, posée à la PREMIÈRE
 * souscription d'une entreprise. Module PUR : la caisse lit la remise chez
 * Stripe et l'historique du client, ces fonctions décident — testables sans
 * réseau, comme `tranches-stripe.ts`.
 */
import { REMISE_PREMIER_MOIS, type PlanId } from "@/config/plans";

/** Ce que la caisse lit d'une remise Stripe (`coupons.retrieve`). */
export interface RemiseStripeLue {
  valid: boolean;
  amount_off: number | null;
  percent_off?: number | null;
  currency: string | null;
  duration: string;
}

/**
 * `null` si la remise chez Stripe est bien celle que la page annonce ; sinon
 * une courte raison, pour le journal (jamais pour le client).
 *
 * ⚠️  Une remise différente ferait payer autre chose qu'« 1 € le premier mois » :
 *     plus (un client trompé), ou moins, ou chaque mois (`repeating`,
 *     `forever`). La caisse REFUSE alors, comme pour un prix qui diverge.
 */
export function ecartDeRemise(remise: RemiseStripeLue, attendueCents = REMISE_PREMIER_MOIS.remiseCents): string | null {
  if (!remise.valid) return "remise expirée ou désactivée";
  if (remise.percent_off) return `remise en pourcentage (${remise.percent_off} %), attendue en montant`;
  if (remise.currency !== "eur") return `devise ${remise.currency ?? "aucune"}`;
  if (remise.amount_off !== attendueCents) return `${remise.amount_off} centimes, attendus ${attendueCents}`;
  if (remise.duration !== "once") return `durée ${remise.duration} (attendue : once)`;
  return null;
}

/**
 * La remise s'applique-t-elle à cette souscription ?
 *
 * Essentiel seulement, et seulement pour une entreprise qui n'a JAMAIS été
 * abonnée : résilier puis revenir ne redonne pas un mois à 1 €. Un client
 * Stripe sans abonnement (une caisse ouverte puis abandonnée, une recharge)
 * n'a pas encore profité de l'offre.
 */
export function premierMoisOffert(plan: PlanId, dejaAbonne: boolean): boolean {
  return plan === "essentiel" && !dejaAbonne;
}
