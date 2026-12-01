import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { COUT_ETUDE } from "@/config/marketseek";
import { relancerEtude } from "@/lib/marketseek/depot";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

/**
 * Relance une étude en échec, à l'étape où elle s'est arrêtée.
 *
 * ⚠️  Le prix est débité À NOUVEAU : l'échec a été remboursé, la relance est
 *     une nouvelle commande. Les sections déjà produites sont conservées —
 *     l'étude ne repart pas de zéro — mais le tarif est le même, parce qu'il
 *     est fixe et connu d'avance ; c'est ce que l'écran dit avant le clic.
 */
export async function POST(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  const ref = `marketseek:${randomUUID()}`;
  try {
    await debitCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      amount: COUT_ETUDE,
      reason: "marketseek_relance",
      feature: "marketseek",
      ref,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        { error: "credits_insuffisants", message: `Relancer coûte ${COUT_ETUDE} crédits, et il vous en reste ${session.creditsBalance}.` },
        { status: 402 },
      );
    }
    throw err;
  }

  const fait = await relancerEtude(session.tenantId, id, ref, COUT_ETUDE);
  if (!fait) {
    await refundCredits({ tenantId: session.tenantId, userId: session.userId, ref, reason: "marketseek_relance_impossible" }).catch(() => {});
    return NextResponse.json(
      { error: "Cette étude n'est pas en échec : rien à relancer." },
      { status: 409 },
    );
  }
  return NextResponse.json({ success: true });
}
