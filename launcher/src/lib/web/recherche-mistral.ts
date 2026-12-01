import "server-only";

import { coutRecherches } from "@/config/llm-pricing";
import { recordLlmUsage, recordServiceUsage } from "@/lib/llm/usage-recorder";
import { reserverRecherche } from "@/lib/web/bride-recherche";
import type { WebSearchResult } from "@/lib/web-search";

/**
 * Le DERNIER secours de la recherche web : le connecteur de Mistral.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI, ET À QUELLE PLACE EXACTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demandé par le propriétaire le 15/10/2026 (« mets la recherche web de Mistral
 * quand l'outil libre n'a plus de limite d'utilisation »), après avoir vu dans
 * sa console que ce connecteur ne lui était pas facturé.
 *
 * Le maillon faible est connu depuis le 04/10 : les moteurs gratuits ferment la
 * porte après quelques requêtes, pour TOUT le serveur et pendant une heure.
 * SearXNG (14/10) a réglé l'essentiel, mais quand il tombe — ou que ses quatre
 * moteurs refusent ensemble — il ne reste rien, et l'assistant doit répondre
 * « le moteur ne répond pas ».
 *
 * Ce module ne part donc QUE dans ce cas : `interrogerLesMoteurs` a constaté le
 * refus des trois chemins gratuits. En régime normal, il ne coûte rien parce
 * qu'il ne part pas.
 *
 * ── Ce que la mesure du 15/10 a appris (et qui ne se devinait pas) ──────────
 *
 *   • ⚠️  **Ministral REFUSE les connecteurs** : `HTTP 400 — "Model
 *     ministral-14b-latest currently does not support builtin connectors"`
 *     (code 3004). Il faut un modèle qui les porte, donc plus cher : le coût
 *     réel est de 0,3 à 0,5 centime d'euro par recherche (≈ 775 jetons
 *     d'entrée, 250 à 500 de sortie), et non les 0,06 centime qu'un calcul sur
 *     Ministral laissait croire.
 *     ⚠️  16/10/2026 : ce n'est que le prix des JETONS. L'appel au connecteur
 *     est facturé en plus, 30 $ les 1 000 — près de 3 centimes la recherche en
 *     tout. D'où la bride, plus bas.
 *   • **6 à 7 secondes** par recherche, contre 1 à 2 pour SearXNG. Acceptable
 *     pour un dernier secours ; c'est pourquoi le délai ci-dessous est large.
 *   • **La qualité tient** sur des requêtes locales françaises : la presse de
 *     Bayeux avec son adresse de rue, `annuaire-entreprises.data.gouv.fr`,
 *     Kompass, une fiche sectorielle de Bayeux Intercom en PDF.
 *   • ⚠️  **LE TEXTE DU MODÈLE EST JETÉ, et ce n'est pas un gâchis.** Sur les
 *     trois essais il affirmait des faits qu'aucune référence ne portait — une
 *     adresse e-mail de serrurier, une année de création. On ne garde donc que
 *     les `tool_reference` (titre + URL) : ce sont des pages réelles, que NOS
 *     lecteurs (`lib/web/acces.ts`, `lib/web/page.ts`) iront lire eux-mêmes.
 *     C'est la règle de la maison — aucune donnée que personne n'a lue.
 *   • **Les références portent une `description`** — un vrai extrait, écrit
 *     par le MOTEUR et non par le modèle : on le garde (MarketSeek et
 *     l'orchestrateur s'en servent pour juger de la pertinence). Champs exacts
 *     relevés : `type, tool, title, url, favicon, description`.
 *   • ⚠️  **Derrière Mistral, c'est BRAVE SEARCH** : les `favicon` des
 *     références pointent sur `imgs.search.brave.com`. La requête a donc deux
 *     destinataires, Mistral et Brave — c'est ce que la phrase de
 *     confidentialité devra dire, et c'est pourquoi elle doit être validée
 *     avant d'allumer le drapeau.
 *   • ⚠️  **L'usage sépare `connector_tokens` des jetons du modèle** : 5 465
 *     contre 776 d'entrée et 340 de sortie sur la même recherche. Seuls les
 *     seconds sont facturés aujourd'hui (le connecteur est « non facturable »
 *     dans sa console) ; ce sont donc eux qui sont enregistrés. Si Mistral se
 *     met à facturer les premiers, le coût d'une recherche passera d'environ
 *     0,35 à près de 1,2 centime : les journaliser permet de le voir venir.
 *
 * ── Ce qui reste à décider par Matthias, et qui tient ce module éteint ──────
 *
 * ⚠️  La phrase de confidentialité publiée nomme « quatre moteurs : Google,
 *     Bing, DuckDuckGo et Yahoo » — validée par lui le 14/10. Envoyer la
 *     requête à Mistral ajoute un destinataire. Le drapeau
 *     `RECHERCHE_MISTRAL=1` est donc le seul interrupteur : tant qu'il n'est
 *     pas posé sur le serveur, rien ne part, et la phrase n'a pas à changer.
 */

