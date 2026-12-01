import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { identifiantValide } from "@/lib/marches/annonce";
import { annonceEntiere, BoampIndisponible } from "@/lib/marches/boamp";
import { CourrierImpossible, precisionPropre, redigerCourrier } from "@/lib/marches/courrier";
import { CREDITS_COURRIER, genreDe } from "@/lib/marches/courrier-genres";
import { lireDossier } from "@/lib/marches/dossier";
import { gardeDesMarches } from "@/lib/marches/garde";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
// Le modèle a 45 s (`DELAI_MS`), après la lecture de l'avis au BOAMP (12 s au plus).
export const maxDuration = 90;

/**
 * POST /api/crm/marches/courrier — `{ annonce, genre, precision? }` :
 * l'assistant rédige le BROUILLON d'un e-mail autour d'un marché (une question
 * à l'acheteur, une demande de visite, de prix, une proposition de réponse
 * commune, une demande des motifs d'un rejet, une relance).
 *
 * ── Un brouillon, jamais un envoi ───────────────────────────────────────────
 *
 * Cette route rend un objet et un corps. Elle n'envoie rien, n'écrit rien dans
 * une boîte, ne garde rien : c'est l'écran qui ouvre le brouillon dans la
 * messagerie de la personne, qui le relit et l'envoie — ou non.
 *
 * ── Facturé, et remboursé si rien n'est rendu ───────────────────────────────
 *
 * Comme le résumé : le débit se fait AVANT l'appel au modèle, et il est
 * remboursé à chaque sortie sans brouillon — avis introuvable, BOAMP muet,
 * modèle en panne, réponse illisible.
 *
 * ── Ce qui part au modèle ───────────────────────────────────────────────────
 *
 * Quelques faits de l'avis, relu ICI au BOAMP (jamais reçus du navigateur), le
 * nom de l'entreprise, et la précision tapée par la personne. Ni le contact de
 * l'acheteur, ni le nom de la personne (`lib/marches/courrier.ts`).
 */
export async function POST(request: NextRequest) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, tenantName, userId, fullName } = garde.session;

  const limite = await enforceRateLimit("ai", tenantId);
  if (limite) return limite;

  const corps = (await request.json().catch(() => null)) as { annonce?: unknown; genre?: unknown; precision?: unknown } | null;
  const genre = genreDe(corps?.genre);
  if (!corps || !identifiantValide(corps.annonce) || !genre) return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  const precision = precisionPropre(corps.precision);
  // Sans la question à poser, il n'y a rien à rédiger : refusé AVANT le débit.
  if (genre.precision.requise && precision.length < 3) return NextResponse.json({ error: "precision_requise", message: `${genre.precision.libelle} : dites-le en quelques mots.` }, { status: 400 });

  const ref = `marches:courrier:${randomUUID()}`;
  try {
    await debitCredits({ tenantId, userId, amount: CREDITS_COURRIER, reason: "marches_courrier", feature: "marches", ref });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json({ error: "credits_insuffisants", message: `Il faut ${CREDITS_COURRIER} crédit pour faire rédiger un e-mail.` }, { status: 402 });
    }
    throw err;
  }

  const rembourser = () => refundCredits({ tenantId, userId, ref, reason: "marches_courrier_echec" }).catch(() => {});
  try {
    const entiere = await annonceEntiere(corps.annonce);
    if (!entiere) {
      await rembourser();
      return NextResponse.json({ error: "introuvable", message: "Cet avis n'est plus au BOAMP." }, { status: 404 });
    }
    const brouillon = await redigerCourrier({ genre: genre.cle, annonce: entiere.annonce, dossier: lireDossier(entiere.corps), precision, entreprise: tenantName, personne: fullName, tenantId, userId });
    return NextResponse.json({ brouillon, cout: CREDITS_COURRIER });
  } catch (err) {
    await rembourser();
    if (err instanceof CourrierImpossible) return NextResponse.json({ error: "courrier_impossible", message: err.message }, { status: err.transitoire ? 502 : 422 });
    if (err instanceof BoampIndisponible) return NextResponse.json({ error: "boamp_indisponible", message: "Le BOAMP ne répond pas. Rien n'a été facturé." }, { status: 503 });
    console.error(`[marches] tenant ${tenantId} — brouillon impossible`, err);
    return NextResponse.json({ error: "indisponible", message: "Le brouillon a échoué ; rien n'a été facturé." }, { status: 500 });
  }
}
