import "server-only";

import type Stripe from "stripe";
import { IA_NODE_CAD } from "@/config/node-cad";
import { withoutTenant } from "@/lib/db/tenant";
import { origineDeLaFacture, stripe, taxOptions } from "@/lib/billing/stripe";
import type { CompteNodeCad } from "@/lib/node-cad/compte";

/**
 * L'abonnement NØDE IA de NØDE CAD, chez Stripe.
 *
 * ── À part de NØDE OS, mais par les mêmes portes ─────────────────────────────
 *
 * Un abonnement payé par une ADRESSE (un compte NØDE CAD), pas par une
 * entreprise : rien ici ne touche `tenants`. Le webhook de NØDE OS
 * (`/api/stripe/webhook`) passe d'abord chaque événement à `evenementNodeCad` :
 * s'il parle de NØDE CAD, il est traité ici et s'arrête là ; sinon il suit son
 * chemin habituel. Mêmes règles qu'ailleurs : rien n'est ouvert sur la parole
 * du navigateur, seulement sur un événement signé ; le prix affiché est
 * comparé au prix encaissé avant toute ouverture de paiement.
 */

/** Ce que portent la session de paiement et l'abonnement : la marque de NØDE CAD. */
export const PRODUIT = "node-cad-ia";

export type Ouverture = { url: string } | { erreur: string; status: number };

/** Le prix Stripe de l'offre, s'il a la forme d'un identifiant de prix. */
function prixStripe(): string | null {
  const prix = process.env.STRIPE_PRICE_NODE_CAD_IA ?? "";
  return /^price_[A-Za-z0-9]+$/.test(prix) ? prix : null;
}

/**
 * L'écart entre le prix Stripe et ce que la page affiche (29 € HT par mois),
 * ou `null`. Pur, pour les essais.
 */
export function ecartDuPrix(prix: Pick<Stripe.Price, "unit_amount" | "currency" | "recurring" | "active">): string | null {
  if (!prix.active) return "prix archivé";
  if (prix.currency !== IA_NODE_CAD.devise) return `devise ${prix.currency}`;
  if (prix.unit_amount !== IA_NODE_CAD.prixCentimes) return `montant ${prix.unit_amount} au lieu de ${IA_NODE_CAD.prixCentimes}`;
  if (prix.recurring?.interval !== "month" || prix.recurring.interval_count !== 1) return "pas un prix mensuel";
  return null;
}

/**
 * Ouvre le paiement de l'abonnement pour ce compte : l'adresse d'une page
 * Stripe, ou l'erreur à montrer. `origine` : l'adresse publique du site.
 */
export async function ouvrirPaiement(compte: CompteNodeCad, origine: string): Promise<Ouverture> {
  const prix = prixStripe();
  if (!process.env.STRIPE_SECRET_KEY || !prix) {
    console.error("[node-cad abonnement] STRIPE_PRICE_NODE_CAD_IA absent ou mal formé : caisse fermée. Valeur NON journalisée.");
    return { erreur: "L'abonnement NØDE IA ouvre bientôt. Écrivez-nous pour être prévenu.", status: 503 };
  }
  try {
    const ecart = ecartDuPrix(await stripe().prices.retrieve(prix));
    if (ecart) {
      console.error(`[node-cad abonnement] ÉCART DE PRIX : ${ecart}. Paiement refusé.`);
      return { erreur: "Le tarif de NØDE IA est en cours de mise à jour. Réessayez dans quelques minutes.", status: 503 };
    }
  } catch (err) {
    // Jamais le message de Stripe : il recopie l'identifiant soumis.
    const e = err as { type?: string; code?: string };
    console.error(`[node-cad abonnement] prix illisible : ${e.type ?? "erreur"} ${e.code ?? ""}`.trim());
    return { erreur: "Le paiement est momentanément indisponible. Réessayez dans un instant.", status: 503 };
  }

  // Déjà abonné : le portail, pas un second abonnement.
  if (compte.abonnement_id && ["active", "trialing", "past_due", "incomplete"].includes(compte.abonnement_statut ?? "")) {
    return ouvrirPortail(compte, origine);
  }

  const marque = { produit: PRODUIT, compte: compte.id };
  try {
    const session = await stripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: prix, quantity: 1 }],
      client_reference_id: compte.id,
      metadata: marque,
      subscription_data: { metadata: marque },
      ...(compte.stripe_customer_id ? { customer: compte.stripe_customer_id } : { customer_email: compte.email }),
      locale: "fr",
      success_url: `${origine}/cad?ia=merci#ia`,
      cancel_url: `${origine}/cad#ia`,
      ...taxOptions({ clientExistant: Boolean(compte.stripe_customer_id) }),
    });
    if (!session.url) return { erreur: "Ouverture du paiement impossible.", status: 502 };
    return { url: session.url };
  } catch (err) {
    const e = err as { type?: string; code?: string };
    console.error(`[node-cad abonnement] paiement non ouvert : ${e.type ?? "erreur"} ${e.code ?? ""}`.trim());
    return { erreur: "Ouverture du paiement impossible. Réessayez dans un instant.", status: 502 };
  }
}

