import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { PiiShield } from "@/lib/privacy/pii";
import type { Extraction } from "@/lib/onboarding/extraction";
import {
  apercu,
  associationDuModele,
  associer,
  consigneAssociation,
  lireParColonnes,
  type TableauLu,
} from "@/lib/onboarding/colonnes";
import {
  CHAMPS_PAR_NATURE,
  type FicheProposee,
  type NatureFiche,
} from "@/config/onboarding-fiches";

export type { FicheProposee, NatureFiche };

/**
 * Assistant de paramétrage : conversation et lecture de fichiers.
 *
 * ── Ce qu'il fait, et surtout ce qu'il NE fait pas ──────────────────────────
 *
 * Il PROPOSE des fiches. Il n'écrit rien. Toute création passe par une
 * confirmation explicite du client, écran de relecture à l'appui.
 *
 * La raison est simple : un modèle qui lit un tableur se trompe. Il confond une
 * colonne « contact » avec une raison sociale, invente un code postal, duplique
 * une ligne d'en-tête. Écrire sans relecture remplirait la base d'un client de
 * scories dès sa première heure d'utilisation — exactement l'inverse de l'effet
 * recherché.
 *
 * ── Le bouclier PII s'applique ──────────────────────────────────────────────
 *
 * Le texte extrait part par `callLlm`, donc masqué : les e-mails, téléphones et
 * IBAN du fichier client sont remplacés par des jetons avant l'envoi, et
 * restitués sur la réponse. Les NOMS, eux, passent en clair — c'est la limite
 * connue du bouclier, et elle est d'autant plus visible ici que l'objet même de
 * l'import est de reprendre des noms de clients.
 */

/** Lecture de fichiers et proposition de fiches : du travail courant. */
const NIVEAU = "moyen" as const;

/**
 * Délai de la lecture ligne à ligne (PDF, SQL, texte, ou tableur accompagné
 * d'une demande).
 *
 * Le délai commun est de 60 s. Quarante fiches à réécrire en demandent
 * davantage au premier modèle du niveau : il était écarté, le suivant
 * reprenait depuis le début, et la personne attendait 79 s (essai du
 * 11/10/2026). La route laisse 180 s : on en prend 150.
 */
const DELAI_LECTURE_MS = 150_000;

/** Une association tient en dix lignes : au-delà, c'est que le modèle ne répond pas. */
const DELAI_ASSOCIATION_MS = 30_000;

export interface ReponseAssistant {
  /** Ce que l'assistant répond, en français, à afficher tel quel. */
  message: string;
  /** Fiches proposées à la relecture. Vide si la demande n'en appelait pas. */
  fiches: FicheProposee[];
  promptTokens: number;
  completionTokens: number;
}

export class AssistantError extends Error {
  readonly reessayable: boolean;
  constructor(message: string, reessayable = false) {
    super(message);
    this.name = "AssistantError";
    this.reessayable = reessayable;
  }
}

function consigneSysteme(contexte: {
  entreprise: string;
  secteur: string;
}): string {
  const formes = (Object.keys(CHAMPS_PAR_NATURE) as NatureFiche[])
    .map(
      (n) =>
        `  "${n}" → { ${CHAMPS_PAR_NATURE[n].map((c) => `"${c.cle}"`).join(", ")} }`,
    )
    .join("\n");

  return `Tu aides ${contexte.entreprise} (secteur : ${contexte.secteur}) à
paramétrer sa suite de gestion NØDE OS. Tu parles français, simplement, à un
dirigeant de PME qui n'est pas informaticien.

Deux choses, et deux seulement :

1. Tu RÉPONDS à sa question sur le paramétrage de ses logiciels.
2. Si un fichier ou un message contient des données exploitables, tu PROPOSES
   des fiches à créer.

Natures de fiches et champs autorisés — n'en invente aucun autre :
${formes}

RÈGLES ABSOLUES :
- N'invente AUCUNE donnée. Un champ absent du fichier reste une chaîne vide.
- Certaines valeurs se présentent sous forme de jetons : __PII_EMAIL_1__,
  __PII_PHONE_2__, __PII_IBAN_1__… RECOPIE-LES TELS QUELS dans les champs
  concernés. Ce ne sont pas des données manquantes ni confidentielles : elles
  sont protégées pendant le transport et rétablies ensuite. Les omettre ferait
  perdre l'information à l'utilisateur. Dans "message", n'écris AUCUN jeton et
  ne parle jamais d'eux.
- N'invente pas de fiche : si le fichier ne contient que des en-têtes, ne
  propose rien et dis-le.
- Une ligne d'en-tête n'est pas une fiche.
- Les doublons évidents (même nom) ne doivent apparaître qu'une fois.
- Un prix se rend en nombre décimal simple, sans devise ni espace.
- Tu ne crées rien toi-même : tu proposes, le dirigeant valide.

Réponds UNIQUEMENT par un objet JSON de cette forme :
{
  "message": "ta réponse en français, 1 à 4 phrases",
  "fiches": [{ "nature": "client", "champs": { "nom": "…" }, "source": "ligne d'origine" }]
}
"fiches" vaut [] quand il n'y a rien à proposer.`;
}

