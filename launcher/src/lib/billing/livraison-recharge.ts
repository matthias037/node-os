import type Stripe from "stripe";

/**
 * La livraison d'une recharge de crédits : ce qu'un événement Stripe permet
 * d'en décider. Rien n'est écrit ici — le webhook applique.
 *
 * ── Le défaut que ce module ferme (12/10/2026) ──────────────────────────────
 *
 * Les crédits étaient ajoutés dès `checkout.session.completed`, sans regarder
 * si l'argent était acquis. Or cet événement dit que le client a FINI le
 * parcours de paiement, pas qu'il a payé : avec un moyen de paiement différé
 * (prélèvement SEPA, virement), il arrive avec `payment_status = "unpaid"`, et
 * l'issue vient des jours plus tard par un autre événement. Un prélèvement
 * rejeté laissait donc des crédits livrés, dépensables, jamais payés.
 *
 * La règle est celle de la documentation de Stripe (« Traiter les commandes »,
 * relue le 12/10/2026) : son exemple livre quand `payment_status` n'est pas
 * `unpaid`. Elle est écrite ici à l'endroit — la liste de ce qui livre.
 */

/** Ce que le webhook doit faire d'un événement de recharge. */
export type SuiteDeRecharge =
  /** L'argent est acquis : livrer les crédits. */
  | "livrer"
  /** Paiement différé en cours : ne rien livrer, l'issue viendra. */
  | "attendre"
  /** Paiement différé échoué : rien n'a été livré, rien à faire. */
  | "abandonner"
  /** Ne devrait pas arriver : ne rien livrer, et laisser l'événement à regarder. */
  | "anomalie";

/**
 * Le règlement est-il acquis ?
 *
 * `paid`, ou `no_payment_required` : les deux valeurs que le guide de Stripe
 * fait livrer. Toute autre valeur, y compris une valeur que Stripe ajouterait
 * un jour, ne livre rien : la liste est celle de ce qui est SÛR, pas de ce qui
 * est exclu.
 *
 * ⚠️  Ce code ne suppose PAS que `no_payment_required` veut dire « remise de
 *     100 % ». La référence de l'API le décrit pour une session qui ne demande
 *     aucun paiement à cet instant (mode `setup`, ancrage de facturation), et
 *     la page des commandes à coût zéro ne dit pas quel état porte un total
 *     nul. Qu'une recharge offerte arrive `paid` ou `no_payment_required`, elle
 *     est livrée ; et ce qui en fait une VENTE se lit sur le montant
 *     (`montantsPayes`), jamais sur ce nom.
 */
function reglementAcquis(session: Pick<Stripe.Checkout.Session, "payment_status">): boolean {
  return session.payment_status === "paid" || session.payment_status === "no_payment_required";
}

/**
 * La suite à donner à un événement de recharge, selon son type et l'état du
 * paiement qu'il porte.
 *
 * ⚠️  `async_payment_succeeded` ne livre pas sur son seul nom : il doit porter
 *     un paiement acquis, comme les autres. Et un type inconnu ne livre jamais.
 */
export function suiteDeLaRecharge(
  typeEvenement: string,
  session: Pick<Stripe.Checkout.Session, "payment_status">,
): SuiteDeRecharge {
  switch (typeEvenement) {
    case "checkout.session.async_payment_failed":
      return "abandonner";
    case "checkout.session.async_payment_succeeded":
      return reglementAcquis(session) ? "livrer" : "anomalie";
    case "checkout.session.completed":
      if (reglementAcquis(session)) return "livrer";
      return session.payment_status === "unpaid" ? "attendre" : "anomalie";
    default:
      return "anomalie";
  }
}

/**
 * La référence d'une livraison : celle de la SESSION de paiement.
 *
 * ── Pourquoi la session, et plus l'événement ────────────────────────────────
 *
 * Les crédits et la vente s'écrivent une fois par référence. Prise sur
 * l'événement, elle laissait livrer deux fois dès que deux événements parlent
 * du même paiement — et Stripe prévient que cela arrive (« deux objets Event
 * distincts sont générés et envoyés »), sans compter qu'un paiement différé en
 * produit deux par nature. Une session de paiement, elle, est un achat.
 */
export function referenceDeSession(sessionId: string): string {
  return `stripe_session:${sessionId}`;
}

/**
 * La référence d'avant ce correctif, prise sur l'événement. Gardée pour
 * reconnaître un achat déjà livré sous elle, s'il venait à être rejoué.
 */
export function referenceDEvenement(eventId: string): string {
  return `stripe_event:${eventId}`;
}
