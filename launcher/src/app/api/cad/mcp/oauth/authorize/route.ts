import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { retourAdmis } from "@/lib/node-cad/oauth-mcp";

export const dynamic = "force-dynamic";

/** L'accord : donné d'office (l'autorisation est le jeton de l'adresse MCP), retour immédiat au client. */
export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const retour = q.get("redirect_uri") ?? "";
  if (!retourAdmis(retour)) return NextResponse.json({ error: "invalid_request", error_description: "Adresse de retour non admise." }, { status: 400 });
  const cible = new URL(retour);
  cible.searchParams.set("code", randomBytes(24).toString("base64url"));
  const etat = q.get("state");
  if (etat) cible.searchParams.set("state", etat);
  return NextResponse.redirect(cible, 302);
}
