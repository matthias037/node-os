import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { normaliserDisposition } from "@/lib/tableau/disposition";
import { enregistrerDisposition, lireDisposition, oublierDisposition } from "@/lib/tableau/depot";

/**
 * La disposition du tableau de bord de la personne connectée — la sienne, et
 * jamais celle d'un collègue : l'identifiant vient de la session.
 */

export const dynamic = "force-dynamic";

/** ~200 Ko de JSON au plus : un tableau importé de 500 lignes y tient. */
const TAILLE_MAX = 400_000;

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const d = await lireDisposition(guard.session.tenantId, guard.session.userId);
  return NextResponse.json({ disposition: d }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const brut = await request.text();
  if (brut.length > TAILLE_MAX) {
    return NextResponse.json({ error: "Ce tableau de bord est trop lourd : retirez un tableau importé." }, { status: 413 });
  }
  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }
  const d = normaliserDisposition((corps as { disposition?: unknown })?.disposition);
  await enregistrerDisposition(guard.session.tenantId, guard.session.userId, d);
  return NextResponse.json({ disposition: d });
}

export async function DELETE() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  await oublierDisposition(guard.session.tenantId, guard.session.userId);
  return NextResponse.json({ disposition: null });
}
