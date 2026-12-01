import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { planOf } from "@/config/plans";
import { activeSeats } from "@/lib/tenancy/provisioning";

/**
 * GET /api/tenant/billing — tableau de facturation, réservé au Dirigeant.
 *
 * ── Pourquoi cette route existe ──────────────────────────────────────────────
 *
 * L'audit a testé `/api/tenant/billing` avec un jeton employé : la route
 * n'existait pas, et le masquage de la facturation pour un employé était
 * purement visuel (rendu conditionnel côté client). Il n'y avait donc rien à
 * contourner… et rien à protéger non plus.
 *
 * `requireManager()` fait la vérification côté serveur, à partir du rôle lu en
 * base — pas d'un `isManager` envoyé par le client.
 */
export async function GET() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;

  const { session } = guard;
  const definition = planOf(session.plan);
  const seats = await activeSeats(session.tenantId);

  // Les 20 derniers mouvements de crédits, pour justifier la consommation.
  const history = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      delta: number;
      balance_after: number;
      reason: string;
      feature: string | null;
      model: string | null;
      created_at: Date;
    }>(
      `SELECT delta, balance_after, reason, feature, model, created_at
         FROM credit_transactions
        ORDER BY created_at DESC
        LIMIT 20`,
    );
    return rows.map((r) => ({
      delta: r.delta,
      balanceAfter: r.balance_after,
      reason: r.reason,
      feature: r.feature,
      model: r.model,
      at: r.created_at.toISOString(),
    }));
  });

  return NextResponse.json(
    {
      tenant: {
        name: session.tenantName,
        plan: session.plan,
        planLabel: definition.labelFr,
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
        // Freemium n'a pas d'abonnement Stripe : l'absence est une information,
        // pas une erreur.
        active: session.currentPeriodEnd !== null,
      },
      history,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
