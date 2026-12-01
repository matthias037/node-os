import { NextResponse, type NextRequest } from "next/server";

import { planAllows } from "@/config/plans";
import { requireSession } from "@/lib/auth/session";
import { creneauxEntre } from "@/lib/planning/depot";
import { fichesDe } from "@/lib/planning/equipe";
import { periode } from "@/lib/planning/service";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * GET ?du=…&au=… — MES créneaux du planning d'équipe, pour ma vue Semaine.
 *
 * Ouverte à toute personne connectée : elle ne rend que les créneaux des fiches
 * salarié reliées à SON adresse (`Employee.user_id`), lue dans la session.
 * Sans fiche salarié — un compte de bureau qui ne figure pas au RH — : aucun.
 */
export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  if (!planAllows(session.plan, "gantt")) return NextResponse.json({ creneaux: [] });

  const p = periode(request.nextUrl.searchParams);
  if (!p) return NextResponse.json({ error: "periode_invalide" }, { status: 400 });

  try {
    const fiches = await fichesDe(await resolveTenantTarget(session.tenantId), session.frappeUser);
    const creneaux = await creneauxEntre(session.tenantId, p.du, p.au, fiches);
    // La note est celle du Dirigeant pour lui-même : elle ne part pas vers le salarié.
    return NextResponse.json(
      { creneaux: session.isManager ? creneaux : creneaux.map((c) => ({ ...c, note: "" })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[planning] mes créneaux illisibles", err);
    return NextResponse.json({ creneaux: [] }, { status: 502 });
  }
}
