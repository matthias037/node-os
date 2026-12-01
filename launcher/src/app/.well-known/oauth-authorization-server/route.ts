import { NextResponse } from "next/server";
import { ENTETES, metadonneesServeur } from "@/lib/node-cad/oauth-mcp";

export const dynamic = "force-dynamic";

/** Les adresses OAuth du relais MCP de NØDE CAD (`lib/node-cad/oauth-mcp.ts`). */
export function GET() {
  return NextResponse.json(metadonneesServeur(), { headers: ENTETES });
}
