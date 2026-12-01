import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { archiverSalon, modifierSalon } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";
import { avecProjetVerifie } from "@/lib/discussions/projets";

/**
 * PATCH  /api/discussions/salons/:id — renommer, changer le projet ou les personnes.
 * DELETE /api/discussions/salons/:id — ARCHIVER. Jamais de suppression : les
 *                                      messages sont l'historique de l'équipe.
 */

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    const corps = await avecProjetVerifie(guard.session.tenantId, await lireCorps(request));
    const salon = await modifierSalon(acteurDe(guard.session), id, corps);
    return NextResponse.json({ salon });
  } catch (err) {
    return repondreErreur(err, "modification de salon");
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    await archiverSalon(acteurDe(guard.session), id);
    return NextResponse.json({ archive: true });
  } catch (err) {
    return repondreErreur(err, "archivage de salon");
  }
}
