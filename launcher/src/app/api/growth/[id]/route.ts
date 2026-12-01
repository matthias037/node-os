import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { inscritsDeSequence, lireSequence, modifierSequence, supprimerSequence } from "@/lib/growth/depot";
import {
  normaliserAudience,
  normaliserBoite,
  normaliserEtapes,
  normaliserNom,
  normaliserRegles,
  SequenceInvalideError,
} from "@/lib/growth/validation";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const sequence = await lireSequence(guard.session.tenantId, id);
  if (!sequence) return NextResponse.json({ error: "Séquence introuvable." }, { status: 404 });
  const inscrits = await inscritsDeSequence(guard.session.tenantId, id, 300);
  return NextResponse.json({ sequence, inscrits }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const existante = await lireSequence(session.tenantId, id);
  if (!existante) return NextResponse.json({ error: "Séquence introuvable." }, { status: 404 });
  if (!session.isManager && existante.createur !== session.userId) {
    return NextResponse.json({ error: "Seul l'auteur de la séquence ou le dirigeant peut la modifier." }, { status: 403 });
  }
  if (existante.statut === "active") {
    return NextResponse.json({ error: "Mettez la séquence en pause avant de la modifier." }, { status: 409 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  try {
    const audience = normaliserAudience(corps.audience);
    const fait = await modifierSequence(session.tenantId, id, {
      nom: normaliserNom(corps.nom),
      objectif: String(corps.objectif ?? "").trim(),
      audience,
      etapes: normaliserEtapes(corps.etapes, audience),
      regles: normaliserRegles(corps.regles),
      boite: normaliserBoite(corps.boite),
    });
    if (!fait) return NextResponse.json({ error: "La séquence n'est pas modifiable dans son état actuel." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof SequenceInvalideError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[growth] modification impossible", err);
    return NextResponse.json({ error: "La séquence n'a pas pu être modifiée." }, { status: 500 });
  }
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const fait = await supprimerSequence(session.tenantId, id, {
    userId: session.userId,
    isManager: session.isManager,
  });
  if (!fait) return NextResponse.json({ error: "Séquence introuvable, ou vous n'en êtes pas l'auteur." }, { status: 404 });
  return NextResponse.json({ success: true });
}
