import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { projetsOuverts } from "@/lib/discussions/projets";

/** GET /api/discussions/projets — les projets ouverts, pour rattacher une discussion. */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  return NextResponse.json({ projets: await projetsOuverts(guard.session.tenantId) });
}
