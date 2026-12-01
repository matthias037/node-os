/**
 * Tarifs des fournisseurs LLM, et calcul du coût d'un appel.
 *
 * ── À quoi ça sert ──────────────────────────────────────────────────────────
 *
 * Le client paie en crédits ; nous payons le fournisseur en jetons. Ces deux
 * grandeurs n'ont aucun rapport mécanique : deux requêtes facturées 2 crédits
 * chacune peuvent coûter dix fois plus l'une que l'autre selon la longueur du
 * contexte envoyé. Sans ce fichier, la marge n'est pas calculable.
 *
 * ── ⚠️  Ces chiffres sont à VÉRIFIER, pas à croire ──────────────────────────
 *
 * Ce sont les tarifs publics de Mistral relevés à la date ci-dessous. Ils
 * changent, et une erreur ici fausse silencieusement toute la marge affichée.
 * Avant de piloter quoi que ce soit avec ces montants :
 *
 *   1. comparer à https://mistral.ai/pricing ;
 *   2. rapprocher le total du tableau de bord d'une facture réelle.
 *
 * Le tableau de bord affiche `PRICING_UPDATED_AT` à côté des coûts, pour que
 * personne — vous compris dans six mois — ne prenne une estimation pour un
 * relevé comptable.
 *
 * ── Un modèle absent du catalogue ne coûte pas zéro ─────────────────────────
 *
 * Il coûte un montant INCONNU. `priceOf` renvoie donc `null`, l'appel est
 * enregistré avec `price_known = false`, et le tableau de bord annonce combien
 * d'appels échappent au calcul plutôt que de présenter un total minoré comme
 * s'il était complet.
 */

/**
 * Date du dernier relevé des tarifs. Affichée à l'utilisateur.
 *
 * ── Ce que le relevé du 04/10/2026 a trouvé ────────────────────────────────
 *
 * Le tableau datait du 30/07 et SIX lignes sur sept étaient fausses : Large y
 * coûtait quatre fois son prix (2 $ / 6 $ au lieu de 0,50 $ / 1,50 $ depuis
 * Large 3), Medium presque quatre fois MOINS (0,40 $ / 2 $ au lieu de 1,50 $ /
 * 7,50 $ depuis Medium 3.5). L'ordre des modèles du niveau « Expert » avait été
 * décidé sur ces chiffres — donc à l'envers : le modèle tenu pour le moins cher
 * était le plus cher du catalogue.
 *
 * ⚠️  Un prix suit la VERSION que sert l'alias, pas le nom de la famille :
 *     « Medium » a changé de catégorie en changeant de version. Relever les
 *     tarifs à chaque changement de modèle, sur https://mistral.ai/pricing/api.
 *
 * ── Ce que le rapprochement du 13/10/2026 a trouvé ─────────────────────────
 *
 * Le propriétaire a collé le relevé de coûts du fournisseur (4,30 €, usage et
 * prix unitaire par modèle). Les prix en DOLLARS de ce tableau y sont tous
 * confirmés. Deux choses, en revanche, faisaient surestimer la dépense de
 * moitié — le même usage, passé par ce module, donnait 6,60 € :
 *
 *   1. le change : le fournisseur facture en euros au prix en dollars × 0,85
 *      (ses dix prix du relevé, au centime) ; nous appliquions 0,92 ;
 *   2. les jetons « en cache » : la part d'une demande qu'il a déjà lue (la
 *      consigne et les outils, d'un tour au suivant) est facturée à 10 % du
 *      prix d'entrée. Elle pesait 43 % des jetons d'entrée du relevé, et nous
 *      la comptions au prix plein — nous ne la lisions même pas.
 *
 * Corrigé, le calcul rend ce relevé à deux centimes près (`tests/tarifs-ia`).
 */
export const PRICING_UPDATED_AT = "2026-10-13";

/**
 * Taux de conversion appliqué aux tarifs publiés en dollars.
 *
 * ⚠️  Ce n'est PAS un cours de change : c'est le rapport entre la grille en
 *     euros du fournisseur et sa grille en dollars, lu sur son relevé du
 *     13/10/2026 (0,20 $ → 0,17 € ; 1,50 $ → 1,28 € ; 7,50 $ → 6,38 €…). Il nous
 *     facture en euros à ce rapport, quel que soit le cours du jour. Le relever
 *     sur une facture, jamais sur un convertisseur.
 */
export const USD_TO_EUR = 0.85;

/**
 * La part du prix d'entrée facturée pour un jeton « en cache ».
 *
 * Le fournisseur reconnaît le début d'une demande qu'il a déjà lue et le
 * facture à 10 % (sa documentation, « Prompt caching », et son relevé du
 * 13/10/2026). Il en rend le compte dans `usage.prompt_tokens_details.
 * cached_tokens` ; `prompt_tokens` les CONTIENT.
 */
