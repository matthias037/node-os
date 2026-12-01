import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { historique } from "@/lib/autopilot/depot";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

/**
 * L'historique d'une automatisation.
 *
 * Ouvert à l'équipe : c'est ce qui répond à « pourquoi ai-je reçu ce message
 * cette nuit ? ». Le tenant vient de la session, donc la RLS garantit qu'on ne
 * lit jamais l'historique d'un autre client.
 */
export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }
  return NextResponse.json({ executions: await historique(guard.session.tenantId, id) });
}
