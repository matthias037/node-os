import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { creerSalon } from "@/lib/discussions/depot";
import { acteurDe, lireCorps, repondreErreur } from "@/lib/discussions/http";
import { avecProjetVerifie } from "@/lib/discussions/projets";

/** POST /api/discussions/salons — ouvrir une discussion : un titre, un projet, des personnes. */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;

  try {
    const corps = await avecProjetVerifie(guard.session.tenantId, await lireCorps(request));
    const salon = await creerSalon(acteurDe(guard.session), corps);
    return NextResponse.json({ salon }, { status: 201 });
  } catch (err) {
    return repondreErreur(err, "création de salon");
  }
}
