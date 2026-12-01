import { NextResponse, type NextRequest } from "next/server";
import { TAILLE_MAX, attendreMessages, recevoir, trouver } from "@/lib/node-cad/relais-mcp";

export const dynamic = "force-dynamic";

type Contexte = { params: Promise<{ jeton: string }> };

/** GET — l'onglet attend les messages de l'IA (25 s au plus). */
export async function GET(_request: NextRequest, { params }: Contexte) {
  const s = trouver((await params).jeton);
  if (!s) return NextResponse.json({ error: "liaison inconnue" }, { status: 404 });
  const messages = await attendreMessages(s);
  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

/** POST — l'onglet renvoie ses réponses. */
export async function POST(request: NextRequest, { params }: Contexte) {
  const s = trouver((await params).jeton);
  if (!s) return NextResponse.json({ error: "liaison inconnue" }, { status: 404 });
  const texte = await request.text();
  if (texte.length > TAILLE_MAX) return NextResponse.json({ error: "réponse trop grande" }, { status: 413 });
  let corps: { reponses?: unknown };
  try {
    corps = JSON.parse(texte);
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  if (!Array.isArray(corps.reponses)) return NextResponse.json({ error: "reponses manquantes" }, { status: 400 });
  recevoir(s, corps.reponses);
  return new NextResponse(null, { status: 204 });
}
