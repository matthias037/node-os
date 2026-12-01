import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { definirExceptions, lireExceptions } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * GET /api/discussions/salons/:id/exceptions — les exceptions du salon.
 * PUT /api/discussions/salons/:id/exceptions — les remplacer TOUTES.
 *
 * Remplacer plutôt qu'ajuster une à une : l'écran montre la liste entière, et
 * c'est la liste entière qu'on valide. Deux enregistrements partiels croisés
 * produiraient un salon réglé comme personne ne l'a vu.
 */

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  try {
    return NextResponse.json({ exceptions: await lireExceptions(acteurDe(guard.session), id) });
  } catch (err) {
    return repondreErreur(err, "lecture des exceptions");
  }
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const corps = await lireCorps(request);

  try {
    const exceptions = await definirExceptions(acteurDe(guard.session), id, corps.exceptions);
    return NextResponse.json({ exceptions });
  } catch (err) {
    return repondreErreur(err, "réglage des exceptions");
  }
}
