import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { deciderCandidature, lectureExploitant } from "@/lib/parrainage/service";

/**
 * /api/admin/affiliation — la page Affiliation de l'exploitation (19/10/2026).
 *
 *   GET  : les candidatures d'affiliés, les nouvelles d'abord ;
 *   POST : { action: "accepter" | "ecarter", id }.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const garde = await requireSuperAdmin();
  if (!garde.ok) return garde.response;
  try {
    return NextResponse.json(await lectureExploitant());
  } catch (err) {
    console.error("[admin:affiliation] lecture impossible", err);
    return NextResponse.json({ error: "Les candidatures n'ont pas pu être lues." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const garde = await requireSuperAdmin();
  if (!garde.ok) return garde.response;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }
  const id = String(corps.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  try {
    const action = String(corps.action ?? "");
    const resultat =
      action === "accepter"
        ? await deciderCandidature(id, "acceptee")
        : action === "ecarter"
          ? await deciderCandidature(id, "refusee")
          : { ok: false as const, status: 400, error: "Action inconnue." };
    if (!resultat.ok) return NextResponse.json({ error: resultat.error }, { status: resultat.status });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin:affiliation] action impossible", err);
    return NextResponse.json({ error: "L'action n'a pas abouti." }, { status: 502 });
  }
}