/**
 * Le modèle qui porte le connecteur. ⚠️ Ne pas « économiser » en passant à
 * Ministral : mesuré, il refuse (400, code 3004).
 */
const MODELE = "mistral-medium-latest";

/** Six à sept secondes mesurées ; large, parce que c'est un dernier recours. */
const DELAI_MS = 25_000;

/** Au-delà, ce n'est plus une liste de résultats mais un dépotoir. */
const MAX_REFERENCES = 12;

/**
 * Retire les balises et resserre les espaces.
 *
 * ⚠️  Volontairement local, et non `decodeHTMLEntities` de `web-search.ts` :
 *     ce module-ci est importé PAR celui-là, et aller y chercher une fonction
 *     créerait un cycle entre les deux. Trois lignes dupliquées valent mieux.
 */
function texteSimple(brut: string): string {
  return brut.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

/** Posé sur le serveur le jour où la phrase de confidentialité est publiée. */
export function rechercheMistralOuverte(): boolean {
  return (process.env.RECHERCHE_MISTRAL ?? "").trim() === "1";
}

/** À qui imputer la dépense. Sans elle, le secours ne part pas (voir plus bas). */
export interface ImputationRecherche {
  tenantId: string;
  userId: string | null;
}

/**
 * Les pages citées par le connecteur, et rien d'autre.
 *
 * Pure, et exportée pour être éprouvée sur une VRAIE réponse relevée le
 * 15/10/2026 (`tests/recherche-mistral.test.mts`).
 *
 * La réponse de l'API Conversations est un tableau d'`outputs` ; seul celui de
 * type `message.output` porte un `content`, lui-même une liste de morceaux
 * `text` (le discours du modèle) ou `tool_reference` (une page). On ne lit que
 * les seconds.
 */
export function referencesDeLaReponse(corps: unknown): WebSearchResult[] {
  const sorties = (corps as { outputs?: unknown })?.outputs;
  if (!Array.isArray(sorties)) return [];

  const vues = new Set<string>();
  const resultats: WebSearchResult[] = [];

  for (const sortie of sorties) {
    const contenu = (sortie as { content?: unknown })?.content;
    if (!Array.isArray(contenu)) continue;
    for (const morceau of contenu) {
      const m = morceau as { type?: unknown; url?: unknown; title?: unknown; description?: unknown };
      if (m?.type !== "tool_reference") continue;
      const url = typeof m.url === "string" ? m.url.trim() : "";
      if (!/^https?:\/\//i.test(url)) continue;

      // Même déduplication que la fusion des moteurs gratuits : l'ancre et la
      // barre finale ne font pas deux pages.
      const cle = url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
      if (vues.has(cle)) continue;
      vues.add(cle);

      resultats.push({
        title: texteSimple(typeof m.title === "string" ? m.title : ""),
        // L'extrait du MOTEUR, pas une phrase du modèle. Il arrive avec des
        // balises (`<strong>` autour des mots de la requête) : nettoyées.
        snippet: texteSimple(typeof m.description === "string" ? m.description : ""),
        url,
      });
      if (resultats.length >= MAX_REFERENCES) return resultats;
    }
  }

  return resultats;
}

/**
 * Cherche par le connecteur de Mistral.
 *
 * `repondu` suit la convention des autres moteurs : faux quand on n'a pas pu
 * savoir (clé absente, refus, panne). Une liste vide avec `repondu: true` est
 * une vraie réponse — « rien trouvé ».
 */
export async function chercherParMistral(
  requete: string,
  imputation: ImputationRecherche,
): Promise<{ repondu: boolean; resultats: WebSearchResult[] }> {
  if (!rechercheMistralOuverte()) return { repondu: false, resultats: [] };

  const cle = process.env.MISTRAL_API_KEY;
  if (!cle) {
    console.warn("[recherche-mistral] MISTRAL_API_KEY absente : secours impossible.");
    return { repondu: false, resultats: [] };
  }

  const debut = Date.now();
  if (!reserverRecherche(imputation, debut)) {
    console.info("[recherche-mistral] bridé : une recherche payante par personne toutes les cinq minutes, et un plafond par jour.");
    return { repondu: false, resultats: [] };
  }
  try {
    const reponse = await fetch("https://api.mistral.ai/v1/conversations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cle}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: MODELE,
        tools: [{ type: "web_search" }],
        inputs: requete,
        // ⚠️  Rien n'est gardé chez Mistral. Une requête de prospection porte le
        //     métier et la ville d'un client : elle n'a pas à rester sur un
        //     serveur tiers après avoir servi.
        store: false,
        completion_args: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(DELAI_MS),
    });

    const corps = (await reponse.json().catch(() => null)) as
      | {
          outputs?: unknown;
          usage?: { prompt_tokens?: number; completion_tokens?: number; connector_tokens?: number };
        }
      | null;

    if (!reponse.ok) {
      console.warn(`[recherche-mistral] refus HTTP ${reponse.status} — le secours ne répond pas.`);
      return { repondu: false, resultats: [] };
    }

    // ⚠️  Le coût est enregistré AVANT de rendre, et même si la recherche n'a
    //     rien trouvé : l'appel a été payé. Sans cette ligne, l'écran « qui
    //     consomme » et le coût de l'IA de /admin ignoreraient la dépense —
    //     c'est exactement le défaut qui avait été corrigé pour l'audio.
    const latence = Date.now() - debut;
    const duConnecteur = Number(corps?.usage?.connector_tokens ?? 0);
    if (duConnecteur > 0) {
      console.info(
        `[recherche-mistral] ${duConnecteur} jetons de connecteur ` +
          `pour ${corps?.usage?.prompt_tokens ?? 0} d'entrée et ${corps?.usage?.completion_tokens ?? 0} de sortie.`,
      );
    }
    // L'appel lui-même, facturé à part des jetons : c'est l'essentiel du prix.
    await recordServiceUsage({
      tenantId: imputation.tenantId,
      userId: imputation.userId,
      feature: "recherche-web",
      provider: "mistral",
      model: "mistral-web-search",
      cost: coutRecherches("mistral-web-search", 1),
      latencyMs: latence,
    });
    await recordLlmUsage({
      tenantId: imputation.tenantId,
      userId: imputation.userId,
      feature: "recherche-web",
      provider: "mistral",
      model: MODELE,
      promptTokens: Number(corps?.usage?.prompt_tokens ?? 0),
      completionTokens: Number(corps?.usage?.completion_tokens ?? 0),
      latencyMs: latence,
    });

    return { repondu: true, resultats: referencesDeLaReponse(corps) };
  } catch (err) {
    const expire = err instanceof Error && err.name === "TimeoutError";
    console.warn(`[recherche-mistral] ${expire ? "délai dépassé" : "injoignable"} après ${Date.now() - debut} ms.`);
    return { repondu: false, resultats: [] };
  }
}
