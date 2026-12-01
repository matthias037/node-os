import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { COUT_REDACTION } from "@/config/growth";
import { redigerEtapes, RedactionError } from "@/lib/growth/redaction";
import { normaliserAudience, SequenceInvalideError } from "@/lib/growth/validation";

/**
 * Les messages proposés par le modèle, à partir du brief. Rien n'est
 * enregistré : le formulaire les reçoit, la personne les relit.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: { nom?: string; objectif?: string; audience?: unknown; nbEtapes?: number; ton?: string };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  let audience;
  try {
    audience = normaliserAudience(corps.audience);
  } catch (err) {
    if (err instanceof SequenceInvalideError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
  const ton = corps.ton === "chaleureux" || corps.ton === "direct" ? corps.ton : "sobre";

  const ref = `growth:redaction:${randomUUID()}`;
  try {
    await debitCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      amount: COUT_REDACTION,
      reason: "growth_redaction",
      feature: "growth",
      ref,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        { error: "credits_insuffisants", message: `Il faut ${COUT_REDACTION} crédits pour faire rédiger les messages.` },
        { status: 402 },
      );
    }
    throw err;
  }

  try {
    const etapes = await redigerEtapes({
      tenantId: session.tenantId,
      userId: session.userId,
      entreprise: session.tenantName,
      nom: String(corps.nom ?? "").slice(0, 160),
      objectif: String(corps.objectif ?? "").slice(0, 2000),
      audience,
      nbEtapes: Number(corps.nbEtapes ?? 3),
      ton,
    });
    return NextResponse.json({ etapes, cout: COUT_REDACTION });
  } catch (err) {
    await refundCredits({ tenantId: session.tenantId, userId: session.userId, ref, reason: "growth_redaction_echec" }).catch(() => {});
    if (err instanceof RedactionError) {
      return NextResponse.json({ error: err.message }, { status: err.transitoire ? 502 : 400 });
    }
    console.error("[growth] rédaction impossible", err);
    return NextResponse.json({ error: "La rédaction a échoué ; rien n'a été facturé." }, { status: 500 });
  }
}
