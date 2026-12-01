import { NextResponse, type NextRequest } from "next/server";

import { planAllows } from "@/config/plans";
import { requireSession } from "@/lib/auth/session";
import { passagesDeLaFiche } from "@/lib/pointage/declarations";

export const dynamic = "force-dynamic";

/**
 * GET /api/pointage/fiche?nom=PO-JOB00042 — ce que la borne a reçu pour une
 * fiche de travail : pièces bonnes et REBUTS, par opérateur (17/10/2026).
 *
 * Lu sous la RLS de l'entreprise de la session : un nom de fiche d'une autre
 * entreprise ne rend rien. Le nom est borné en forme et en longueur : il ne
 * sert qu'à une égalité, jamais à composer de requête.
 */
export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }
  const nom = request.nextUrl.searchParams.get("nom") ?? "";
  if (!/^[\w .\-/]{1,140}$/u.test(nom)) {
    return NextResponse.json({ error: "Fiche de travail inconnue." }, { status: 400 });
  }
  try {
    return NextResponse.json(await passagesDeLaFiche(session.tenantId, nom));
  } catch (err) {
    console.error("[pointage] passages d'une fiche illisibles", err);
    return NextResponse.json({ error: "Les passages à la borne n'ont pas pu être lus." }, { status: 500 });
  }
}
