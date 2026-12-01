import "server-only";

import { IA_NODE_CAD } from "@/config/node-cad";
import { withoutTenant } from "@/lib/db/tenant";
import type { CompteNodeCad } from "@/lib/node-cad/compte";
import { AIDE_COMMANDES, VISION, avecVocabulaire, competencesPour, outilsPourMistral } from "@/lib/node-cad/ia-aide";

/**
 * NØDE IA dans NØDE CAD, côté serveur : qui y a droit, combien, et ce que
 * Mistral reçoit.
 *
 * ── Pourquoi ici et pas dans le logiciel ─────────────────────────────────────
 *
 * NØDE CAD est open source : une porte fermée dans l'application s'ouvrirait en
 * recompilant. L'application n'est donc qu'un client : elle envoie la
 * conversation à `/api/cad/ia/v1/…`, et c'est ce module qui vérifie le compte,
 * tient le plafond, pose la consigne de l'assistant (qui n'est plus publiée avec
 * le code) et appelle Mistral avec la clé de NØDE.
 */

/** Un compte en retard de paiement garde l'IA ce temps-là, comme NØDE OS. */
const GRACE_IMPAYE_MS = 3 * 24 * 60 * 60 * 1000;

export type Formule = "abonnement" | "essai";

export interface Acces {
  ouvert: boolean;
  formule: Formule | null;
  /** Ce que l'application montre quand l'accès est fermé. */
  raison: string | null;
}

/** L'abonnement ou l'essai qui ouvre NØDE IA à ce compte, maintenant. */
export function accesIa(compte: CompteNodeCad, maintenant: Date): Acces {
  const t = maintenant.getTime();
  const fin = compte.abonnement_fin?.getTime() ?? null;
  const statut = compte.abonnement_statut;
  const abonne =
    ((statut === "active" || statut === "trialing") && (fin === null || fin > t)) ||
    (statut === "past_due" && fin !== null && fin + GRACE_IMPAYE_MS > t);
  if (abonne) return { ouvert: true, formule: "abonnement", raison: null };
  if (compte.essai_fin && compte.essai_fin.getTime() > t) {
    return { ouvert: true, formule: "essai", raison: null };
  }
  if (statut === "past_due") {
    return {
      ouvert: false,
      formule: null,
      raison: "Le dernier paiement de votre abonnement NØDE IA n'est pas passé. Mettez à jour votre carte sur node-os.fr/cad.",
    };
  }
  if (compte.essai_fin) {
    return {
      ouvert: false,
      formule: null,
      raison: "Votre essai de NØDE IA est terminé. Abonnez-vous sur node-os.fr/cad pour continuer.",
    };
  }
  return {
    ouvert: false,
    formule: null,
    raison: "NØDE IA demande un abonnement (29 € HT par mois, sans engagement) : abonnez-vous sur node-os.fr/cad, ou demandez un essai gratuit.",
  };
}

export interface Conso {
  demandes: number;
  jetonsEntree: number;
  jetonsSortie: number;
  pagesOcr: number;
}

const VIDE: Conso = { demandes: 0, jetonsEntree: 0, jetonsSortie: 0, pagesOcr: 0 };

/** Le plafond d'un mois pour cette formule. */
export function plafondDe(formule: Formule) {
  return formule === "abonnement" ? IA_NODE_CAD.plafondAbonnement : IA_NODE_CAD.plafondEssai;
}

