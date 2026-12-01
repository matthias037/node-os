import "server-only";

/**
 * Transcription audio par Voxtral (Mistral).
 *
 * ── Pourquoi ce chemin ne passe PAS par le bouclier PII ─────────────────────
 *
 * `lib/llm/egress.ts` masque les données personnelles avant tout envoi à
 * Mistral. Ici, c'est impossible : ce qu'on envoie est un SON. On ne peut pas
 * masquer un nom prononcé sans d'abord transcrire, et transcrire, c'est déjà
 * envoyer.
 *
 * ⚠️  Conséquence à assumer et à dire au client : l'audio brut d'une réunion
 *     part chez Mistral. Le masquage reprend ses droits juste après, sur la
 *     transcription, avant l'analyse (cf. `analyser`). C'est le point du
 *     produit où le plus de données personnelles sortent — d'où l'attestation
 *     de consentement exigée avant tout traitement.
 *
 * ── Le modèle ────────────────────────────────────────────────────────────────
 *
 * `voxtral-mini-latest` avec `diarize=true`. La diarisation distingue les
 * locuteurs (`speaker_1`, `speaker_2`…) : sans elle, un compte-rendu de réunion
 * ne peut attribuer aucune décision à personne, ce qui lui retire l'essentiel
 * de sa valeur.
 */

const ENDPOINT = "https://api.mistral.ai/v1/audio/transcriptions";
/** Le modèle de transcription — exporté : c'est sous ce nom que son coût est compté. */
export const MODELE_TRANSCRIPTION = "voxtral-mini-latest";
const MODELE = MODELE_TRANSCRIPTION;

/** Une heure d'audio peut demander plusieurs minutes de traitement. */
const DELAI_MS = 10 * 60 * 1000;

export interface SegmentTranscrit {
  debutMs: number;
  finMs: number;
  texte: string;
  locuteur: string | null;
}

export interface Transcription {
  texte: string;
  langue: string | null;
  segments: SegmentTranscrit[];
  /** Secondes d'audio facturées par le fournisseur. Base du calcul de crédits. */
  secondesAudio: number;
}

export class TranscriptionError extends Error {
  readonly reessayable: boolean;
  constructor(message: string, reessayable = false) {
    super(message);
    this.name = "TranscriptionError";
    this.reessayable = reessayable;
  }
}

interface SegmentBrut {
  text?: unknown;
  start?: unknown;
  end?: unknown;
  speaker_id?: unknown;
}

function secondesVersMs(valeur: unknown): number {
  const n = typeof valeur === "number" ? valeur : Number(valeur);
  return Number.isFinite(n) ? Math.round(n * 1000) : 0;
}

export async function transcrire(
  audio: Buffer,
  nomFichier: string,
  mime: string,
): Promise<Transcription> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) {
    throw new TranscriptionError("MISTRAL_API_KEY absente.", false);
  }

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), nomFichier);
  form.append("model", MODELE);
  form.append("timestamp_granularities", "segment");
  // Sans diarisation, aucune parole n'est attribuable : un compte-rendu de
  // réunion perdrait l'essentiel de son intérêt.
  form.append("diarize", "true");

  let reponse: Response;
  try {
    reponse = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch (err) {
    // Coupure réseau ou délai dépassé : l'audio est intact sur notre disque,
    // l'utilisateur peut relancer sans réenregistrer.
    throw new TranscriptionError(
      `Service de transcription injoignable : ${(err as Error).message}`,
      true,
    );
  }

  if (!reponse.ok) {
    const corps = await reponse.text().catch(() => "");
    // 429 et 5xx sont passagers ; 4xx signale un fichier que Voxtral refuse, et
    // le relancer ne changerait rien.
    const reessayable = reponse.status === 429 || reponse.status >= 500;
    throw new TranscriptionError(
      messageLisible(reponse.status, corps),
      reessayable,
    );
  }

  const corps = (await reponse.json()) as {
    text?: unknown;
    language?: unknown;
    segments?: unknown;
    usage?: { prompt_audio_seconds?: unknown };
  };

  const bruts = Array.isArray(corps.segments) ? (corps.segments as SegmentBrut[]) : [];
  const segments: SegmentTranscrit[] = bruts
    .filter((s) => typeof s.text === "string" && s.text.trim() !== "")
    .map((s) => ({
      debutMs: secondesVersMs(s.start),
      finMs: secondesVersMs(s.end),
      texte: String(s.text).trim(),
      locuteur: typeof s.speaker_id === "string" ? s.speaker_id : null,
    }));

  const texte =
    typeof corps.text === "string" && corps.text.trim() !== ""
      ? corps.text.trim()
      : segments.map((s) => s.texte).join(" ");

  if (!texte) {
    throw new TranscriptionError(
      "Aucune parole détectée dans cet enregistrement.",
      false,
    );
  }

  return {
    texte,
    langue: typeof corps.language === "string" ? corps.language : null,
    segments,
    secondesAudio: Math.max(1, Math.round(Number(corps.usage?.prompt_audio_seconds) || 0)),
  };
}

/**
 * Message destiné au client, pas à nos journaux.
 *
 * Le corps d'erreur de Mistral est en anglais et technique. Le montrer tel quel
 * à un dirigeant de PME ne l'aide en rien ; on traduit les cas connus et on
 * garde le reste court.
 */
function messageLisible(statut: number, corps: string): string {
  if (statut === 429) {
    return "Le service de transcription est saturé. Réessayez dans quelques minutes.";
  }
  if (statut === 401 || statut === 403) {
    return "Le service de transcription a refusé nos identifiants. Contactez-nous.";
  }
  if (statut === 413) {
    return "Cet enregistrement est trop volumineux pour être transcrit.";
  }
  if (statut >= 500) {
    return "Le service de transcription est momentanément indisponible.";
  }
  const extrait = corps.replace(/\s+/g, " ").trim().slice(0, 160);
  return `Transcription refusée${extrait ? ` : ${extrait}` : "."}`;
}

/**
 * Regroupe le temps de parole par locuteur.
 *
 * Sert au compte-rendu (« qui a monopolisé la réunion ») et à nommer les
 * locuteurs a posteriori : l'utilisateur remplace `speaker_1` par « Marie »
 * une fois, et tous les segments suivent.
 */
export function tempsDeParole(
  segments: SegmentTranscrit[],
): { id: string; tempsMs: number }[] {
  const parLocuteur = new Map<string, number>();
  for (const s of segments) {
    if (!s.locuteur) continue;
    const duree = Math.max(0, s.finMs - s.debutMs);
    parLocuteur.set(s.locuteur, (parLocuteur.get(s.locuteur) ?? 0) + duree);
  }
  return [...parLocuteur.entries()]
    .map(([id, tempsMs]) => ({ id, tempsMs }))
    .sort((a, b) => b.tempsMs - a.tempsMs);
}