export async function interroger(params: {
  question: string;
  extraction?: Extraction | null;
  nomFichier?: string;
  historique?: { role: "user" | "assistant"; contenu: string }[];
  entreprise: string;
  secteur: string;
  tenantId: string;
  userId: string | null;
}): Promise<ReponseAssistant> {
  const shield = new PiiShield();

  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: consigneSysteme(params) },
  ];

  // L'historique est borné : au-delà, on paie une fenêtre entière pour un
  // contexte que le modèle n'exploite plus.
  for (const tour of (params.historique ?? []).slice(-6)) {
    messages.push({
      role: tour.role === "user" ? "user" : "assistant",
      content: tour.contenu.slice(0, 4000),
    });
  }

  const morceaux: string[] = [];
  if (params.extraction) {
    const e = params.extraction;
    morceaux.push(
      `Fichier déposé : ${params.nomFichier ?? "sans nom"} (${e.nature})`,
      e.tronque
        ? `⚠️ Lu partiellement : ${e.lignesLues} lignes sur ${e.lignesTotales}.`
        : `${e.lignesLues} lignes lues.`,
      "",
      e.texte,
    );
  }
  if (params.question.trim()) {
    morceaux.push(params.extraction ? `\nDemande : ${params.question}` : params.question);
  }

  messages.push({ role: "user", content: morceaux.join("\n") });

  let resultat;
  try {
    resultat = await callLlm({
      niveau: NIVEAU,
      messages,
      temperature: 0.1,
      timeoutMs: DELAI_LECTURE_MS,
      shield,
      feature: "onboarding",
      tenantId: params.tenantId,
      userId: params.userId,
    });
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) {
      throw new AssistantError(
        "Lecture interrompue : une donnée personnelle n'a pas pu être protégée " +
          "avant l'envoi. Signalez-nous ce fichier.",
        false,
      );
    }
    if (err instanceof LlmEgressError) {
      // La cause exacte est journalisée : sans elle, « momentanément
      // indisponible » ne distingue pas un délai dépassé d'un refus du
      // fournisseur, et le diagnostic repart de zéro à chaque incident.
      console.error(`[onboarding] sortie LLM refusée — ${err.message}`);
      throw new AssistantError("L'assistant est momentanément indisponible.", true);
    }
    throw err;
  }

  // Démasquage : c'est ici, et seulement ici, que les données réapparaissent.
  const brut = shield.unmask(resultat.maskedContent);
  const objet = extraireJson(brut);

  if (!objet) {
    throw new AssistantError("L'assistant n'a pas produit de réponse lisible.", true);
  }

  return {
    message:
      typeof objet.message === "string" && objet.message.trim()
        ? objet.message.trim()
        : "Voici ce que j'ai compris de votre fichier.",
    fiches: normaliserFiches(objet.fiches),
    promptTokens: resultat.promptTokens,
    completionTokens: resultat.completionTokens,
  };
}