export const PART_DU_CACHE = 0.1;

interface ModelPrice {
  /** Dollars par million de jetons d'entrée. */
  inputUsdPerMillion: number;
  /** Dollars par million de jetons de sortie. Toujours plus cher que l'entrée. */
  outputUsdPerMillion: number;
}

// Relevés le 04/10/2026 sur https://mistral.ai/pricing/api (Codestral : absent de
// cette page, relevé sur la fiche du modèle). La version servie par chaque alias
// est notée : c'est ELLE qui a ce prix.
const MISTRAL_PRICES: Record<string, ModelPrice> = {
  // Mistral Large 3 (v25.12).
  "mistral-large-latest": { inputUsdPerMillion: 0.5, outputUsdPerMillion: 1.5 },
  // Mistral Medium 3.5 (v26.04) — le plus cher du catalogue, et de loin.
  "mistral-medium-latest": { inputUsdPerMillion: 1.5, outputUsdPerMillion: 7.5 },
  // Mistral Small 4 (v26.03).
  "mistral-small-latest": { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6 },
  // Codestral (v25.08).
  "codestral-latest": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 0.9 },
  // Ministral 3 (v25.12) : le même prix en entrée et en sortie.
  "ministral-14b-latest": { inputUsdPerMillion: 0.2, outputUsdPerMillion: 0.2 },
  "ministral-8b-latest": { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.15 },
  "ministral-3b-latest": { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.1 },
};

/**
 * Les autres noms sous lesquels le fournisseur rend un modèle.
 *
 * ⚠️  Relevé le 04/10/2026 : un appel à `mistral-medium-2508` est servi — et
 *     SIGNÉ dans la réponse — par « mistral-medium-3-5 ». Ce nom ne finit pas par
 *     une date : sans cette table, l'appel le plus cher du produit ressortait
 *     « tarif inconnu », donc à zéro.
 */
const AUTRES_NOMS: Record<string, string> = {
  "mistral-medium": "mistral-medium-latest",
  "mistral-medium-3-5": "mistral-medium-latest",
  "mistral-medium-3.5": "mistral-medium-latest",
  "mistral-large-3": "mistral-large-latest",
  "mistral-small-4": "mistral-small-latest",
  // Relevé du 13/10/2026 : ces deux alias y sont facturés « mistral-medium-3-5 »
  // et « mistral-small-2603 ». Le produit ne les appelle pas ; une sonde, si.
  "magistral-medium-latest": "mistral-medium-latest",
  "magistral-small-latest": "mistral-small-latest",
};

// ═══════════════════════════════════════════════════════════════════════════
// Ce qui ne se compte pas en jetons
// ═══════════════════════════════════════════════════════════════════════════
//
// La transcription d'une réunion se paie à la MINUTE d'audio, la lecture d'un
// PDF à la PAGE. Ni l'une ni l'autre n'entrait dans la mesure : le coût d'une
// heure de réunion — la dépense la plus régulière d'un client de Sessions —
// n'apparaissait nulle part dans l'espace d'exploitation.

/** Dollars par minute d'audio transcrite. Voxtral Mini Transcribe 2, relevé le 04/10/2026. */
const PRIX_AUDIO_USD_PAR_MINUTE: Record<string, number> = {
  "voxtral-mini-latest": 0.003,
};

/** Dollars par page lue. OCR 4.1 : 4 $ les 1 000 pages, relevé le 04/10/2026. */
const PRIX_PAGE_USD: Record<string, number> = {
  "mistral-ocr-latest": 0.004,
};

/**
 * Dollars par recherche web faite PAR UN FOURNISSEUR, en plus des jetons du
 * modèle (Mistral), ou à la requête (Brave). Le connecteur `web_search` de Mistral : 30 $ les 1 000 appels
 * (tarif relevé le 16/10/2026 ; Matthias l'a vu sur sa console : « 4 avec
 * Mistral = 10 centimes »). Il passait pour « non facturable » le 15/10.
 */
const PRIX_RECHERCHE_USD: Record<string, number> = {
  "mistral-web-search": 0.03,
  // Brave Search en direct, offre « Search » : 5 $ les 1 000 requêtes (relevé
  // le 16/10/2026 sur des comparatifs — la page de Brave n'a pas pu être lue :
  // à recouper sur la facture du premier mois).
  "brave-web-search": 0.005,
};

/** Le prix des recherches faites par un fournisseur, en micro-euros. */
export function coutRecherches(service: string, nombre: number): CostEstimate {
  const prix = PRIX_RECHERCHE_USD[service];
  if (prix === undefined || !Number.isFinite(nombre) || nombre < 0) return { costMicros: 0, priceKnown: false };
  return { costMicros: Math.round(nombre * prix * USD_TO_EUR * 1_000_000), priceKnown: true };
}

