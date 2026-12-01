import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { isStripeConfigured } from "@/lib/billing/stripe";
import { isBillingInterval, planOf } from "@/config/plans";
import { activeSeats } from "@/lib/tenancy/provisioning";
import { withTenant } from "@/lib/db/tenant";
import { BillingView } from "@/components/settings/billing-view";
import { regrouperLesTravaux } from "@/lib/credits/historique";

/** Les lignes montrées, et ce qui est lu pour les composer. */
const LIGNES_MONTREES = 20;
// Un travail de l'agent compte jusqu'à une trentaine de mouvements (dix étapes,
// leurs suppléments, leurs remboursements) : de quoi remplir vingt lignes.
const MOUVEMENTS_LUS = 400;

export const metadata: Metadata = {
  title: "Facturation & Crédits",
  description: "Gérez votre abonnement NØDE OS et vos crédits IA d'entreprise.",
};

export default async function BillingPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const definition = planOf(session.plan);
  const seats = await activeSeats(session.tenantId);
  const stripeConfigured = isStripeConfigured();

  // La périodicité est LUE en base, jamais déduite du forfait : deux tenants au
  // Starter peuvent payer l'un 29 € par mois, l'autre 290 € par an. L'écran
  // doit dire lequel, sous peine d'annoncer un montant qui n'est pas prélevé.
  const periodicite = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ billing_interval: string }>(
      "SELECT billing_interval FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return isBillingInterval(rows[0]?.billing_interval) ? rows[0].billing_interval : "month";
  });

  // Un travail de l'agent sur UNE ligne, avec son vrai total : l'écran montrait
  // une ligne « −1 » par étape (`historique.ts`).
  const history = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      delta: number;
      balance_after: number;
      reason: string;
      feature: string | null;
      model: string | null;
      ref: string | null;
      created_at: Date;
    }>(
      `SELECT delta, balance_after, reason, feature, model, ref, created_at
         FROM credit_transactions
        ORDER BY created_at DESC
        LIMIT $1`,
      [MOUVEMENTS_LUS],
    );
    const mouvements = rows.map((r) => ({
      delta: r.delta,
      balanceAfter: r.balance_after,
      reason: r.reason,
      feature: r.feature,
      model: r.model,
      ref: r.ref,
      at: r.created_at.toISOString(),
    }));
    return regrouperLesTravaux(mouvements, rows.length === MOUVEMENTS_LUS).slice(0, LIGNES_MONTREES);
  });

  const initialData = {
    tenant: {
      name: session.tenantName,
      plan: session.plan,
      planLabel: definition.labelFr,
      billingInterval: periodicite,
    },
    seats: {
      active: seats,
      max: session.maxSeats,
    },
    credits: {
      balance: session.creditsBalance,
      included: session.creditsIncluded,
    },
    subscription: {
      currentPeriodEnd: session.currentPeriodEnd,
      active: session.currentPeriodEnd !== null,
    },
    history,
  };

  return (
    <BillingView
      initialData={initialData}
      stripeConfigured={stripeConfigured}
      isManager={session.isManager}
    />
  );
}
