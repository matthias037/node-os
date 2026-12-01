import { NextResponse, type NextRequest } from "next/server";
import { ENTETES, origine } from "@/lib/node-cad/oauth-mcp";

export const dynamic = "force-dynamic";

/** La ressource protégée : une adresse MCP de NØDE CAD, et rien d'autre du site. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ chemin?: string[] }> }) {
  const chemin = ((await params).chemin ?? []).join("/");
  if (chemin && !/^api\/cad\/mcp\/[A-Za-z0-9_-]{43}$/.test(chemin)) return new NextResponse(null, { status: 404 });
  const o = origine();
  return NextResponse.json(
    { resource: chemin ? `${o}/${chemin}` : o, authorization_servers: [o], bearer_methods_supported: ["header"], scopes_supported: ["mcp"] },
    { headers: ENTETES },
  );
}
