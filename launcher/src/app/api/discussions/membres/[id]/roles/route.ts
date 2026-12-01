import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { attribuerRoles } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * PUT /api/discussions/membres/:id/roles — remplacer les rôles d'un membre.
 *
 * Jamais un rôle plus puissant que soi, ni pour le donner ni pour le retirer :
 * voir `attribuerRoles`.
 */

export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  const corps = await lireCorps(request);

  try {
    const roles = await attribuerRoles(acteurDe(guard.session), id, corps.roles);
    return NextResponse.json({ roles });
  } catch (err) {
    return repondreErreur(err, "attribution de rôles");
  }
}
