import { NextResponse, type NextRequest } from "next/server";
import { TAILLE_MAX, fermer, ongletPresent, transmettre, trouver } from "@/lib/node-cad/relais-mcp";

export const dynamic = "force-dynamic";

type Contexte = { params: Promise<{ jeton: string }> };

const LIAISON_FERMEE =
  "La liaison avec NØDE CAD est fermée : l'onglet n'est pas ouvert, ou la liaison a été coupée. Demandez à la personne d'ouvrir " +
  "https://node-os.fr/cad/app dans le même navigateur : la liaison reprend toute seule, à la même adresse. Si elle l'a coupée " +
  "elle-même, elle doit rouvrir Aide > Connecter des assistants IA et redonner la nouvelle adresse.";
const ONGLET_ABSENT =
  "L'onglet de NØDE CAD ne répond pas (fermé, en cours de rechargement ou en veille). Demandez à la personne de le rouvrir : la " +
  "même adresse resservira, puis réessayez.";

function erreur(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

/**
 * POST /api/cad/mcp/<jeton> — l'adresse MCP (transport « Streamable HTTP », réponses en JSON) :
 * chaque message de l'IA part à l'onglet, sa réponse revient telle quelle.
 */
export async function POST(request: NextRequest, { params }: Contexte) {
  const s = trouver((await params).jeton);
  const texte = await request.text();
  if (texte.length > TAILLE_MAX) return erreur(null, -32600, "message trop grand", 413);
  let message: unknown;
  try {
    message = JSON.parse(texte);
  } catch {
    return erreur(null, -32700, "JSON invalide", 400);
  }
  // Un lot JSON-RPC n'est plus du protocole MCP actuel : refusé clairement.
  if (Array.isArray(message) || typeof message !== "object" || message === null) return erreur(null, -32600, "un seul message JSON-RPC par requête", 400);
  const m = message as { id?: unknown; method?: unknown };
  const notification = m.id === undefined;
  // Liaison inconnue : une vraie réponse JSON-RPC (et non un « Not Found » nu), pour que l'IA lise
  // quoi faire. L'adresse reste bonne : l'onglet rouvert reprend la même liaison.
  if (!s) {
    if (notification) return new NextResponse(null, { status: 202 });
    return erreur(m.id, -32001, LIAISON_FERMEE);
  }
  if (!ongletPresent(s)) {
    if (notification) return new NextResponse(null, { status: 202 });
    return erreur(m.id, -32002, ONGLET_ABSENT);
  }
  const reponse = transmettre(s, message);
  if (!reponse) return erreur(m.id, -32003, "NØDE CAD a trop de demandes en attente : réessayez dans un instant.", 429);
  if (notification) return new NextResponse(null, { status: 202 });
  const obtenue = await reponse;
  if (obtenue === undefined) return erreur(m.id, -32004, "NØDE CAD n'a pas répondu à temps (5 minutes).");
  if (obtenue === null) return erreur(m.id, -32001, "La liaison a été coupée dans NØDE CAD.");
  return NextResponse.json(obtenue, { headers: { "Cache-Control": "no-store" } });
}

/** GET — pas de flux d'événements : le serveur n'envoie rien de lui-même. */
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST, DELETE" } });
}

/** DELETE — le client MCP ou l'onglet ferme la liaison. */
export async function DELETE(_request: NextRequest, { params }: Contexte) {
  fermer((await params).jeton);
  return new NextResponse(null, { status: 204 });
}
