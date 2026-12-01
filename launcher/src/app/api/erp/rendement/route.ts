import { NextResponse, type NextRequest } from "next/server";

import { planAllows } from "@/config/plans";
import { requireSession } from "@/lib/auth/session";
import { aleasEtRebuts } from "@/lib/pointage/aleas";

export const dynamic = "force-dynamic";

/**
 * GET /api/erp/rendement?jours=7 — les arrêts déclarés à la borne et les
 * pièces rebutées par fiche, sur les `jours` derniers jours (26/10/2026).
 *
 * Le temps pointé et les pièces bonnes, eux, se lisent chez ERPNext par
 * l'écran, avec la session de la personne : seul ce qui ne vit QUE chez nous
 * passe par ici, sous la RLS de son entreprise.
 */
export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }
  const jours = Math.min(90, Math.max(1, Math.round(Number(request.nextUrl.searchParams.get("jours")) || 7)));
  try {
    const depuis = new Date(Date.now() - jours * 86_400_000);
    return NextResponse.json({ depuis: depuis.toISOString(), ...(await aleasEtRebuts(session.tenantId, depuis)) });
  } catch (err) {
    console.error("[rendement] arrêts illisibles", err);
    return NextResponse.json({ error: "Les arrêts des machines n'ont pas pu être lus." }, { status: 500 });
  }
}
