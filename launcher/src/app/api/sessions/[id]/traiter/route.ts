import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { modeleSession, CREDITS_PAR_MINUTE_AUDIO, CREDITS_ANALYSE } from "@/config/sessions";
import { debitCredits, InsufficientCreditsError } from "@/lib/credits/credits-service";
import {
  audioDeSession,
  enregistrerEchec,
  enregistrerRapport,
  enregistrerTranscription,
  lireAudio,
  lireSession,
  prendreVerrouTraitement,
  rendreVerrouTraitement,
} from "@/lib/sessions/depot";
import { MODELE_TRANSCRIPTION, tempsDeParole, transcrire, TranscriptionError } from "@/lib/sessions/mistral-audio";
import { coutAudio } from "@/config/llm-pricing";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { analyser, AnalyseError } from "@/lib/sessions/analyse";

/**
 * Traitement d'une session : transcription Voxtral puis analyse.
 *
 * ── Pourquoi c'est une seule requête, et pas une file ───────────────────────
 *
 * Une réunion d'une heure se transcrit en quelques minutes. Une file de tâches
 * apporterait la reprise automatique et la montée en charge — mais aussi un
 * worker, un broker et un état à surveiller, pour un produit dont les clients
 * traitent quelques sessions par semaine.
 *
 * Le compromis retenu : traitement synchrone, avec un statut persistant à
 * chaque étape. Si la requête est interrompue, la session reste dans l'état
 * atteint et le bouton « Relancer » reprend là où elle s'est arrêtée — la
 * transcription déjà faite n'est pas refacturée.
 *
 * ⚠️  `maxDuration` borne l'exécution. Au-delà, la session reste en « analyse »
 *     et devra être relancée : c'est le prix de l'absence de file, et il est
 *     assumé tant qu'on parle de réunions et non de journées d'enregistrement.
 *
 * ── Facturation ─────────────────────────────────────────────────────────────
 *
 * Débitée à la MINUTE d'audio, pas à la session : une réunion de trois heures
 * coûte réellement trente fois une réunion de six minutes. Facturer au forfait
 * ferait payer les petites sessions pour les grandes.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ⚠️  Les montants vivent dans `config/sessions.ts`, où la page publique les
//     lit aussi : une seule définition, jamais recopiée.
const CREDITS_PAR_MINUTE = CREDITS_PAR_MINUTE_AUDIO;
/** Plancher : même une session d'une minute mobilise deux appels au modèle. */
const CREDITS_MINIMUM = CREDITS_ANALYSE;

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  const { tenantId, userId } = guard.session;
  const acces = { userId, isManager: guard.session.isManager };
  const { id } = await params;

  const session = await lireSession(tenantId, acces, id);
  if (!session) {
    return NextResponse.json({ error: "Session introuvable." }, { status: 404 });
  }
  if (session.statut === "brouillon") {
    return NextResponse.json(
      { error: "Aucun audio n'a encore été envoyé pour cette session." },
      { status: 409 },
    );
  }

  const modele = modeleSession(session.type);
  if (!modele) {
    return NextResponse.json({ error: "Type de session inconnu." }, { status: 500 });
  }

  // ── Un seul traitement à la fois ──────────────────────────────────────────
  //
  // La seule garde qui ne dépende pas du navigateur. Sans elle, deux exécutions
  // simultanées voyaient toutes deux une transcription vide : deux appels à
  // Voxtral facturés au fournisseur, puis deux débits d'analyse — le client
  // payait 4 crédits pour un seul compte-rendu, le second écrasant le premier.
  if (!(await prendreVerrouTraitement(tenantId, acces, id))) {
    return NextResponse.json(
      { error: "Un traitement est déjà en cours pour cette session." },
      { status: 409 },
    );
  }

  try {
    return await traiterSession({ tenantId, userId, acces, id, session, modele });
  } finally {
    // Rendu dans TOUS les cas : une exception laisserait sinon la session
    // verrouillée jusqu'à péremption, et l'utilisateur sans recours pendant
    // dix minutes.
    await rendreVerrouTraitement(tenantId, id).catch(() => undefined);
  }
}

