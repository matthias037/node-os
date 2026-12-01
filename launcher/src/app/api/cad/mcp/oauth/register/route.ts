import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ENTETES, retourAdmis } from "@/lib/node-cad/oauth-mcp";

export const dynamic = "force-dynamic";

/** Enregistrement du client (RFC 7591) : accepté d'office, rien n'est gardé. */
export async function POST(request: NextRequest) {
  let corps: { redirect_uris?: unknown; client_name?: unknown };
  try {
    corps = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400, headers: ENTETES });
  }
  const retours = Array.isArray(corps.redirect_uris) ? corps.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (retours.length === 0 || !retours.every(retourAdmis)) {
    return NextResponse.json({ error: "invalid_redirect_uri", error_description: "Adresse de retour non admise." }, { status: 400, headers: ENTETES });
  }
  return NextResponse.json(
    {
      client_id: `node-cad-${randomBytes(12).toString("base64url")}`,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: retours,
      client_name: typeof corps.client_name === "string" ? corps.client_name.slice(0, 80) : "Client MCP",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: ENTETES },
  );
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { ...ENTETES, "Access-Control-Allow-Methods": "POST, OPTIONS" } });
}
