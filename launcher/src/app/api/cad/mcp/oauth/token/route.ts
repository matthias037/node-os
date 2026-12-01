import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { ENTETES } from "@/lib/node-cad/oauth-mcp";

export const dynamic = "force-dynamic";

/** Le jeton d'accès : de forme seulement, l'adresse MCP porte déjà le secret. */
export function POST() {
  return NextResponse.json(
    {
      access_token: `node-cad-${randomBytes(24).toString("base64url")}`,
      token_type: "Bearer",
      expires_in: 31_536_000,
      refresh_token: `node-cad-${randomBytes(24).toString("base64url")}`,
      scope: "mcp",
    },
    { headers: ENTETES },
  );
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { ...ENTETES, "Access-Control-Allow-Methods": "POST, OPTIONS" } });
}