/**
 * Un tableur déposé SANS demande : le modèle reconnaît les colonnes, le code
 * recopie les lignes (`lib/onboarding/colonnes.ts`, qui dit pourquoi).
 *
 * ── Le modèle peut manquer, la lecture non ──────────────────────────────────
 *
 * S'il ne répond pas, ou rend une association inutilisable pour une feuille,
 * les TITRES des colonnes prennent le relais. Un classeur ordinaire (« Nom »,
 * « Tél », « Mail ») est donc lu même pendant une panne du fournisseur — c'est
 * l'écran de relecture qui protège la base, pas le modèle.
 */
export async function proposerParColonnes(params: {
  tableaux: readonly TableauLu[];
  feuillesMasquees?: readonly string[];
  nomFichier?: string;
  tenantId: string;
  userId: string | null;
}): Promise<ReponseAssistant> {
  const shield = new PiiShield();
  let brut: unknown = null;
  let promptTokens = 0;
  let completionTokens = 0;

  try {
    const resultat = await callLlm({
      niveau: NIVEAU,
      messages: [
        { role: "system", content: consigneAssociation() },
        { role: "user", content: `Fichier déposé : ${params.nomFichier ?? "sans nom"}\n\n${apercu(params.tableaux)}` },
      ],
      temperature: 0,
      json: true,
      timeoutMs: DELAI_ASSOCIATION_MS,
      shield,
      feature: "onboarding",
      tenantId: params.tenantId,
      userId: params.userId,
    });
    promptTokens = resultat.promptTokens;
    completionTokens = resultat.completionTokens;
    brut = extraireJson(shield.unmask(resultat.maskedContent));
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) {
      throw new AssistantError(
        "Lecture interrompue : une donnée personnelle n'a pas pu être protégée " +
          "avant l'envoi. Signalez-nous ce fichier.",
        false,
      );
    }
    if (!(err instanceof LlmEgressError)) throw err;
    console.error(`[onboarding] colonnes reconnues à leurs titres, sans le modèle — ${err.message}`);
  }

  const associations = params.tableaux.map((t, i) => associer(t, associationDuModele(brut, t, i)));
  const lecture = lireParColonnes(params.tableaux, associations, { feuillesMasquees: params.feuillesMasquees });
  return { message: lecture.message, fiches: lecture.fiches, promptTokens, completionTokens };
}

function extraireJson(texte: string): Record<string, unknown> | null {
  let t = texte.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  }
  const d = t.indexOf("{");
  const f = t.lastIndexOf("}");
  if (d === -1 || f <= d) return null;
  try {
    const o = JSON.parse(t.slice(d, f + 1)) as unknown;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Ne garde que ce qui est écrivable.
 *
 * Une fiche sans nom n'a aucune valeur et échouerait à la création ; un champ
 * inconnu de nos écrans serait ignoré plus loin, autant l'écarter tout de
 * suite. C'est aussi la barrière qui empêche le modèle d'inventer une nature.
 */
function normaliserFiches(brut: unknown): FicheProposee[] {
  if (!Array.isArray(brut)) return [];

  const vues = new Set<string>();
  const sorties: FicheProposee[] = [];

  for (const f of brut) {
    if (!f || typeof f !== "object") continue;
    const o = f as { nature?: unknown; champs?: unknown; source?: unknown };
    const nature = String(o.nature ?? "") as NatureFiche;
    const attendus = CHAMPS_PAR_NATURE[nature];
    if (!attendus) continue;

    const champs: Record<string, string> = {};
    const source = o.champs && typeof o.champs === "object" ? (o.champs as Record<string, unknown>) : {};
    for (const c of attendus) {
      const v = source[c.cle];
      champs[c.cle] = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
    }

    const nom = champs.nom || `${champs.prenom ?? ""} ${champs.nom ?? ""}`.trim();
    if (!nom) continue;

    const cle = `${nature}::${nom.toLowerCase()}`;
    if (vues.has(cle)) continue;
    vues.add(cle);

    sorties.push({
      nature,
      champs,
      source: typeof o.source === "string" ? o.source.slice(0, 200) : undefined,
    });
  }

  // Plafond : au-delà, l'écran de relecture devient illisible et le client
  // valide sans lire — ce qui annule tout l'intérêt de la relecture.
  return sorties.slice(0, 100);
}
