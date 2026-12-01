import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { releveConsommation } from "@/lib/tenancy/consommation";

/**
 * Relevé de consommation de crédits, par salarié.
 *
 * Réservé au Dirigeant : c'est lui qui paie les crédits, et savoir qui consomme
 * quoi dans son équipe le regarde. Un salarié, lui, voit son propre compteur
 * dans la barre latérale de chaque module — il n'a pas à voir celui des autres.
 *
 * La période est bornée à un an : le paramètre vient du navigateur, et un
 * `jours=100000` ferait balayer tout le journal à chaque appel.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;

  const brut = Number(request.nextUrl.searchParams.get("jours"));
  const jours = Number.isFinite(brut) ? Math.min(Math.max(Math.trunc(brut), 1), 365) : 30;

  return NextResponse.json(await releveConsommation(guard.session.tenantId, jours));
}
