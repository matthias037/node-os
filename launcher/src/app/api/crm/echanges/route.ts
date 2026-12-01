import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { echangesDeLaPersonne } from "@/lib/crm/echanges-carte";

/**
 * GET /api/crm/echanges — les correspondants du courrier de la personne, pour
 * relier les pistes de la carte à son entreprise (19/10/2026). Au droit des
 * boîtes : voir `lib/crm/echanges-carte.ts`.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { tenantId, userId, isManager } = garde.session;
  try {
    const echanges = await echangesDeLaPersonne(tenantId, { userId, isManager });
    return NextResponse.json({ echanges });
  } catch (err) {
    // Sans courrier lisible, la carte s'affiche sans liens : jamais une panne.
    console.error(`[crm] tenant ${tenantId} — échanges indisponibles`, err);
    return NextResponse.json({ echanges: [], indisponible: true });
  }
}
