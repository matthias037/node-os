import { NextResponse, type NextRequest } from "next/server";
import { ouvrir } from "@/lib/node-cad/relais-mcp";

export const dynamic = "force-dynamic";

/**
 * POST /api/cad/mcp/session — l'onglet de NØDE CAD ouvre sa liaison : un jeton secret et
 * l'adresse MCP à coller dans l'IA (`lib/node-cad/relais-mcp.ts`).
 */
export async function POST(request: NextRequest) {
  // Le navigateur redemande la liaison qu'il avait avant de recharger la page.
  let reprendre: string | undefined;
  try {
    const corps = (await request.json()) as { reprendre?: unknown };
    if (typeof corps?.reprendre === "string") reprendre = corps.reprendre;
  } catch {
    // Pas de corps : une liaison neuve.
  }
  const s = ouvrir(reprendre);
  if (!s) return NextResponse.json({ error: "Trop de liaisons ouvertes, réessayez dans une minute." }, { status: 503 });
  return NextResponse.json(
    { jeton: s.jeton, adresse: `${origine(request)}/api/cad/mcp/${s.jeton}` },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** L'adresse publique du site, telle que l'onglet l'a appelé (Caddy garde l'hôte). */
function origine(request: NextRequest): string {
  const hote = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!hote) return "https://node-os.fr";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(hote);
  const proto = request.headers.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${proto}://${hote}`;
}
