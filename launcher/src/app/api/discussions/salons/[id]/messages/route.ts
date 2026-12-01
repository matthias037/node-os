import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { listerMessages, publierMessage } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * GET  /api/discussions/salons/:id/messages?avant=<id> — une page de messages.
 * POST /api/discussions/salons/:id/messages            — publier.
 *
 * Écrire passe par ici, jamais par la passerelle : c'est le partage de Discord,
 * où l'on écrit par l'API et où l'on reçoit par la passerelle.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const avant = request.nextUrl.searchParams.get("avant");

  try {
    return NextResponse.json(await listerMessages(acteurDe(guard.session), id, avant));
  } catch (err) {
    return repondreErreur(err, "lecture des messages");
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const corps = await lireCorps(request);

  try {
    const message = await publierMessage(acteurDe(guard.session), id, corps.contenu);
    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    return repondreErreur(err, "publication d'un message");
  }
}