async function traiterSession({
  tenantId,
  userId,
  acces,
  id,
  session,
  modele,
}: {
  tenantId: string;
  userId: string;
  acces: { userId: string; isManager: boolean };
  id: string;
  session: NonNullable<Awaited<ReturnType<typeof lireSession>>>;
  modele: NonNullable<ReturnType<typeof modeleSession>>;
}): Promise<NextResponse> {

  // ── 1. Transcription ──────────────────────────────────────────────────────
  //
  // Sautée si elle a déjà réussi : relancer après un échec d'ANALYSE ne doit
  // pas refaire — ni refacturer — un travail acquis.
  let segments = session.segments;
  let transcription = session.transcription ?? "";
  let dureeMs = session.dureeMs ?? 0;
  let creditsTranscription = 0;

  if (!transcription) {
    // Le chemin est relu sous le prédicat de LECTURE. Le verrou a déjà été pris,
    // donc l'accès est acquis — mais on ne se repose pas sur un couplage.
    const media = await audioDeSession(tenantId, acces, id);
    const chemin = media?.chemin ?? null;
    if (!chemin) {
      return NextResponse.json(
        { error: "L'audio de cette session est introuvable." },
        { status: 409 },
      );
    }

    let audio: Buffer;
    try {
      audio = await lireAudio(chemin);
    } catch {
      await enregistrerEchec(tenantId, id, "Enregistrement introuvable sur le serveur.");
      return NextResponse.json(
        { error: "Enregistrement introuvable sur le serveur." },
        { status: 410 },
      );
    }

    let resultat;
    try {
      resultat = await transcrire(audio, `${id}.audio`, session.audioMime ?? "audio/webm");
    } catch (err) {
      const message =
        err instanceof TranscriptionError ? err.message : "Transcription impossible.";
      await enregistrerEchec(tenantId, id, message);
      return NextResponse.json(
        { error: message, reessayable: err instanceof TranscriptionError && err.reessayable },
        { status: 502 },
      );
    }

    // ── Ce que cette transcription nous coûte ───────────────────────────────
    //
    // À la minute d'audio, chez le fournisseur. Comptée ICI parce qu'elle ne
    // passe pas par `callLlm` : sans cette ligne, la dépense la plus régulière
    // d'un client de Sessions n'apparaissait nulle part (voir `recordServiceUsage`).
    void recordServiceUsage({
      tenantId,
      userId,
      feature: "sessions",
      provider: "mistral",
      model: MODELE_TRANSCRIPTION,
      cost: coutAudio(MODELE_TRANSCRIPTION, resultat.secondesAudio),
    });

    // Le débit a lieu APRÈS la transcription : elle est l'étape coûteuse et
    // celle qui peut échouer. Débiter avant obligerait à rembourser à chaque
    // fichier que Voxtral refuse.
    creditsTranscription = Math.max(
      CREDITS_MINIMUM,
      Math.ceil(resultat.secondesAudio / 60) * CREDITS_PAR_MINUTE,
    );
    try {
      await debitCredits({
        tenantId,
        userId,
        amount: creditsTranscription,
        reason: "sessions_transcription",
        feature: "sessions",
        model: "voxtral-mini-latest",
        ref: `session:${id}:transcription`,
      });
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        await enregistrerEchec(tenantId, id, "Crédits insuffisants.");
        return NextResponse.json(
          { error: "Crédits insuffisants pour transcrire cette session." },
          { status: 402 },
        );
      }
      throw err;
    }

    segments = resultat.segments;
    transcription = resultat.texte;
    dureeMs = resultat.secondesAudio * 1000;

    await enregistrerTranscription({
      tenantId,
      id,
      texte: resultat.texte,
      langue: resultat.langue,
      segments: resultat.segments,
      locuteurs: tempsDeParole(resultat.segments),
      dureeMs,
    });
  }

  // ── 2. Analyse ────────────────────────────────────────────────────────────
  const noms: Record<string, string> = {};
  for (const l of session.locuteurs) {
    if (l.nom) noms[l.id] = l.nom;
  }

  let analyse;
  try {
    analyse = await analyser({
      modele,
      transcription,
      segments,
      nomsLocuteurs: noms,
      titre: session.titre,
      // La date de la séance ancre les échéances relatives (« avant vendredi »).
      dateSeance: session.creeLe ? new Date(session.creeLe) : null,
      tenantId,
      userId,
    });
  } catch (err) {
    const message = err instanceof AnalyseError ? err.message : "Analyse impossible.";
    await enregistrerEchec(tenantId, id, message);
    return NextResponse.json(
      { error: message, reessayable: err instanceof AnalyseError && err.reessayable },
      { status: 502 },
    );
  }

  // L'analyse est facturée forfaitairement : un appel de texte, dont le coût
  // varie peu avec la longueur au regard de l'audio.
  const creditsAnalyse = CREDITS_MINIMUM;
  try {
    await debitCredits({
      tenantId,
      userId,
      amount: creditsAnalyse,
      reason: "sessions_analyse",
      feature: "sessions",
      // Le modèle qui a répondu, pas celui d'une époque où il était figé : le
      // journal des crédits disait « mistral-small » d'une analyse faite par un
      // autre.
      model: analyse.modele,
      // `randomUUID` et non l'identifiant de session : relancer une analyse est
      // un acte volontaire de l'utilisateur, qui se facture à chaque fois.
      ref: `session:${id}:analyse:${randomUUID()}`,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      // La transcription est acquise et enregistrée : la session reste
      // exploitable, seule l'analyse manque.
      return NextResponse.json(
        { error: "Crédits insuffisants pour analyser cette session." },
        { status: 402 },
      );
    }
    throw err;
  }

  await enregistrerRapport({
    tenantId,
    id,
    rapport: analyse.rapport,
    creditsDebites: creditsTranscription + creditsAnalyse,
  });

  return NextResponse.json({
    ok: true,
    tronquee: analyse.tronquee,
    credits: creditsTranscription + creditsAnalyse,
  });
}
