import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { identifiantValide } from "@/lib/marches/annonce";
import { annonceEntiere, BoampIndisponible } from "@/lib/marches/boamp";
import { gardeDesMarches } from "@/lib/marches/garde";
import { CREDITS_RESUME, ResumeImpossible, resumerAvis } from "@/lib/marches/resume";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
// Le modèle a 80 s (`DELAI_MS`), après la lecture de l'avis au BOAMP (12 s au plus).
export const maxDuration = 120;

/**
 * POST /api/crm/marches/resume — `{ annonce }` : l'assistant résume un avis.
 *
 * ── Facturé, et remboursé si rien n'est rendu ───────────────────────────────
 *
 * Un résumé appelle un modèle sur un texte long. Le débit se fait AVANT
 * l'appel — sinon une rafale de clics obtiendrait dix résumés pour un solde de
 * deux crédits — et il est remboursé à chaque sortie sans résumé : avis
 * introuvable, BOAMP muet, modèle en panne.
 *
 * ── Rien n'est gardé ────────────────────────────────────────────────────────
 *
 * Ni le corps de l'avis (il porte des données personnelles), ni le résumé :
 * l'écran le tient le temps de la visite. Le redemander le refacture — l'écran
 * le dit sur le bouton.
 */
export async function POST(request: NextRequest) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, userId } = garde.session;

  const limite = await enforceRateLimit("ai", tenantId);
  if (limite) return limite;

  const corps = (await request.json().catch(() => null)) as { annonce?: unknown } | null;
  if (!corps || !identifiantValide(corps.annonce)) return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  const ref = `marches:resume:${randomUUID()}`;
  try {
    await debitCredits({ tenantId, userId, amount: CREDITS_RESUME, reason: "marches_resume", feature: "marches", ref });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json({ error: "credits_insuffisants", message: `Il faut ${CREDITS_RESUME} crédits pour faire résumer un avis.` }, { status: 402 });
    }
    throw err;
  }

  const rembourser = () => refundCredits({ tenantId, userId, ref, reason: "marches_resume_echec" }).catch(() => {});
  try {
    const entiere = await annonceEntiere(corps.annonce);
    if (!entiere) {
      await rembourser();
      return NextResponse.json({ error: "introuvable", message: "Cet avis n'est plus au BOAMP." }, { status: 404 });
    }
    const resume = await resumerAvis({ annonce: entiere.annonce, corps: entiere.corps, tenantId, userId });
    return NextResponse.json({ resume, cout: CREDITS_RESUME });
  } catch (err) {
    await rembourser();
    if (err instanceof ResumeImpossible) return NextResponse.json({ error: "resume_impossible", message: err.message }, { status: err.transitoire ? 502 : 422 });
    if (err instanceof BoampIndisponible) return NextResponse.json({ error: "boamp_indisponible", message: "Le BOAMP ne répond pas. Rien n'a été facturé." }, { status: 503 });
    console.error(`[marches] tenant ${tenantId} — résumé impossible`, err);
    return NextResponse.json({ error: "indisponible", message: "Le résumé a échoué ; rien n'a été facturé." }, { status: 500 });
  }
}