/** Le portail Stripe du compte : carte, factures, résiliation. */
export async function ouvrirPortail(compte: CompteNodeCad, origine: string): Promise<Ouverture> {
  if (!compte.stripe_customer_id) return { erreur: "Aucun abonnement sur ce compte.", status: 404 };
  try {
    const portail = await stripe().billingPortal.sessions.create({
      customer: compte.stripe_customer_id,
      return_url: `${origine}/cad#ia`,
      locale: "fr",
    });
    return { url: portail.url };
  } catch (err) {
    const e = err as { type?: string; code?: string };
    console.error(`[node-cad abonnement] portail non ouvert : ${e.type ?? "erreur"} ${e.code ?? ""}`.trim());
    return { erreur: "La gestion de l'abonnement est momentanément indisponible.", status: 502 };
  }
}

/** La fin de la période en cours d'un abonnement (champ de la ligne depuis 2025). */
function finDePeriode(abonnement: Stripe.Subscription): Date | null {
  const fin = abonnement.items.data[0]?.current_period_end ?? null;
  return typeof fin === "number" ? new Date(fin * 1000) : null;
}

/** Recopie l'état d'un abonnement sur le compte qui le porte. */
async function recopier(abonnement: Stripe.Subscription, compteId?: string): Promise<boolean> {
  const client = typeof abonnement.customer === "string" ? abonnement.customer : abonnement.customer?.id ?? null;
  const r = await withoutTenant((tx) =>
    tx.query(
      `UPDATE node_cad_comptes
          SET abonnement_id = $1, abonnement_statut = $2, abonnement_fin = $3,
              stripe_customer_id = COALESCE($4, stripe_customer_id)
        WHERE ($5::uuid IS NOT NULL AND id = $5::uuid) OR ($5::uuid IS NULL AND abonnement_id = $1)`,
      [abonnement.id, abonnement.status, finDePeriode(abonnement), client, compteId ?? null],
    ),
  );
  return (r.rowCount ?? 0) > 0;
}

async function abonnementConnu(id: string): Promise<boolean> {
  const r = await withoutTenant((tx) =>
    tx.query("SELECT 1 FROM node_cad_comptes WHERE abonnement_id = $1", [id]),
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Traite l'événement s'il parle de NØDE CAD et rend `true` ; `false` sinon, et
 * le webhook de NØDE OS le traite comme avant. Lève si l'écriture échoue : le
 * webhook laisse alors l'événement à reprendre, comme les siens.
 */
export async function evenementNodeCad(event: Stripe.Event): Promise<boolean> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.metadata?.produit !== PRODUIT) return false;
      const compteId = session.metadata.compte ?? session.client_reference_id;
      if (event.type !== "checkout.session.completed" || typeof session.subscription !== "string" || !compteId) {
        return true;
      }
      const abonnement = await stripe().subscriptions.retrieve(session.subscription);
      if (!(await recopier(abonnement, compteId))) {
        console.error(`[node-cad abonnement] ${event.id} : compte ${compteId} introuvable.`);
      }
      return true;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const abonnement = event.data.object as Stripe.Subscription;
      if (abonnement.metadata?.produit !== PRODUIT && !(await abonnementConnu(abonnement.id))) return false;
      await recopier(abonnement, abonnement.metadata?.compte);
      return true;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const origine = origineDeLaFacture(event.data.object);
      if (origine.nature !== "abonnement" || !(await abonnementConnu(origine.abonnement))) return false;
      // L'état qui fait foi est celui de l'abonnement, relu chez Stripe.
      await recopier(await stripe().subscriptions.retrieve(origine.abonnement));
      return true;
    }
    default:
      return false;
  }
}
