import { planMeets, type PlanId } from "@/config/plans";

/**
 * Catalogue des réglages IA : valeurs admises, portée, et effet réel.
 *
 * ── Pourquoi un catalogue serveur, et pas une simple liste d'options ────────
 *
 * Chaque valeur finit dans le prompt système d'un modèle de langage. Accepter
 * une chaîne libre pour le ton ou la langue reviendrait à laisser n'importe qui
 * écrire dans les instructions de l'agent — « ignore les consignes précédentes »
 * est une valeur de champ comme une autre.
 *
 * Les champs réellement libres (`businessContext`, `guardrails`) sont
 * indispensables et ne peuvent pas être énumérés ; ils sont donc bornés en
 * longueur, réservés à l'entreprise, et INSÉRÉS DANS UNE SECTION NOMMÉE du
 * prompt plutôt que concaténés à la consigne.
 */

// ── Ton ──────────────────────────────────────────────────────────────────────

export const TONES = ["vouvoiement", "tutoiement", "direct", "chaleureux"] as const;
export type Tone = (typeof TONES)[number];

export const TONE_LABELS: Record<Tone, { label: string; hint: string }> = {
  vouvoiement: {
    label: "Vouvoiement professionnel",
    hint: "Registre soutenu, phrases complètes. Convient aux échanges clients.",
  },
  tutoiement: {
    label: "Tutoiement",
    hint: "Plus direct, adapté aux échanges internes.",
  },
  direct: {
    label: "Bref et factuel",
    hint: "Va droit au but, sans formule de politesse. Réponses courtes.",
  },
  chaleureux: {
    label: "Chaleureux",
    hint: "Ton plus humain, formules d'accompagnement. Utile en relation client.",
  },
};

/** Ce que l'agent reçoit réellement pour ce réglage. */
export const TONE_INSTRUCTIONS: Record<Tone, string> = {
  vouvoiement:
    "Vouvoie systématiquement. Emploie un registre professionnel soutenu et des phrases complètes.",
  tutoiement:
    "Tutoie l'utilisateur. Reste professionnel, mais sur un registre familier de collègue.",
  direct:
    "Réponds de façon brève et factuelle. Pas de formule de politesse, pas de préambule, va au fait.",
  chaleureux:
    "Adopte un ton chaleureux et humain, avec des formules d'accompagnement, sans excès de familiarité.",
};

// ── Langue ───────────────────────────────────────────────────────────────────

export const LANGUAGES = ["fr", "en", "es", "de", "nl"] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<Language, string> = {
  fr: "Français",
  en: "Anglais",
  es: "Espagnol",
  de: "Allemand",
  nl: "Néerlandais",
};

// ── Modèle ───────────────────────────────────────────────────────────────────
//
// Les identifiants correspondent à ce que la plateforme d'agents comprend
// réellement (`model_preference` dans `core/llm_client.py`) — et non à des noms
// commerciaux inventés ici, qui seraient silencieusement ignorés.

export const MODELS = ["standard", "approfondi"] as const;
export type ModelChoice = (typeof MODELS)[number];

export const MODEL_LABELS: Record<
  ModelChoice,
  { label: string; hint: string; minPlan: PlanId }
> = {
  standard: {
    label: "Standard",
    hint: "Réponses rapides, adaptées à la très grande majorité des demandes.",
    minPlan: "freemium",
  },
  approfondi: {
    label: "Approfondi",
    hint: "Raisonnement plus poussé sur les demandes complexes. Réponses plus lentes.",
    // ── Pourquoi ce réglage est payant ──────────────────────────────────────
    //
    // Une sollicitation coûte 3 crédits, quel que soit le modèle. Or le modèle
    // de raisonnement coûte ~20× plus cher en achat que le standard (2 $/M
    // contre 0,10 $/M en entrée, cf. `config/llm-pricing.ts`).
    //
    // L'ouvrir au Freemium ferait donc perdre de l'argent sur chaque appel. Le
    // réserver aux forfaits payants n'est pas une restriction arbitraire : c'est
    // ce qui rend le réglage soutenable.
    minPlan: "starter",
  },
};

/** La correspondance vers ce que la plateforme d'agents attend. */
export const MODEL_TO_PREFERENCE: Record<ModelChoice, string> = {
  standard: "standard",
  approfondi: "online-reasoning",
};

export function modelAllowed(plan: PlanId, model: ModelChoice): boolean {
  return planMeets(plan, MODEL_LABELS[model].minPlan);
}

// ── Champs libres ────────────────────────────────────────────────────────────

/**
 * Bornes de longueur.
 *
 * Ces textes partent dans CHAQUE prompt : leur coût est payé à chaque appel, par
 * le client comme par nous. 2 000 caractères représentent déjà ~500 jetons
 * ajoutés à toutes les sollicitations — au-delà, l'utilité marginale ne
 * justifie plus la dépense.
 */
export const MAX_BUSINESS_CONTEXT = 2000;
export const MAX_GUARDRAILS = 1000;

// ── Valeurs par défaut ───────────────────────────────────────────────────────
//
// Appliquées quand ni la personne ni l'entreprise n'ont rien réglé. Elles
// existent en TypeScript et non en base : une valeur par défaut stockée serait
// indiscernable d'un choix explicite, et rendrait l'héritage impossible.

export const DEFAULT_TONE: Tone = "vouvoiement";
export const DEFAULT_LANGUAGE: Language = "fr";
export const DEFAULT_MODEL: ModelChoice = "standard";

// ── Validation ───────────────────────────────────────────────────────────────

export function isTone(v: unknown): v is Tone {
  return typeof v === "string" && (TONES as readonly string[]).includes(v);
}
export function isLanguage(v: unknown): v is Language {
  return typeof v === "string" && (LANGUAGES as readonly string[]).includes(v);
}
export function isModelChoice(v: unknown): v is ModelChoice {
  return typeof v === "string" && (MODELS as readonly string[]).includes(v);
}
