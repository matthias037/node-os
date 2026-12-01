import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { modifierMessage, supprimerMessage } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * PATCH  /api/discussions/messages/:id — modifier son propre message.
 * DELETE /api/discussions/messages/:id — supprimer le sien, ou celui d'un autre
 *                                        avec le droit « gérer les messages ».
 */

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const corps = await lireCorps(request);

  try {
    return NextResponse.json({ message: await modifierMessage(acteurDe(guard.session), id, corps.contenu) });
  } catch (err) {
    return repondreErreur(err, "modification d'un message");
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    await supprimerMessage(acteurDe(guard.session), id);
    return NextResponse.json({ supprime: true });
  } catch (err) {
    return repondreErreur(err, "suppression d'un message");
  }
}
