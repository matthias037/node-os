import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { modifierRole, supprimerRole } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * PATCH  /api/discussions/roles/:id — nom, couleur, droits.
 * DELETE /api/discussions/roles/:id — supprimer (jamais « tout le monde »).
 */

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    const role = await modifierRole(acteurDe(guard.session), id, await lireCorps(request));
    return NextResponse.json({ role });
  } catch (err) {
    return repondreErreur(err, "modification de rôle");
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    await supprimerRole(acteurDe(guard.session), id);
    return NextResponse.json({ supprime: true });
  } catch (err) {
    return repondreErreur(err, "suppression de rôle");
  }
}
