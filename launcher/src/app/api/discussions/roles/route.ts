import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { creerRole } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";

/**
 * POST /api/discussions/roles — créer un rôle (droit « gérer les rôles »).
 *
 * La liste des rôles est rendue par `GET /api/discussions` : une seconde
 * lecture ici serait une seconde source à tenir cohérente avec la première.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;

  try {
    const role = await creerRole(acteurDe(guard.session), await lireCorps(request));
    return NextResponse.json({ role }, { status: 201 });
  } catch (err) {
    return repondreErreur(err, "création de rôle");
  }
}
