import { NextResponse, type NextRequest } from "next/server";

import { chercherDocuments } from "@/lib/planning/equipe";
import { gardeDirigeant } from "@/lib/planning/service";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * GET ?q=dupont — les affaires du CRM, projets et ordres de fabrication qu'un
 * créneau peut servir. Deux lettres au moins : en deçà, tout répondrait.
 */
export async function GET(request: NextRequest) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ documents: [] });

  try {
    const documents = await chercherDocuments(await resolveTenantTarget(garde.session.tenantId), q);
    return NextResponse.json({ documents }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[planning] recherche de documents impossible", err);
    return NextResponse.json({ error: "frappe_injoignable", documents: [] }, { status: 502 });
  }
}
