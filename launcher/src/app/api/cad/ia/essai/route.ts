import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * NØDE IA, l'assistant payant de NØDE CAD, est retiré (décision de Matthias, 25/11/2026) : plus
 * d'abonnement ni d'essai. Une version de NØDE CAD qui l'appelle encore reçoit ce message, au format
 * des erreurs d'OpenAI qu'elle sait afficher. On branche désormais sa propre IA par MCP
 * (Aide > Connecter des assistants IA, `/api/cad/mcp`).
 */
const MESSAGE =
  "NØDE IA n'est plus proposé. Branchez votre propre IA : dans NØDE CAD, Aide > Connecter des assistants IA, puis collez l'adresse dans Claude ou une autre IA compatible MCP.";

function retire() {
  return NextResponse.json({ error: { message: MESSAGE, code: "nodeia_retire", type: "nodeia_retire" } }, { status: 410 });
}

export const GET = retire;
export const POST = retire;