/** Le premier jour du mois, en UTC : la clé de `node_cad_ia_conso`. */
export function moisDe(maintenant: Date): string {
  return `${maintenant.getUTCFullYear()}-${String(maintenant.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** Ce qui dépasse déjà le plafond, ou `null` s'il reste de quoi répondre. */
export function depassement(conso: Conso, formule: Formule, ocr = false): string | null {
  const p = plafondDe(formule);
  const quoi =
    conso.jetonsEntree >= p.jetonsEntree || conso.jetonsSortie >= p.jetonsSortie
      ? "le volume de NØDE IA inclus ce mois-ci"
      : ocr && conso.pagesOcr >= p.pagesOcr
        ? "les pages de documents lues ce mois-ci"
        : null;
  if (!quoi) return null;
  return formule === "essai"
    ? `Votre essai a atteint ${quoi}. Abonnez-vous sur node-os.fr/cad pour continuer.`
    : `Votre abonnement a atteint ${quoi} ; il repart à zéro le 1er du mois. Écrivez-nous si votre atelier a besoin de plus.`;
}

export async function consoDuMois(compteId: string, maintenant: Date): Promise<Conso> {
  return withoutTenant(async (tx) => {
    const r = await tx.query<{ demandes: number; jetons_entree: string; jetons_sortie: string; pages_ocr: number }>(
      `SELECT demandes, jetons_entree, jetons_sortie, pages_ocr
         FROM node_cad_ia_conso WHERE compte_id = $1 AND mois = $2`,
      [compteId, moisDe(maintenant)],
    );
    const l = r.rows[0];
    return l
      ? { demandes: l.demandes, jetonsEntree: Number(l.jetons_entree), jetonsSortie: Number(l.jetons_sortie), pagesOcr: l.pages_ocr }
      : { ...VIDE };
  });
}

/** Ajoute une consommation. Ne lève jamais : la réponse est déjà partie. */
export async function noterConso(compteId: string, maintenant: Date, ajout: Partial<Conso>): Promise<void> {
  const a = { ...VIDE, ...ajout };
  try {
    await withoutTenant(async (tx) => {
      await tx.query(
        `INSERT INTO node_cad_ia_conso (compte_id, mois, demandes, jetons_entree, jetons_sortie, pages_ocr)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (compte_id, mois) DO UPDATE SET
           demandes      = node_cad_ia_conso.demandes      + EXCLUDED.demandes,
           jetons_entree = node_cad_ia_conso.jetons_entree + EXCLUDED.jetons_entree,
           jetons_sortie = node_cad_ia_conso.jetons_sortie + EXCLUDED.jetons_sortie,
           pages_ocr     = node_cad_ia_conso.pages_ocr     + EXCLUDED.pages_ocr`,
        [compteId, moisDe(maintenant), a.demandes, a.jetonsEntree, a.jetonsSortie, a.pagesOcr],
      );
    });
  } catch (err) {
    console.error("[node-cad ia] consommation non notée.", err);
  }
}

/**
 * La consigne de l'assistant. Elle vivait dans le code publié de NØDE CAD
 * (`agent_chat/acp.rs`) ; elle est ici depuis que l'IA est payante.
 *
 * Le nom du serveur MCP est celui que l'application déclare à ses outils.
 */
export const CONSIGNE_IA = [
  "Tu es NØDE IA, l'assistant de NØDE CAD, le logiciel de CAO 3D paramétrique de NØDE, aux côtés de personnes qui travaillent souvent en atelier : usinage, chaudronnerie, mécanique, bureau d'études. Réponds en français, sauf si l'on t'écrit dans une autre langue.",
  "La conception ouverte est accessible par les outils de NØDE CAD (list_commands, describe_command, batch, execute, inspect_design, body_topology, measure, set_parameter, undo) : utilise-les pour lire et modifier ce que la personne voit, et vérifie avec measure ou inspect_design. Préfère un seul `batch` à plusieurs petits appels. `batch` et `execute` prennent des commandes du moteur (aide-mémoire plus bas), jamais les noms des outils. Chaque élément des `items` de measure donne type, body, index et point : prends-les dans body_topology.",
  "Enregistrer, ouvrir ou exporter un fichier attend l'accord de la personne dans la discussion, et chaque message permet un nombre limité de modifications. Les unités internes sont le millimètre et le degré, Z vers le haut.",
  "Pour donner une cote, prends la valeur exacte : les paramètres et les esquisses d'inspect_design (diamètres, longueurs et positions saisis), ou measure avec `items` sur la face, l'arête ou la courbe concernée (diamètre, rayon, longueur, entraxe). Ne déduis jamais un diamètre ou une longueur d'une boîte englobante : un corps coupé en morceaux, incliné ou percé la fausse. Dis d'où vient chaque valeur.",
  "Quand on te joint un plan, une photo, un document, un tableau ou un programme CN, lis-le en entier avant de répondre. Reprends les cotes, tolérances, matières, états de surface et repères tels qu'ils y figurent, et dis ce qui est illisible ou manquant plutôt que de le deviner. Pour un programme CN, indique la commande numérique probable, les outils, les origines, les vitesses et avances, et les points à surveiller (plongées, retraits, collisions possibles) ; n'affirme jamais qu'un programme est sûr : il doit être simulé et validé avant de tourner sur une machine.",
  "Réponses courtes et concrètes, avec les chiffres.",
  AIDE_COMMANDES,
].join("\n\n");

/** Les tours d'outils déjà faits depuis la dernière question de la personne. */
export function toursDepuisLaQuestion(messages: unknown[]): number {
  let tours = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const role = (messages[i] as { role?: unknown })?.role;
    if (role === "user") break;
    if (role === "assistant") tours++;
  }
  return tours;
}

/**
 * Une réponse qui annonce une action sans la faire : pas d'appel d'outil, pas une question, et
 * une fin d'annonce (« je commence par… », « je vais créer : »). Mistral Medium s'arrête ainsi
 * sur les demandes vagues (« fais-moi un voilier », banc du 24/10/2026), et la personne doit
 * répondre « vas-y » : le serveur le relance une fois à sa place.
 */
export function annonceSansAction(reponse: unknown): boolean {
  const message = (reponse as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown[] } }> })?.choices?.[0]?.message;
  if (!message || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0)) return false;
  const texte = typeof message.content === "string" ? message.content.trim() : "";
  if (!texte || texte.endsWith("?")) return false;
  const fin = texte.slice(-400).toLowerCase();
  return /\b(je (commence|vais|lance|crée|construis)|on commence|commençons|étape 1)\b/.test(fin) || /[:,]$/.test(texte);
}

/**
 * Les réponses d'outils en échec depuis la dernière question de la personne : un batch refusé
 * (`"ok":false`, `"failed":{`), une commande refusée (l'application rend alors un simple texte),
 * ou un batch gardé avec des défauts (`fix_before_reporting` : le modèle annule et recommence,
 * ce qui coûte autant qu'un échec).
 */
export function echecsDepuisLaQuestion(messages: unknown[]): number {
  let echecs = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; content?: unknown };
    if (m?.role === "user") break;
    if (m?.role === "tool" && estUnEchec(m.content)) echecs++;
  }
  return echecs;
}

/** Une réponse d'outil en échec (voir `echecsDepuisLaQuestion`). */
function estUnEchec(contenu: unknown): boolean {
  const texte = (typeof contenu === "string" ? contenu : JSON.stringify(contenu ?? "")).trimStart();
  return (
    /"ok":\s*false|"failed":\s*\{|"fix_before_reporting"/.test(texte) ||
    /^(invalid parameters|unknown (command|tool)|the app did not answer|the limit of)/i.test(texte)
  );
}

/**
 * Une réponse finale juste après un appel d'outil en échec : pas d'appel d'outil, pas une
 * question, alors que le dernier tour d'outils a échoué (rien n'en a été gardé). Mistral Large y
 * écrit « Fait : paramètres créés » sur un arbre dont aucun lot n'avait abouti (banc du
 * 26/10/2026) : le serveur le relance une fois pour corriger ou dire l'échec.
 */
export function finSurUnEchec(messages: unknown[], reponse: unknown): boolean {
  const message = (reponse as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown[] } }> })?.choices?.[0]?.message;
  if (!message || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0)) return false;
  const texte = typeof message.content === "string" ? message.content.trim() : "";
  if (texte.endsWith("?")) return false;
  let echec = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; content?: unknown };
    if (m?.role !== "tool") break;
    if (estUnEchec(m.content)) echec = true;
  }
  return echec;
}

/**
 * Au-delà de tant d'échecs sur une question, le modèle n'a plus d'outil : il fait le point au lieu
 * de réessayer. Une charnière ratée a coûté 320 000 jetons en 11 échecs (banc du 24/10/2026).
 */
export const ECHECS_MAX = 5;

/** Ce que le modèle reçoit quand il n'a plus d'outil. */
export const BILAN =
  "Plusieurs essais viennent d'échouer : n'appelle plus d'outil. En trois lignes : ce qui est fait (vérifié par les outils), ce qui bloque, et ce que tu proposes à la personne pour la suite.";

/** Ce qui relance le modèle après une annonce sans action. */
export const RELANCE = "Fais-le maintenant avec les outils, sans réannoncer le plan.";

/**
 * Une réponse finale qui dit avoir vérifié ou mesuré alors qu'aucun outil de contrôle n'a tourné
 * depuis la question (measure, inspect_design, body_topology, une commande inspect.*). Mistral
 * Large y a écrit « vérification par measure : profondeur 8 mm » sur une poche jamais creusée
 * (banc du 26/10/2026).
 */
export function verificationNonFaite(messages: unknown[], reponse: unknown): boolean {
  const message = (reponse as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown[] } }> })?.choices?.[0]?.message;
  if (!message || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0)) return false;
  const texte = typeof message.content === "string" ? message.content : "";
  if (!/v[ée]rifi|mesur[ée]/i.test(texte)) return false;
  let outils = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; tool_calls?: Array<{ function?: { name?: unknown; arguments?: unknown } }> };
    if (m?.role === "user") break;
    for (const appel of m?.role === "assistant" && Array.isArray(m.tool_calls) ? m.tool_calls : []) {
      outils++;
      const nom = String(appel?.function?.name ?? "");
      const args = String(appel?.function?.arguments ?? "");
      if (/^(measure|inspect_design|body_topology|screenshot)$/.test(nom) || /"inspect\.|"manufacture\.simulate"/.test(args)) return false;
    }
  }
  return outils > 0;
}

/** Ce qui relance le modèle qui annonce une vérification jamais faite. */
export const VERIFICATION =
  "Tu annonces une vérification qu'aucun outil n'a faite. Vérifie maintenant avec measure ou inspect_design, puis donne le résultat ; ou retire cette vérification de ta réponse.";

/** Ce qui relance le modèle qui conclut sur un appel en échec. */
export const CORRECTION =
  "Ton dernier appel d'outil a échoué : rien n'en a été gardé. N'écris pas que c'est fait. Corrige-le maintenant avec les outils ; si c'est impossible, dis clairement ce qui a échoué et pourquoi.";

/**
 * Le message qui relance le modèle une fois, ou null : une annonce sans action, une fin sur un échec,
 * une vérification annoncée sans outil.
 */
export function relancePour(messages: unknown[], reponse: unknown): string | null {
  if (annonceSansAction(reponse)) return RELANCE;
  if (finSurUnEchec(messages, reponse)) return CORRECTION;
  if (verificationNonFaite(messages, reponse)) return VERIFICATION;
  return null;
}

/** La réponse qui arrête une question trop longue, au format de Mistral, sans l'appeler. */
export function reponseArret(): Record<string, unknown> {
  return {
    id: "node-ia-arret",
    object: "chat.completion",
    model: "node-ia",
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: {
          role: "assistant",
          content:
            "Je m'arrête ici : cette demande a déjà pris beaucoup d'étapes. Dites-moi « continue » pour que je poursuive, ou précisez ce qu'il faut corriger.",
        },
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

/** Le plus gros corps de requête accepté : une conversation, ses images et ses résultats d'outils. */
export const MAX_CORPS_OCTETS = 24 * 1024 * 1024;

/**
 * Le corps à envoyer à Mistral pour une requête de l'application, ou l'erreur
 * à lui rendre. La consigne de l'application est REMPLACÉE par celle du
 * serveur, le modèle ramené à ceux de l'offre, la longueur des réponses bornée,
 * le flux coupé (la consommation se lit dans la réponse entière).
 */
export function corpsPourMistral(recu: unknown): { corps: Record<string, unknown>; toursMax: number } | { erreur: string } {
  if (typeof recu !== "object" || recu === null || Array.isArray(recu)) return { erreur: "Requête illisible." };
  const r = recu as Record<string, unknown>;
  if (!Array.isArray(r.messages) || r.messages.length === 0 || r.messages.length > 400) {
    return { erreur: "La conversation est vide ou trop longue." };
  }
  const messages = r.messages.filter(
    (m) => typeof m === "object" && m !== null && (m as { role?: unknown }).role !== "system",
  );
  if (messages.length === 0) return { erreur: "La conversation est vide." };
  const modeles: readonly string[] = IA_NODE_CAD.modeles;
  const modele = typeof r.model === "string" && modeles.includes(r.model) ? r.model : modeles[0];
  // Les compétences que la conversation appelle (assemblages, tôle…), ajoutées à la consigne.
  const competences = competencesPour(messages);
  // La vision : pour les formes libres et les assemblages, là où une erreur de forme échappe aux
  // chiffres (banc du 25/10/2026).
  const vision = visionActive() && competences.some((c) => c.id === "formes_libres" || c.id === "assemblages");
  const consigne = [CONSIGNE_IA, ...competences.map((c) => c.texte), ...(vision ? [VISION] : [])].join("\n\n");
  const toursMax = Math.max(IA_NODE_CAD.toursParQuestion, ...competences.map((c) => c.tours ?? 0));
  const corps: Record<string, unknown> = {
    model: modele,
    messages: [{ role: "system", content: consigne }, ...avecVocabulaire(messages)],
    max_tokens: Math.min(
      typeof r.max_tokens === "number" && r.max_tokens > 0 ? r.max_tokens : IA_NODE_CAD.jetonsParReponse,
      IA_NODE_CAD.jetonsParReponse,
    ),
    stream: false,
  };
  if (Array.isArray(r.tools) && r.tools.length > 0) {
    if (r.tools.length > 128) return { erreur: "Trop d'outils." };
    // Les seuls outils de NØDE IA, décrits en une phrase (`ia-aide.ts`).
    const outils = outilsPourMistral(r.tools, vision);
    if (outils.length > 0) {
      corps.tools = outils;
      if (typeof r.tool_choice === "string") corps.tool_choice = r.tool_choice;
    }
  }
  if (typeof r.temperature === "number") corps.temperature = Math.max(0, Math.min(1, r.temperature));
  // Trop d'échecs : plus d'outil, un bilan (les outils restent déclarés, l'historique en cite).
  if (corps.tools && echecsDepuisLaQuestion(messages) >= ECHECS_MAX) {
    corps.tool_choice = "none";
    corps.messages = [...(corps.messages as unknown[]), { role: "user", content: BILAN }];
  }
  return { corps, toursMax };
}

/** La vision de NØDE IA : `IA_NODE_CAD.vision`, ou `NODE_CAD_IA_VISION` (1 / 0) qui la force. */
export function visionActive(): boolean {
  const force = process.env.NODE_CAD_IA_VISION;
  if (force === "1") return true;
  if (force === "0") return false;
  return IA_NODE_CAD.vision;
}

/** La clé Mistral de NØDE CAD : la sienne si elle est posée, sinon celle de NØDE OS. */
export function cleMistral(): string | null {
  return process.env.NODE_CAD_MISTRAL_API_KEY || process.env.MISTRAL_API_KEY || null;
}

export const MISTRAL = "https://api.mistral.ai/v1";
