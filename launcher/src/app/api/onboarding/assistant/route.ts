import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { debitCredits, InsufficientCreditsError } from "@/lib/credits/credits-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  extraire,
  ExtractionError,
  formatAccepte,
  MODELE_LECTURE_PDF,
  TAILLE_MAX,
  type Extraction,
} from "@/lib/onboarding/extraction";
import { coutPages } from "@/config/llm-pricing";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { AssistantError, interroger, proposerParColonnes } from "@/lib/onboarding/assistant";
import { etendueLue } from "@/lib/onboarding/colonnes";
import { randomUUID } from "node:crypto";

/**
 * Assistant de paramétrage : une question, éventuellement un fichier.
 *
 * ── Pourquoi c'est facturé ──────────────────────────────────────────────────
 *
 * Chaque échange appelle un modèle, et lire un PDF en appelle deux (OCR puis
 * analyse). Ne pas le facturer ferait de l'onboarding le seul chemin gratuit
 * vers nos jetons — exactement le défaut qu'avait `generate_plan`.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** Un échange simple. Doublé quand un PDF passe par l'OCR. */
const CREDITS_ECHANGE = 2;
const CREDITS_PDF = 4;

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, tenantName } = guard.session;

  const limite = await enforceRateLimit("ai", tenantId);
  if (limite) return limite;

  let question = "";
  let secteur = "Services";
  let extraction: Extraction | null = null;
  let nomFichier: string | undefined;
  let historique: { role: "user" | "assistant"; contenu: string }[] = [];

  const typeContenu = request.headers.get("content-type") ?? "";

  if (typeContenu.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
    }
    question = String(form.get("question") ?? "");
    secteur = String(form.get("secteur") ?? "Services");
    const brut = form.get("fichier");

    if (brut instanceof File) {
      if (!formatAccepte(brut.name)) {
        return NextResponse.json(
          { error: "Format non pris en charge. Acceptés : Excel, CSV, PDF, SQL, TXT." },
          { status: 415 },
        );
      }
      if (brut.size > TAILLE_MAX) {
        return NextResponse.json(
          { error: `Fichier trop volumineux (limite ${TAILLE_MAX / 1024 / 1024} Mo).` },
          { status: 413 },
        );
      }
      nomFichier = brut.name;
      try {
        extraction = await extraire(Buffer.from(await brut.arrayBuffer()), brut.name);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof ExtractionError ? err.message : "Lecture du fichier impossible.",
          },
          { status: 422 },
        );
      }
      // La lecture d'un PDF se paie à la page, hors de `callLlm` : comptée ici.
      if (extraction.pagesLues) {
        void recordServiceUsage({
          tenantId,
          userId,
          feature: "onboarding",
          provider: "mistral",
          model: MODELE_LECTURE_PDF,
          cost: coutPages(MODELE_LECTURE_PDF, extraction.pagesLues),
        });
      }
    }
  } else {
    const corps = (await request.json().catch(() => ({}))) as {
      question?: string;
      secteur?: string;
      historique?: { role: "user" | "assistant"; contenu: string }[];
    };
    question = corps.question ?? "";
    secteur = corps.secteur ?? "Services";
    historique = Array.isArray(corps.historique) ? corps.historique : [];
  }

  if (!question.trim() && !extraction) {
    return NextResponse.json(
      { error: "Posez une question ou déposez un fichier." },
      { status: 400 },
    );
  }

  // Débit AVANT l'appel : l'extraction du PDF a déjà coûté, et le modèle va
  // coûter. Remboursé si l'assistant échoue.
  const cout = extraction?.nature === "pdf" ? CREDITS_PDF : CREDITS_ECHANGE;
  const ref = `onboarding:${randomUUID()}`;
  try {
    await debitCredits({
      tenantId,
      userId,
      amount: cout,
      reason: "onboarding_assistant",
      feature: "onboarding",
      model: "mistral-small-latest",
      ref,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        { error: "Crédits insuffisants pour poursuivre le paramétrage." },
        { status: 402 },
      );
    }
    throw err;
  }

  // ── Un tableur déposé sans rien demander ─────────────────────────────────
  //
  // Le modèle reconnaît les colonnes, le code recopie les lignes : rapide,
  // complet, et rien n'est retapé. Avec une demande (« seulement les clients de
  // Caen »), c'est le modèle qui lit ligne à ligne — lui seul peut en tenir
  // compte.
  const tableaux = extraction?.tableaux?.length && !question.trim() ? extraction.tableaux : null;

  try {
    const reponse = tableaux
      ? await proposerParColonnes({
          tableaux,
          feuillesMasquees: extraction?.feuillesMasquees,
          nomFichier,
          tenantId,
          userId,
        })
      : await interroger({
          question,
          extraction,
          nomFichier,
          historique,
          entreprise: tenantName,
          secteur,
          tenantId,
          userId,
        });

    return NextResponse.json({
      message: reponse.message,
      fiches: reponse.fiches,
      lecture: extraction
        ? {
            nature: extraction.nature,
            lignesLues: extraction.lignesLues,
            lignesTotales: extraction.lignesTotales,
            tronque: extraction.tronque,
            feuilles: extraction.feuilles,
            // Par colonnes, TOUTES les lignes sont lues : le plafond du texte ne vaut plus.
            ...(tableaux ? etendueLue(tableaux) : {}),
          }
        : null,
      credits: cout,
    });
  } catch (err) {
    const message =
      err instanceof AssistantError ? err.message : "L'assistant n'a pas pu répondre.";
    console.error("[onboarding] assistant en échec", err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