/** Le coût d'une transcription, en micro-euros. `priceKnown` faux si le modèle n'a pas de tarif. */
export function coutAudio(model: string, secondes: number): CostEstimate {
  const prix = PRIX_AUDIO_USD_PAR_MINUTE[model];
  if (prix === undefined || !Number.isFinite(secondes) || secondes < 0) return { costMicros: 0, priceKnown: false };
  return { costMicros: Math.round((secondes / 60) * prix * USD_TO_EUR * 1_000_000), priceKnown: true };
}

/** Le coût d'une lecture de document, en micro-euros. */
export function coutPages(model: string, pages: number): CostEstimate {
  const prix = PRIX_PAGE_USD[model];
  if (prix === undefined || !Number.isFinite(pages) || pages < 0) return { costMicros: 0, priceKnown: false };
  return { costMicros: Math.round(pages * prix * USD_TO_EUR * 1_000_000), priceKnown: true };
}

/**
 * Versions DATÉES ramenées à leur famille.
 *
 * ── Pourquoi c'est nécessaire ───────────────────────────────────────────────
 *
 * La plateforme d'agents n'appelle pas `mistral-large-latest` : elle appelle
 * `mistral-large-2512`, la version datée derrière cet alias (cf. le journal de
 * démarrage : « Reasoning: mistral-large-2512 »). Le catalogue ne connaissait
 * que la forme `-latest`, si bien que le modèle le PLUS cher du produit — celui
 * du raisonnement, 20× le tarif du petit modèle — ressortait systématiquement
 * comme « tarif inconnu ».
 *
 * Le coût n'était pas faux, il était absent : exactement sur les appels qui
 * pèsent le plus dans la marge.
 *
 * ⚠️  On ne DEVINE aucun prix ici. Une version datée est, par construction, une
 *     livraison de sa famille : `mistral-large-2512` est un `mistral-large`.
 *     C'est la RÉSOLUTION qui manquait, pas le tarif.
 *
 * ⚠️  Si Mistral change le tarif d'une version datée sans changer celui de la
 *     famille, ce repli devient faux. Le rapprochement avec la facture réelle
 *     (point 2 de l'avertissement en tête de fichier) reste le seul contrôle.
 */
const SUFFIXE_DATE = /-\d{4}$/;

export function priceOf(model: string): ModelPrice | null {
  const exact = MISTRAL_PRICES[model] ?? MISTRAL_PRICES[AUTRES_NOMS[model] ?? ""];
  if (exact) return exact;

  // `mistral-large-2512` → `mistral-large-latest`
  if (SUFFIXE_DATE.test(model)) {
    const famille = model.replace(SUFFIXE_DATE, "-latest");
    const parFamille = MISTRAL_PRICES[famille];
    if (parFamille) return parFamille;
  }

  return null;
}

/** Modèles au catalogue, pour l'affichage du tarif appliqué. */
export function pricedModels(): Array<{ model: string } & ModelPrice> {
  return Object.entries(MISTRAL_PRICES).map(([model, p]) => ({ model, ...p }));
}

export interface CostEstimate {
  /** Coût en micro-euros (1e-6 €). Entier : c'est ce qui est stocké. */
  costMicros: number;
  /** Faux si le modèle n'était pas au catalogue — le coût vaut alors 0. */
  priceKnown: boolean;
}

/**
 * Coût d'un appel, en micro-euros.
 *
 * Le micro-euro plutôt que le centime : un appel de quelques centaines de jetons
 * coûte une fraction de centime, qu'un arrondi au centime ramènerait à zéro. Sur
 * des dizaines de milliers d'appels, cet arrondi effacerait la totalité de la
 * dépense.
 */
export function computeCost(
  model: string,
  promptTokens: number,
  completionTokens: number,
  /** Les jetons d'entrée servis depuis le cache — COMPRIS dans `promptTokens`. */
  cachedTokens = 0,
): CostEstimate {
  const price = priceOf(model);
  if (!price) return { costMicros: 0, priceKnown: false };

  // Un compte de cache absent, négatif ou plus grand que l'entrée elle-même ne
  // doit ni offrir une remise imaginaire, ni rendre un coût négatif.
  const enCache = Math.min(Math.max(Number.isFinite(cachedTokens) ? cachedTokens : 0, 0), Math.max(promptTokens, 0));
  const usd =
    ((promptTokens - enCache) / 1_000_000) * price.inputUsdPerMillion +
    (enCache / 1_000_000) * price.inputUsdPerMillion * PART_DU_CACHE +
    (completionTokens / 1_000_000) * price.outputUsdPerMillion;

  return {
    costMicros: Math.round(usd * USD_TO_EUR * 1_000_000),
    priceKnown: true,
  };
}

/** Micro-euros → euros, pour l'affichage. */
export function microsToEuros(micros: number): number {
  return micros / 1_000_000;
}
