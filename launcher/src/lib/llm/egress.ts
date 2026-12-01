import { findResidualPii, PiiShield } from "@/lib/privacy/pii";
import { recordLlmUsage } from "@/lib/llm/usage-recorder";

/**
 * Point de sortie UNIQUE vers les fournisseurs LLM.
 *
 * ── Pourquoi un point unique ─────────────────────────────────────────────────
 *
 * Le masquage PII était appliqué par l'appelant, au bon vouloir de l'appelant.
 * Résultat : le prompt utilisateur était masqué, mais le contexte ajouté ensuite
 * par les outils de recherche partait en clair — avec les e-mails et téléphones
 * moissonnés sur les sites visités. La garantie annoncée au client ne tenait
 * qu'à la vigilance de chaque site d'appel.
 *
 * Ici, la vigilance est remplacée par un contrôle : `callLlm()` masque
 * l'intégralité des messages, puis VÉRIFIE le contenu final juste avant l'envoi.
 * Si une PII subsiste, la requête est REFUSÉE — on ne l'envoie pas « quand même
 * en journalisant un avertissement », car ce serait exactement la fuite qu'on
 * prétend empêcher.
 *
 * ⚠️  Toute nouvelle intégration LLM (Sessions, MarketSeek, Autopilot, Growth,
 *     Anthropic, OpenAI…) doit passer par ici. Un `fetch` direct vers un
 *     fournisseur contourne le bouclier.
 */

/** Le seul fournisseur réellement implémenté à ce jour. */
const MISTRAL_ENDPOINT = "https://api.mistral.ai/v1/chat/completions";

const DEFAULT_TIMEOUT_MS = 60_000;

import {
  apprendreLimites,
  choisirModele,
  noterDepart,
  noterUsageReel,
  ecarter,
  estimerJetons,
} from "@/lib/llm/regulateur";
import { niveauDe, type NiveauIA } from "@/config/modeles-ia";

/**
 * Tente les modèles du plan, dans l'ordre, jusqu'à ce que l'un réponde.
 *
 * ── Ce que cette fonction garantit, et ce qu'elle ne peut pas garantir ─────
 *
 * ⚠️  LA BASCULE N'EST POSSIBLE QU'AVANT LE PREMIER OCTET. Une fois que le
 *     fournisseur a commencé à répondre, changer de modèle voudrait dire jeter
 *     ce qui est déjà affiché à l'écran et recommencer sous les yeux de
 *     l'utilisateur. On ne bascule donc que sur un refus D'ENTRÉE — 403, 429,
 *     5xx, injoignable — ce qui couvre tous les cas de saturation, puisqu'ils se
 *     manifestent tous à l'ouverture.
 *
 * ⚠️  UN MODÈLE REFUSÉ EST MIS DE CÔTÉ pour une durée qui dépend du motif. Sans
 *     cela, chaque appel repaierait la même latence pour redécouvrir le même
 *     refus — c'est exactement ce que faisait le produit avec `mistral-large`,
 *     à chaque question longue, depuis des semaines.
 */
async function appelerAvecBascule(
  params: LlmCallParams,
  apiKey: string,
  corps: (modele: string) => unknown,
  timeoutMs: number,
): Promise<{ response: Response; modele: string; timer: ReturnType<typeof setTimeout> }> {
  const niveau: NiveauIA = params.niveau ?? (params.model ? niveauDe(params.model) : "moyen");
  const jetonsPrevus = estimerJetons(JSON.stringify(params.messages)) + 800;

  const plan = choisirModele(niveau, {
    besoinOutils: Boolean(params.tools?.length),
    jetonsPrevus,
    modelePrefere: params.model,
  });

  let dernierStatut = 0;
  for (const modele of plan.ordre) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    noterDepart(modele, jetonsPrevus);

    let response: Response;
    try {
      response = await fetch(MISTRAL_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(corps(modele)),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      // Un dépassement de délai n'est PAS un refus du modèle : c'est souvent une
      // demande trop lourde. On l'écarte quand même brièvement — insister sur un
      // modèle qui vient de ne pas répondre en une minute fait attendre deux
      // fois.
      const aborted = err instanceof Error && err.name === "AbortError";
      ecarter(modele, 503, aborted ? "délai dépassé" : "injoignable");
      dernierStatut = 503;
      continue;
    }

    if (response.ok && (response.body || !params.tools)) {
      apprendreLimites(modele, limitesAnnoncees(response));
      return { response, modele, timer };
    }

    clearTimeout(timer);
    // Le message du fournisseur dit POURQUOI — « not available in your
    // subscription tier » n'est pas « rate limit exceeded », et les journaux
    // doivent les distinguer.
    let motif = `HTTP ${response.status}`;
    try {
      const detail = (await response.json()) as { message?: string };
      if (detail?.message) motif = detail.message;
    } catch {
      /* corps illisible : le statut suffit */
    }
    ecarter(modele, response.status, motif, quotaNul(response));
    dernierStatut = response.status;
  }

  throw new LlmEgressError(
    `Aucun modèle n'a pu répondre (dernier statut : ${dernierStatut || "aucun"}). ` +
      "Tous les modèles du niveau demandé et des niveaux inférieurs ont été essayés.",
    dernierStatut >= 500 || dernierStatut === 429,
  );
}

