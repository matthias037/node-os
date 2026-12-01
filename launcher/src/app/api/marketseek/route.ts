import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { currentRequestSite } from "@/lib/frappe-server";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { COUT_ETUDE } from "@/config/marketseek";
import { creerEtude, listerEtudes, statistiques } from "@/lib/marketseek/depot";
import { instantaneInterne } from "@/lib/marketseek/interne";

/**
 * Les études de marché d'une entreprise.
 *
 * ── Lire et lancer sont ouverts à toute l'équipe ────────────────────────────
 *
 * Une étude appartient à l'entreprise : chacun peut la lire, chacun peut en
 * lancer une — elle engage des crédits, mais le Dirigeant voit qui consomme
 * quoi, et c'est ce contrôle-là qu'il a choisi (voir l'accès par écran). Seule
 * la suppression est réservée à l'auteur ou au Dirigeant.
 *
 * ── ⚠️  LE DÉBIT PRÉCÈDE TOUT ─────────────────────────────────────────────
 *
 * On débite AVANT de créer la ligne : une étude créée puis impossible à
 * facturer serait un travail gratuit qui tournerait quand même. Et si la
 * création échoue après le débit, on rembourse dans la foulée — la référence
 * rend les deux gestes idempotents.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard.session;

  const [etudes, stats] = await Promise.all([listerEtudes(tenantId, 50), statistiques(tenantId)]);
  return NextResponse.json({ etudes, stats, cout: COUT_ETUDE });
}

export async function POST(request: NextRequest) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: { sujet?: string; perimetre?: string; objectif?: string; avecDonnees?: boolean };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const sujet = (corps.sujet ?? "").trim().replace(/\s+/g, " ");
  const perimetre = (corps.perimetre ?? "").trim().replace(/\s+/g, " ");
  const objectif = (corps.objectif ?? "").trim();

  if (sujet.length < 3) {
    return NextResponse.json(
      { error: "Dites-nous quel marché étudier — un produit, un service, un secteur." },
      { status: 400 },
    );
  }
  if (sujet.length > 200 || perimetre.length > 200 || objectif.length > 2000) {
    return NextResponse.json({ error: "Une des saisies est trop longue." }, { status: 400 });
  }

  const ref = `marketseek:${randomUUID()}`;
  try {
    await debitCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      amount: COUT_ETUDE,
      reason: "marketseek_etude",
      feature: "marketseek",
      ref,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        {
          error: "credits_insuffisants",
          message: `Une étude coûte ${COUT_ETUDE} crédits, et il vous en reste ${session.creditsBalance}. Rechargez, ou attendez le renouvellement.`,
        },
        { status: 402 },
      );
    }
    throw err;
  }

  try {
    // L'instantané des données de l'entreprise, avec la session de la
    // personne — ses droits, jamais plus. Voir `lib/marketseek/interne`.
    let interne = null;
    if (corps.avecDonnees !== false) {
      const sid = (await cookies()).get("sid")?.value ?? "";
      if (sid) {
        interne = await instantaneInterne({
          plan: session.plan,
          base: frappeBaseUrl(),
          site: await currentRequestSite(),
          sid,
        }).catch(() => null);
      }
    }

    const id = await creerEtude({
      tenantId: session.tenantId,
      userId: session.userId,
      auteurNom: session.fullName || session.email,
      sujet,
      perimetre,
      objectif,
      interne,
      creditRef: ref,
      credits: COUT_ETUDE,
    });
    return NextResponse.json({ id, cout: COUT_ETUDE }, { status: 201 });
  } catch (err) {
    console.error("[marketseek] création impossible", err);
    await refundCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      ref,
      reason: "marketseek_creation_impossible",
    }).catch(() => {});
    return NextResponse.json(
      { error: "L'étude n'a pas pu être lancée. Vos crédits n'ont pas été débités." },
      { status: 500 },
    );
  }
}
