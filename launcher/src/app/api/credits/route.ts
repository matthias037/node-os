import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { creditsSnapshot } from "@/lib/credits/credits-service";
import type { CreditsPayload } from "@/lib/credits";

/**
 * GET /api/credits — solde réel du pool partagé du tenant.
 *
 * Renvoyait auparavant `{ balance: 1250, included: 2000, planName: "Business" }`
 * en dur, à tout appelant, sans authentification.
 *
 * NOTE : ce chemin reste sur le launcher. Le reverse proxy ne transmet que
 * /api/method/* et /api/resource/* à Frappe (cf. Caddyfile) — n'élargissez pas
 * ces matchers à /api/* ou ce gestionnaire devient inatteignable.
 */
export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  const { tenantId, plan } = guard.session;
  const snapshot = await creditsSnapshot(tenantId, plan);

  const payload: CreditsPayload = {
    balance: snapshot.balance,
    included: snapshot.included,
    currency: "EUR",
    planName: snapshot.planName,
    // Pas de période de facturation tant qu'aucun abonnement Stripe n'est actif
    // (cas du Freemium) : renvoyer une date inventée serait pire que rien.
    renewsOn: snapshot.renewsOn ?? "",
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
