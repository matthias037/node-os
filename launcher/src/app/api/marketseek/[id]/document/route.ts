import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { lireEtude } from "@/lib/marketseek/depot";
import { demandeDeLEtude, etudeEnTexte } from "@/lib/marketseek/document";
import { RefusDeDocument } from "@/lib/documents-entreprise/service";
import { rangementPossible, rangerEnDocument } from "@/lib/documents-entreprise/ranger-analyse";

/**
 * Garder une étude terminée dans les Documents d'entreprise › Études de
 * marché (26/10/2026) : GET dit si c'est possible pour cette personne, POST
 * crée le document Word. Rien d'autre ne change sur l'étude.
 */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOSSIER = "Études de marché";

export async function GET() {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  return NextResponse.json({ possible: rangementPossible(guard.session) });
}

export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const etude = await lireEtude(session.tenantId, id);
  if (!etude) return NextResponse.json({ error: "Étude introuvable." }, { status: 404 });
  if (etude.statut !== "terminee") return NextResponse.json({ error: "L'étude n'est pas terminée." }, { status: 409 });

  try {
    const r = await rangerEnDocument(session, {
      consigne: demandeDeLEtude(etude),
      texte: etudeEnTexte(etude),
      dossier: DOSSIER,
      date: new Date(etude.termineeLe ?? etude.majLe),
      genre: "Étude",
      auteur: "NØDE MarketSeek",
    });
    return NextResponse.json(r, { status: 201 });
  } catch (err) {
    if (err instanceof RefusDeDocument) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[marketseek] étude non rangée", err);
    return NextResponse.json({ error: "Le document n'a pas pu être créé." }, { status: 500 });
  }
}
