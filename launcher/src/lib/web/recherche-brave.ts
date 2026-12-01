import "server-only";

import { coutRecherches } from "@/config/llm-pricing";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { reserverRecherche } from "@/lib/web/bride-recherche";
import type { ImputationRecherche } from "@/lib/web/recherche-mistral";
import type { WebSearchResult } from "@/lib/web-search";

/**
 * Le dernier secours de la recherche web, en DIRECT : l'API de Brave Search.
 *
 * ── Pourquoi elle remplace le connecteur de Mistral ─────────────────────────
 *
 * Décidé par le propriétaire le 16/10/2026 (« passe à Brave »). Le connecteur
 * de Mistral exécute la recherche… chez Brave (relevé le 15/10 : ses
 * références pointent sur `imgs.search.brave.com`), et facture 30 $ les 1 000
 * appels, plus les jetons d'un modèle dont on JETTE le texte. En direct, ce
 * sont les mêmes résultats pour environ 5 $ les 1 000, sans modèle au milieu,
 * en une seconde au lieu de six.
 *
 * ── Ce qui ne change pas ─────────────────────────────────────────────────────
 *
 * La place (seulement quand les trois chemins gratuits ont refusé), la bride
 * (`lib/web/bride-recherche.ts`), l'imputation obligatoire, et ce qu'on garde :
 * un titre, une adresse, l'extrait écrit par le MOTEUR. Nos lecteurs vont lire
 * les pages eux-mêmes.
 *
 * Forme relevée dans la documentation de Brave le 16/10/2026 : `GET
 * https://api.search.brave.com/res/v1/web/search`, clé dans l'en-tête
 * `X-Subscription-Token`, résultats dans `web.results[]` (`title`, `url`,
 * `description`), 20 au plus par page.
 *
 * ⚠️  JAMAIS VUE SUR UNE VRAIE CLÉ : le compte Brave est à créer par le
 *     propriétaire, qui pose lui-même `BRAVE_SEARCH_API_KEY` sur le serveur.
 *     Sans cette clé, rien ne part, et le connecteur de Mistral reste le
 *     secours s'il est ouvert.
 */

const ADRESSE = "https://api.search.brave.com/res/v1/web/search";
/** Une recherche directe répond en une seconde ; au-delà de dix, elle est en panne. */
const DELAI_MS = 10_000;
const MAX_RESULTATS = 12;

/** La clé posée sur le serveur — ou `null` : alors ce secours n'existe pas. */
export function cleBrave(): string | null {
  const cle = (process.env.BRAVE_SEARCH_API_KEY ?? "").trim();
  return cle ? cle : null;
}

/** Retire les balises de l'extrait (Brave met les mots trouvés en `<strong>`) et les entités courantes. */
function texteSimple(brut: string): string {
  return brut
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Les résultats d'une réponse de Brave, dans la forme commune. PUR, éprouvé
 * par `tests/recherche-brave.test.mts`.
 *
 * Seules les adresses en `http(s)` passent, sans doublon : une adresse d'un
 * autre schéma n'a rien à faire dans ce que nos lecteurs vont ouvrir.
 */
export function resultatsDeBrave(corps: unknown): WebSearchResult[] {
  const resultats = (corps as { web?: { results?: unknown } } | null)?.web?.results;
  if (!Array.isArray(resultats)) return [];
  const vues = new Set<string>();
  const sortie: WebSearchResult[] = [];
  for (const r of resultats) {
    const x = (r ?? {}) as Record<string, unknown>;
    const url = typeof x.url === "string" ? x.url.trim() : "";
    if (!/^https?:\/\//i.test(url) || vues.has(url)) continue;
    vues.add(url);
    sortie.push({
      title: texteSimple(typeof x.title === "string" ? x.title : "") || url,
      snippet: texteSimple(typeof x.description === "string" ? x.description : ""),
      url,
    });
    if (sortie.length === MAX_RESULTATS) break;
  }
  return sortie;
}

export async function chercherParBrave(
  requete: string,
  imputation: ImputationRecherche,
): Promise<{ repondu: boolean; resultats: WebSearchResult[] }> {
  const cle = cleBrave();
  if (!cle) return { repondu: false, resultats: [] };

  const debut = Date.now();
  if (!reserverRecherche(imputation, debut)) {
    console.info("[recherche-brave] bridé : une recherche payante par personne toutes les cinq minutes, et un plafond par jour.");
    return { repondu: false, resultats: [] };
  }

  const parametres = new URLSearchParams({
    q: requete.slice(0, 400),
    count: "20",
    country: "FR",
    search_lang: "fr",
    safesearch: "moderate",
  });
  try {
    const reponse = await fetch(`${ADRESSE}?${parametres.toString()}`, {
      headers: { "X-Subscription-Token": cle, Accept: "application/json" },
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!reponse.ok) {
      // Le motif seulement : ni la requête (elle porte un métier, une ville), ni la clé.
      console.warn(`[recherche-brave] refus HTTP ${reponse.status} — le secours ne répond pas.`);
      return { repondu: false, resultats: [] };
    }
    const corps = await reponse.json().catch(() => null);

    // ⚠️  Compté AVANT de rendre, et même si la recherche n'a rien trouvé :
    //     l'appel est payé.
    await recordServiceUsage({
      tenantId: imputation.tenantId,
      userId: imputation.userId,
      feature: "recherche-web",
      provider: "brave",
      model: "brave-web-search",
      cost: coutRecherches("brave-web-search", 1),
      latencyMs: Date.now() - debut,
    });
    return { repondu: true, resultats: resultatsDeBrave(corps) };
  } catch (err) {
    const expire = err instanceof Error && err.name === "TimeoutError";
    console.warn(`[recherche-brave] ${expire ? "délai dépassé" : "injoignable"} après ${Date.now() - debut} ms.`);
    return { repondu: false, resultats: [] };
  }
}