/** Les limites que le fournisseur annonce dans ses en-têtes, quand il les donne. */
function limitesAnnoncees(reponse: Response): { requetesParMinute?: number; jetonsParMinute?: number } {
  const nombre = (nom: string) => {
    const v = Number(reponse.headers.get(nom));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  return {
    requetesParMinute: nombre("x-ratelimit-limit-req-minute"),
    jetonsParMinute: nombre("x-ratelimit-limit-tokens-minute"),
  };
}

/** Un refus dont la limite annoncée est ZÉRO : le modèle n'est pas dans la formule. */
function quotaNul(reponse: Response): boolean {
  return reponse.status === 429 && reponse.headers.get("x-ratelimit-limit-req-minute") === "0";
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /**
   * Les outils que le modèle a demandés — présent uniquement sur un message
   * `assistant` qu'on lui renvoie.
   *
   * ⚠️  Il REPASSE par le masquage (`maskMessages`), et c'est voulu : l'atelier
   *     enregistre les arguments DÉMASQUÉS pour les exécuter, puis les rend au
   *     fournisseur à chaque tour. Ils ne sont donc pas « déjà en jetons » —
   *     l'ancienne hypothèse laissait partir e-mails et téléphones en clair.
   */
  tool_calls?: AppelOutilBrut[];
  /** Sur un message `tool` : l'appel auquel ce résultat répond. */
  tool_call_id?: string;
  /** Sur un message `tool` : le nom de l'outil, exigé par Mistral. */
  name?: string;
}

export interface AppelOutilBrut {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/**
 * Un outil, tel qu'il est décrit AU MODÈLE.
 *
 * Volontairement réduit à ce que le fournisseur comprend : ni portée, ni libellé
 * français, ni fonction d'exécution. Ce qui décide de ce qu'un outil a le droit
 * de faire vit dans le registre, hors de portée de ce que le modèle voit.
 */
export interface OutilDeclare {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export class LlmEgressError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "LlmEgressError";
    this.retryable = retryable;
  }
}

/**
 * Levée quand une PII subsiste après masquage. Ne contient JAMAIS la valeur
 * détectée — seulement sa nature et sa position.
 */
export class PiiLeakBlockedError extends Error {
  readonly kinds: string[];
  constructor(kinds: string[]) {
    super(
      `Envoi bloqué : ${kinds.length} donnée(s) personnelle(s) non masquée(s) détectée(s) (${[...new Set(kinds)].join(", ")}).`,
    );
    this.name = "PiiLeakBlockedError";
    this.kinds = kinds;
  }
}

export interface LlmCallParams {
  /**
   * Modèle souhaité. PRÉFÉRENCE, pas contrainte : s'il est saturé ou refusé, le
   * régulateur bascule sur le suivant de son niveau, puis des niveaux inférieurs.
   *
   * ⚠️  Le laisser vide est le cas normal désormais. Le nommer n'a de sens que
   *     pour un appelant qui a une raison de le figer — et même alors, la
   *     bascule reste active : un modèle nommé mais indisponible ne doit pas
   *     faire échouer une demande que le catalogue sait servir.
   */
  model?: string;
  /**
   * Le niveau d'exigence. C'est ce que les appelants devraient renseigner.
   *
   * `faible` : classer, extraire, router, reformuler.
   * `moyen`  : le travail courant, les outils, les réponses de fond.
   * `fort`   : raisonnement, rédaction longue, analyse.
   */
  niveau?: NiveauIA;
  messages: LlmMessage[];
  temperature?: number;
  timeoutMs?: number;
  /**
   * Bouclier à utiliser. Fourni par l'appelant pour qu'il puisse ensuite
   * démasquer la réponse avec la même table.
   */
  shield: PiiShield;
  /** Étiquette de la fonctionnalité appelante, pour la journalisation. */
  feature: string;
  /**
   * Exiger un objet JSON en réponse.
   *
   * ⚠️  OPTIONNEL, et surtout pas un défaut. Ce point de sortie est partagé par
   *     les copilotes et l'onboarding, qui rendent du texte libre : l'imposer
   *     à tous casserait leurs réponses. Seuls les appels dont la sortie est un
   *     schéma — l'analyse d'une session — le demandent.
   */
  json?: boolean;
  /**
   * Les outils mis à disposition du modèle, s'il y en a.
   *
   * ⚠️  Absent par défaut, et pas seulement par prudence : déclarer des outils
   *     change la façon dont le modèle répond, y compris quand il n'en appelle
   *     aucun. Les copilotes et l'onboarding rendent du texte libre et n'en
   *     veulent pas.
   */
  tools?: OutilDeclare[];
  /**
   * « none » : les outils restent déclarés — l'historique en porte les appels —
   * mais le modèle ne peut plus en appeler. Sert à lui faire CONCLURE quand il
   * s'acharne sur des appels qui échouent.
   */
  choixOutil?: "auto" | "none";
  /**
   * À qui imputer le coût de cet appel.
   *
   * Obligatoire, et non optionnel : un appel sans imputation serait une dépense
   * qui n'apparaîtrait dans aucune marge. Le rendre facultatif garantirait qu'on
   * l'oublie un jour, et le trou serait invisible.
   */
  tenantId: string;
  userId: string | null;
}

/** Le décompte que le fournisseur rend avec sa réponse. */
export interface UsageDuFournisseur {
  prompt_tokens?: number;
  completion_tokens?: number;
  /** La part de l'entrée servie depuis son cache — voir `jetonsEnCache`. */
  prompt_tokens_details?: { cached_tokens?: number } | null;
}

/**
 * Les jetons d'entrée que le fournisseur a servis depuis son cache.
 *
 * Il les facture à 10 % du prix d'entrée et les compte DANS `prompt_tokens`
 * (sa documentation, « Prompt caching »). Ce champ n'était pas lu : toute
 * l'entrée était comptée au prix plein (rapprochement du 13/10/2026).
 *
 * Zéro pour tout ce qui n'est pas un nombre positif : un décompte mal formé ne
 * doit pas offrir de remise.
 */
export function jetonsEnCache(usage: UsageDuFournisseur | null | undefined): number {
  const n = usage?.prompt_tokens_details?.cached_tokens;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Le texte d'un morceau de réponse du modèle.
 *
 * Mistral l'envoie en chaîne — ou, selon le modèle et la réponse, en LISTE de
 * morceaux typés : `{type: "text", text}`, mais aussi `thinking` ou `reference`
 * (sa documentation, « content chunks »). Ajouter cette liste à une chaîne
 * écrivait « [object Object],[object Object] » au milieu de la réponse :
 * relevé le 14/10/2026 dans une vraie réponse de l'assistant du CRM.
 *
 * Seul le texte est gardé : une réflexion ou une référence n'est pas une
 * réponse à montrer.
 */
export function texteDuMorceau(contenu: unknown): string {
  if (typeof contenu === "string") return contenu;
  if (!Array.isArray(contenu)) return "";
  return contenu
    .map((m) => {
      const morceau = m as { type?: unknown; text?: unknown } | null;
      return morceau && morceau.type === "text" && typeof morceau.text === "string" ? morceau.text : "";
    })
    .join("");
}

export interface LlmCallResult {
  /** Contenu brut renvoyé par le modèle : encore MASQUÉ. */
  maskedContent: string;
  model: string;
  /** Jetons facturés par le fournisseur. Zéro s'il ne les a pas renvoyés. */
  promptTokens: number;
  completionTokens: number;
  /**
   * Les outils demandés par le modèle. Vide s'il n'en a demandé aucun — ce qui
   * est le signal, pour une boucle d'agent, qu'il a fini.
   *
   * ⚠️  Les arguments sont MASQUÉS, comme tout le reste de sa sortie. Les passer
   *     tels quels à un outil enverrait `__PII_EMAIL_1__` comme destinataire
   *     réel d'un e-mail. Ils doivent être démasqués avec le même bouclier.
   */
  toolCalls: AppelOutilBrut[];
}

/**
 * Masque, vérifie, envoie.
 *
 * La réponse est renvoyée telle quelle (donc masquée) : c'est à l'appelant de la
 * démasquer avec son bouclier, au moment de la restituer à l'utilisateur. Cette
 * séparation est volontaire — elle rend visible l'endroit où les PII réapparaissent.
 */
/**
 * Même appel, mais rendu MORCEAU PAR MORCEAU.
 *
 * ── Ce qui est partagé avec `callLlm`, et ce qui ne l'est pas ───────────────
 *
 * Le masquage, la vérification avant envoi et le blocage en cas de PII
 * résiduelle sont IDENTIQUES : ce sont eux qui rendent la sortie réseau sûre, et
 * les dupliquer en version relâchée reviendrait à ouvrir une seconde porte sans
 * serrure. Ils sont donc appelés par la même fonction préparatoire.
 *
 * Ce qui change : la réponse arrive en flux, donc le DÉMASQUAGE ne peut plus se
 * faire d'un coup. Il appartient à l'appelant, qui doit passer chaque morceau
 * par `DemasqueurEnFlux` — un jeton coupé en deux ne se retrouve pas autrement.
 *
 * ⚠️  Les morceaux rendus ici sont MASQUÉS. Les afficher tels quels montrerait
 *     `__PII_EMAIL_1__` à l'utilisateur.
 */
export async function* callLlmStream(
  params: LlmCallParams,
): AsyncGenerator<string, LlmCallResult, void> {
  const { apiKey, masked } = await preparerAppel(params);

  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  const { response, modele, timer } = await appelerAvecBascule(
    params,
    apiKey,
    (m) => ({
      model: m,
      messages: masked,
      temperature: params.temperature ?? 0.2,
      ...(params.json ? { response_format: { type: "json_object" } } : {}),
      ...(params.tools?.length ? { tools: params.tools, tool_choice: params.choixOutil ?? "auto" } : {}),
      stream: true,
    }),
    timeoutMs,
  );

  if (!response.body) {
    clearTimeout(timer);
    throw new LlmEgressError("Le fournisseur a répondu sans corps.", true);
  }

  let contenu = "";
  let promptTokens = 0;
  let completionTokens = 0;
  let cachedTokens = 0;

  // ⚠️  Un appel d'outil arrive EN MORCEAUX, comme le texte : le nom d'abord,
  //     puis les arguments quelques événements plus tard, souvent caractère par
  //     caractère. Les traiter au fil de l'eau donnerait un JSON tronqué. On les
  //     accumule par `index` — le seul champ toujours présent, l'`id` n'étant
  //     envoyé que sur le premier morceau de chaque appel.
  const enCours = new Map<number, { id: string; nom: string; args: string }>();

  const lecteur = response.body.getReader();
  /** Vrai une fois le flux lu jusqu'au bout. */
  let termine = false;

  try {
    const decodeur = new TextDecoder();
    let tampon = "";

    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      tampon += decodeur.decode(value, { stream: true });

      // Le protocole est du SSE : des lignes `data: {...}`, séparées par une
      // ligne vide. On ne traite que les lignes ENTIÈRES — une ligne coupée en
      // deux paquets TCP est un JSON invalide.
      const lignes = tampon.split("\n");
      tampon = lignes.pop() ?? "";

      for (const ligne of lignes) {
        const l = ligne.trim();
        if (!l.startsWith("data:")) continue;
        const charge = l.slice(5).trim();
        if (charge === "[DONE]") continue;
        try {
          const evenement = JSON.parse(charge) as {
            choices?: Array<{
              delta?: {
                content?: unknown;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
            usage?: UsageDuFournisseur;
          };
          if (evenement.usage) {
            promptTokens = evenement.usage.prompt_tokens ?? promptTokens;
            completionTokens = evenement.usage.completion_tokens ?? completionTokens;
            cachedTokens = jetonsEnCache(evenement.usage) || cachedTokens;
          }
          const bout = texteDuMorceau(evenement.choices?.[0]?.delta?.content);
          if (bout) {
            contenu += bout;
            yield bout;
          }
          for (const [rang, appel] of (
            evenement.choices?.[0]?.delta?.tool_calls ?? []
          ).entries()) {
            const i = appel.index ?? rang;
            const acc = enCours.get(i) ?? { id: "", nom: "", args: "" };
            if (appel.id) acc.id = appel.id;
            if (appel.function?.name) acc.nom = appel.function.name;
            if (appel.function?.arguments) acc.args += appel.function.arguments;
            enCours.set(i, acc);
          }
        } catch {
          // Un événement illisible ne doit pas interrompre le flux : le reste
          // de la réponse vaut mieux qu'une erreur sur un fragment.
        }
      }
    }
    termine = true;
  } finally {
    clearTimeout(timer);

    // ── Le lecteur du flux est parti avant la fin ───────────────────────────
    //
    // ⚠️  Quand l'appelant referme ce générateur — l'onglet s'est fermé — le
    //     code qui suit la boucle ne s'exécute jamais. Deux conséquences, toutes
    //     deux silencieuses (relevées le 30/09/2026) :
    //
    //       • la connexion restait ouverte jusqu'au délai, et le fournisseur
    //         continuait de produire — donc de nous facturer — une réponse que
    //         personne ne lisait ;
    //       • la dépense n'était inscrite nulle part : ni au régulateur, ni au
    //         journal des coûts.
    //
    //     On coupe donc la lecture, et on inscrit ce qui a été consommé. Le
    //     fournisseur n'envoie son décompte qu'au dernier événement : à défaut,
    //     on l'ESTIME — une estimation au journal vaut mieux qu'une absence.
    if (!termine) {
      void lecteur.cancel().catch(() => {});
      const estimePrompt = promptTokens || estimerJetons(JSON.stringify(masked));
      const estimeReponse = completionTokens || estimerJetons(contenu);
      noterUsageReel(modele, estimePrompt + estimeReponse);
      void recordLlmUsage({
        tenantId: params.tenantId,
        userId: params.userId,
        feature: params.feature,
        provider: "mistral",
        model: modele,
        promptTokens: estimePrompt,
        completionTokens: estimeReponse,
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  // L'ardoise du régulateur portait une ESTIMATION ; on la remplace par la
  // mesure du fournisseur. Sans cela, une longue conversation consomme bien plus
  // que ce que le régulateur croit, et le modèle sature malgré lui.
  noterUsageReel(modele, promptTokens + completionTokens);

  void recordLlmUsage({
    tenantId: params.tenantId,
    userId: params.userId,
    feature: params.feature,
    provider: "mistral",
    model: modele,
    promptTokens,
    completionTokens,
    cachedTokens,
    latencyMs: Date.now() - startedAt,
  });

  return {
    maskedContent: contenu,
    model: modele,
    promptTokens,
    completionTokens,
    // Un appel sans nom n'est pas exécutable : le morceau qui le portait s'est
    // perdu. Mieux vaut l'écarter que d'appeler un outil au hasard.
    toolCalls: [...enCours.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, a]) => a.nom)
      .map(([i, a]) => ({
        id: a.id || `appel_${i}`,
        type: "function" as const,
        function: { name: a.nom, arguments: a.args || "{}" },
      })),
  };
}

/**
 * Masquage et contrôle avant envoi, communs aux deux formes d'appel.
 *
 * Extrait pour que le chemin en flux ne puisse pas diverger du chemin normal :
 * c'est ici que se joue la seule garantie qui compte — aucune donnée
 * personnelle ne sort sans avoir été masquée.
 */
async function preparerAppel(
  params: LlmCallParams,
): Promise<{ apiKey: string; masked: LlmMessage[] }> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) {
    throw new LlmEgressError("MISTRAL_API_KEY absente : aucun appel possible.", false);
  }

  // 1 — Masquage de TOUS les messages, sans exception. Le bouclier étant à état,
  //     une même valeur reçoit le même jeton d'un message à l'autre.
  const masked = params.shield.maskMessages(params.messages);

  // 2 — Vérification avant envoi. C'est le filet : si un chemin a introduit une
  //     PII sans passer par le bouclier, on la détecte ICI, avant la sortie.
  const findings = masked.flatMap((m) => [
    ...findResidualPii(m.content),
    // Les arguments d'outil aussi : c'est par eux que la fuite passait.
    ...(m.tool_calls ?? []).flatMap((a) => findResidualPii(a.function.arguments)),
  ]);
  if (findings.length > 0) {
    const kinds = findings.map((f) => f.kind);
    console.error(
      `[llm-egress] ENVOI BLOQUÉ (${params.feature}) : ${findings.length} PII résiduelle(s) ` +
        `de type ${[...new Set(kinds)].join(", ")}. Le masquage a été contourné en amont.`,
    );
    throw new PiiLeakBlockedError(kinds);
  }

  return { apiKey, masked };
}

/**
 * Ce modèle répond-il VRAIMENT, sur cette clé ?
 *
 * ── Pourquoi un appel, et pas la liste des modèles ─────────────────────────
 *
 * `/v1/models` et la page de quotas affichent des modèles que l'abonnement
 * refuse à l'appel (403). Seul un appel prouve qu'un modèle est servi.
 *
 * L'appel est minimal — un mot, un jeton de réponse — et ne porte AUCUNE donnée
 * de client : c'est pour cela qu'il ne passe pas par le bouclier. Un refus met
 * le modèle de côté dans le régulateur, comme n'importe quel refus.
 *
 * Rend le statut HTTP ; 0 si le fournisseur est injoignable.
 */
export async function sonderModele(modele: string): Promise<number> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) return 0;
  try {
    const reponse = await fetch(MISTRAL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: modele,
        messages: [{ role: "user", content: "ok" }],
        max_tokens: 1,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!reponse.ok) {
      let motif = `HTTP ${reponse.status}`;
      try {
        const detail = (await reponse.json()) as { message?: string };
        if (detail?.message) motif = detail.message;
      } catch {
        /* corps illisible : le statut suffit */
      }
      ecarter(modele, reponse.status, motif, quotaNul(reponse));
    } else {
      apprendreLimites(modele, limitesAnnoncees(reponse));
      // Le corps n'est pas lu : on le libère pour ne pas garder la connexion.
      void reponse.body?.cancel().catch(() => {});
    }
    return reponse.status;
  } catch {
    return 0;
  }
}

export async function callLlm(params: LlmCallParams): Promise<LlmCallResult> {
  const { apiKey, masked } = await preparerAppel(params);

  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  const { response, modele, timer } = await appelerAvecBascule(
    params,
    apiKey,
    (m) => ({
      model: m,
      messages: masked,
      temperature: params.temperature ?? 0.2,
      ...(params.json ? { response_format: { type: "json_object" } } : {}),
    }),
    timeoutMs,
  );
  clearTimeout(timer);

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: UsageDuFournisseur;
  };

  const maskedContent = texteDuMorceau(data.choices?.[0]?.message?.content);

  // ── Comptage de la dépense ────────────────────────────────────────────────
  //
  // `usage` est renvoyé par le fournisseur et était jusqu'ici ignoré. C'est
  // pourtant la SEULE mesure de ce que l'appel nous coûte : les crédits débités
  // au client n'en disent rien, deux requêtes au même tarif pouvant différer
  // d'un ordre de grandeur selon la longueur du contexte.
  //
  // Volontairement sans `await` : la réponse du modèle est déjà là, et faire
  // attendre l'utilisateur une écriture comptable serait un mauvais échange.
  // `recordLlmUsage` n'échoue jamais vers l'extérieur — il journalise.
  const promptTokens = data.usage?.prompt_tokens ?? 0;
  const completionTokens = data.usage?.completion_tokens ?? 0;
  const cachedTokens = jetonsEnCache(data.usage);

  // L'ardoise du régulateur portait une ESTIMATION ; on la remplace par la
  // mesure du fournisseur. Sans cela, une longue conversation consomme bien plus
  // que ce que le régulateur croit, et le modèle sature malgré lui.
  noterUsageReel(modele, promptTokens + completionTokens);

  void recordLlmUsage({
    tenantId: params.tenantId,
    userId: params.userId,
    feature: params.feature,
    provider: "mistral",
    model: modele,
    promptTokens,
    completionTokens,
    cachedTokens,
    latencyMs: Date.now() - startedAt,
  });

  if (params.shield.size > 0) {
    // On journalise le NOMBRE de valeurs masquées, jamais les valeurs.
    console.info(
      `[llm-egress] ${params.feature} — ${params.shield.size} donnée(s) personnelle(s) masquée(s) à la sortie.`,
    );
  }

  // `callLlm` ne déclare pas d'outils : la boucle de l'atelier passe par la
  // forme en flux, pour que la trace apparaisse pendant le travail et non après.
  return { maskedContent, model: modele, promptTokens, completionTokens, toolCalls: [] };
}
