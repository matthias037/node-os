import { invokeAgenticSeek } from "./agentic-seek-bridge";
import { chercherParBrave, cleBrave } from "@/lib/web/recherche-brave";
import { chercherParMistral, type ImputationRecherche } from "@/lib/web/recherche-mistral";

export interface WebSearchResult {
  title: string;
  snippet: string;
  url: string;
}

function decodeHTMLEntities(text: string): string {
  if (!text) return "";
  return text
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&eacute;/g, "é")
    .replace(/&egrave;/g, "è")
    .replace(/&ecirc;/g, "ê")
    .replace(/&agrave;/g, "à")
    .replace(/&acirc;/g, "â")
    .replace(/&icirc;/g, "î")
    .replace(/&ocirc;/g, "ô")
    .replace(/&ugrave;/g, "ù")
    .replace(/&ucirc;/g, "û")
    .replace(/&ccedil;/g, "ç")
    .replace(/&euro;/g, "€")
    .replace(/&minus;/g, "−")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extracts clean core search keywords / entity name from long user prompts */
export function extractSearchKeywords(prompt: string): string {
  const p = prompt.trim();

  // Match "entreprise XYZ" or "société XYZ"
  const entMatch = p.match(/(?:entreprise|société|societe)\s+([A-Z0-9\s-]+(?:\s+[A-Za-z0-9-]+)?)/i);
  if (entMatch && entMatch[1]) {
    const name = entMatch[1].replace(/pour|avec|sur|dans|les|des|par|selon/gi, "").trim();
    if (name.length >= 2) return `entreprise ${name}`;
  }

  // Match "sur XYZ" or "de XYZ"
  const surMatch = p.match(/(?:sur|de|concernant)\s+([A-Z0-9\s-]+)/i);
  if (surMatch && surMatch[1]) {
    const name = surMatch[1].replace(/pour|avec|les|des|par|selon/gi, "").trim();
    if (name.length >= 2) return name;
  }

  // Strip prompt prefixes
  const cleaned = p
    .replace(/^fais[- ]moi\s+(un|une)?\s*(comparatif|synthèse|tableau|recherche)?.*?colonnes\s*:?/gi, "")
    .replace(/^(donne|peux-tu|souhaite|veuillez)[^:]*:\s*/gi, "")
    .replace(/fais-moi\s+un\s+comparatif\s+détaillé\s+sous\s+forme\s+de\s+tableau/gi, "")
    .trim();

  return cleaned.length > 3 ? cleaned : p;
}

/** Determines whether a prompt should trigger a live web search */
export function shouldPerformWebSearch(prompt: string): boolean {
  const p = prompt.trim().toLowerCase();
  if (!p) return false;

  const isConversationalGreeting =
    /^(salut|bonjour|hello|coucou|bonsoir|merci|yo|hi|ça va|ca va|comment ça va|comment ca va|comment vas[- ]tu|comment allez[- ]vous)(\s+(comment\s+)?(ça\s+va|ca\s+va|et\s+toi|vas[- ]tu|allez[- ]vous)?)?[\s.!?]*$/i.test(
      p
    );

  if (isConversationalGreeting) {
    return false;
  }

  return true;
}

/** Deep crawl target company domain AND subpages (/contact, /mentions-legales, /a-propos) */
async function deepCrawlPageDetails(targetUrl: string): Promise<string> {
  try {
    const urlObj = new URL(targetUrl);
    const baseUrl = urlObj.origin;

    // Common contact & legal subpages for any company site
    const pathsToCrawl = [
      urlObj.pathname !== "/" ? urlObj.pathname : "",
      "/contact",
      "/contact.html",
      "/contact.php",
      "/fr/contact",
      "/mentions-legales",
      "/a-propos",
    ];
    const uniquePaths = [...new Set(pathsToCrawl)].slice(0, 5);

    const crawlPromises = uniquePaths.map(async (path) => {
      try {
        const fullUrl = `${baseUrl}${path}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);

        const res = await fetch(fullUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!res.ok) return { emails: [], phones: [] };

        const html = await res.text();
        const emails = (html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).filter(
          (e) =>
            !e.endsWith(".png") &&
            !e.endsWith(".jpg") &&
            !e.endsWith(".svg") &&
            !e.includes("example") &&
            !e.includes("schema.org") &&
            !e.includes("cogito.fr") &&
            !e.includes("wix.com")
        );

        const phones = (html.match(/(?:(?:\+|00)33[\s.-]?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}/g) || []).filter(
          (p) => p.replace(/\D/g, "").length >= 10
        );

        return { emails, phones };
      } catch {
        return { emails: [], phones: [] };
      }
    });

    const results = await Promise.all(crawlPromises);

    const allEmails = new Set<string>();
    const allPhones = new Set<string>();

    results.forEach((r) => {
      r.emails.forEach((e) => allEmails.add(e));
      r.phones.forEach((p) => allPhones.add(p));
    });

    const details: string[] = [];
    if (allEmails.size > 0) details.push(`Email(s) certifiés: ${[...allEmails].slice(0, 2).join(", ")}`);
    if (allPhones.size > 0) details.push(`Tél: ${[...allPhones].slice(0, 2).join(", ")}`);

    if (details.length > 0) {
      return ` [Données directes extraites du site web officiel (${urlObj.hostname}) et des pages /contact : ${details.join(" | ")}]`;
    }
  } catch {
    // Ignore deep crawl error gracefully
  }
  return "";
}

/** Ce qu'un moteur a rendu — et s'il a RÉPONDU, ce qui n'est pas la même chose. */
interface RetourMoteur {
  resultats: WebSearchResult[];
  /** Faux quand le moteur a refusé (202, 403, 429, 5xx), n'a pas répondu, ou est en pause. */
  repondu: boolean;
}

// ═══════════════════════════════════════════════════════════════════════════
// Le moteur LIBRE de NØDE OS : SearXNG, sur le serveur
// ═══════════════════════════════════════════════════════════════════════════
//
// Sa demande du 14/10/2026 : « installe le moteur libre ». DuckDuckGo et Yahoo,
// lus en direct, se fermaient dès la deuxième recherche — pour tout le serveur,
// parfois une heure : « Le moteur de recherche ne répond pas pour le moment ».
// SearXNG (logiciel libre, conteneur `searxng`, `docker-compose.prod.yml`)
// interroge une dizaine de moteurs à la fois et met de côté ceux qui bloquent.
// Il passe EN PREMIER ; les deux moteurs lus en direct ne servent plus que de
// secours, quand il ne répond pas.
//
// ⚠️  Il ne joint que le launcher (réseau `recherche`) : ni Frappe, ni les bases.
//     Sans `SEARXNG_URL` — en développement —, rien ne change.

/** Le temps qu'on lui laisse : il attend lui-même ses moteurs (`outgoing.max_request_timeout`). */
const DELAI_SEARXNG_MS = 10_000;

/**
 * Ce que rend SearXNG, dans la forme des autres moteurs. PUR.
 *
 * « A répondu » : il rend des résultats, ou aucun de ses moteurs n'a calé. Aucun
 * résultat ET des moteurs muets (`unresponsive_engines`), c'est « personne n'a
 * vraiment cherché » — les moteurs de secours prennent le relais.
 */
export function resultatsDeSearxng(corps: unknown): RetourMoteur {
  const d = (corps && typeof corps === "object" ? corps : {}) as { results?: unknown; unresponsive_engines?: unknown };
  // Pas une réponse de SearXNG : personne n'a cherché.
  if (!Array.isArray(d.results)) return { resultats: [], repondu: false };
  const bruts: unknown[] = d.results;
  const vus = new Set<string>();
  const resultats: WebSearchResult[] = [];
  for (const brut of bruts) {
    const r = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
    const url = typeof r.url === "string" ? r.url.trim() : "";
    const titre = typeof r.title === "string" ? decodeHTMLEntities(r.title) : "";
    if (!/^https?:\/\//i.test(url) || !titre) continue;
    const cle = url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
    if (vus.has(cle)) continue;
    vus.add(cle);
    resultats.push({ title: titre, snippet: typeof r.content === "string" ? decodeHTMLEntities(r.content) : "", url });
  }
  const muets = Array.isArray(d.unresponsive_engines) ? d.unresponsive_engines.length : 0;
  return { resultats, repondu: resultats.length > 0 || muets === 0 };
}

/** Interroge le moteur libre du serveur — ou rien, s'il n'est pas configuré. */
async function interrogerSearxng(query: string): Promise<RetourMoteur> {
  const base = (process.env.SEARXNG_URL ?? "").trim();
  if (!base) return { resultats: [], repondu: false };
  try {
    const url = new URL("/search", base);
    url.search = new URLSearchParams({ q: query, format: "json", language: "fr-FR", categories: "general", safesearch: "0" }).toString();
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(DELAI_SEARXNG_MS) });
    if (!res.ok) {
      console.warn(`[web-search] SearXNG HTTP ${res.status} pour « ${query} »`);
      return { resultats: [], repondu: false };
    }
    return resultatsDeSearxng(await res.json());
  } catch (err) {
    console.warn("[web-search] SearXNG injoignable", err);
    return { resultats: [], repondu: false };
  }
}

/**
 * Le moteur s'est lassé : on ne l'interroge plus pendant ce délai.
 *
 * ── Ce que le relevé du 04/10/2026 a montré ────────────────────────────────
 *
 * Après une dizaine de requêtes en quelques minutes, DuckDuckGo répond « 202 »
 * — une page d'« anomalie », sans résultat — et continue de le faire plus d'une
 * minute après. Insister ne fait que prolonger la fermeture, pour TOUS les
 * clients du serveur : pendant la pause, on ne lui envoie plus rien, et l'on dit
 * que le moteur ne répond pas — au lieu de « rien trouvé », qui est faux.
 */
const PAUSE_APRES_REFUS_MS = 90_000;
let ddgEnPauseJusqua = 0;

/** Direct DuckDuckGo HTML fetch search engine */
async function performDuckDuckGoSearch(query: string, brut = false): Promise<WebSearchResult[]> {
  return (await interrogerDuckDuckGo(query, brut)).resultats;
}

async function interrogerDuckDuckGo(query: string, brut = false): Promise<RetourMoteur> {
  if (Date.now() < ddgEnPauseJusqua) return { resultats: [], repondu: false };
  try {
    const cleanQuery = brut ? query : extractSearchKeywords(query);
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(searchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    // ⚠️  « 202 » est un REFUS, et `res.ok` le tient pour un succès : la page
    //     rendue est celle de l'« anomalie », sans aucun résultat.
    if (!res.ok || res.status === 202) {
      // ⚠️  Journalisé : le moteur refuse (202 « anomalie », 403) après une
      //     rafale de requêtes, et un `[]` silencieux ressemblait à « rien
      //     trouvé » — quatre sections d'étude vides avant qu'on le sache.
      console.warn(`[web-search] DuckDuckGo HTTP ${res.status} pour « ${cleanQuery} »`);
      if (res.status === 202 || res.status === 403 || res.status === 429) ddgEnPauseJusqua = Date.now() + PAUSE_APRES_REFUS_MS;
      return { resultats: [], repondu: false };
    }

    const html = await res.text();
    const results: WebSearchResult[] = [];

    // En mode brut, le titre réel de chaque résultat (`result__a`), par
    // adresse : « Fiche exemple.fr » suffit à la conversation, pas à une liste
    // de sources qu'un dirigeant va relire.
    const titres = new Map<string, string>();
    if (brut) {
      for (const t of html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const adresse = adresseDuckDuckGo(t[1]);
        const titre = decodeHTMLEntities(t[2].replace(/<[^>]+>/g, "")).trim();
        if (adresse && titre) titres.set(adresse, titre);
      }
    }

    const matches = html.matchAll(/<a[^>]*class="result__snippet"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi);

    for (const m of matches) {
      let rawUrl = m[1];
      const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
      if (uddgMatch) {
        try {
          rawUrl = decodeURIComponent(uddgMatch[1]);
        } catch {
          // keep original if decode fails
        }
      }

      const snippetText = decodeHTMLEntities(m[2]);
      if (snippetText && rawUrl.startsWith("http")) {
        const hostname = new URL(rawUrl).hostname;
        results.push({
          title: titres.get(rawUrl) ?? `Fiche ${hostname}`,
          snippet: snippetText,
          url: rawUrl,
        });
      }
    }

    if (brut && results.length === 0) {
      console.warn(`[web-search] DuckDuckGo : aucun résultat pour « ${cleanQuery} » (HTTP ${res.status})`);
    }
    return { resultats: results, repondu: true };
  } catch (err) {
    console.warn("[DuckDuckGo Search Warning]", err);
    return { resultats: [], repondu: false };
  }
}

/** L'adresse finale d'un lien de résultat DuckDuckGo (`uddg=`), ou null. */
function adresseDuckDuckGo(lien: string): string | null {
  const m = lien.match(/uddg=([^&]+)/);
  if (!m) return lien.startsWith("http") ? lien : null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Yahoo FR search engine fallback */
async function performDirectFetchSearch(query: string, brut = false): Promise<WebSearchResult[]> {
  return (await interrogerYahoo(query, brut)).resultats;
}

async function interrogerYahoo(query: string, brut = false): Promise<RetourMoteur> {
  try {
    const cleanQuery = brut ? query : extractSearchKeywords(query);
    const searchUrl = `https://fr.search.yahoo.com/search?p=${encodeURIComponent(cleanQuery)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(searchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      console.warn(`[web-search] Yahoo HTTP ${res.status} pour « ${cleanQuery} »`);
      return { resultats: [], repondu: false };
    }

    const html = await res.text();
    const results: WebSearchResult[] = [];
    const blocks = html.split('class="dd algo');

    for (const b of blocks.slice(1)) {
      const tMatch = b.match(/<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const pMatch = b.match(/<div[^>]*class="compText[^"]*"[^>]*>([\s\S]*?)<\/div>|<p[^>]*>([\s\S]*?)<\/p>/i);

      if (tMatch) {
        const rawUrl = tMatch[1];
        let cleanUrl = rawUrl;
        const ruMatch = rawUrl.match(/RU=([^/]+)/);
        if (ruMatch) {
          try {
            cleanUrl = decodeURIComponent(ruMatch[1]);
          } catch {
            cleanUrl = rawUrl;
          }
        }

        // Le fil d'Ariane (« www.x.fr › a › b ») est un <span> DANS le lien,
        // collé au titre sans séparateur : on retire le span avant le reste.
        const rawTitle = tMatch[2]
          .replace(/<span[^>]*>[\s\S]*?<\/span>/gi, "")
          .replace(/^[a-z0-9.-]+\.[a-z]{2,}\s*[›·]\s*/i, "");
        const title = decodeHTMLEntities(rawTitle);
        const rawSnippet = pMatch ? (pMatch[1] || pMatch[2] || "") : "";
        const snippet = decodeHTMLEntities(rawSnippet);

        if (title && snippet && cleanUrl.startsWith("http")) {
          results.push({
            title: title || "Page Web",
            snippet,
            url: cleanUrl,
          });
        }
      }
    }

    return { resultats: results, repondu: true };
  } catch (err) {
    console.warn("[Direct Web Fetch Warning]", err);
    return { resultats: [], repondu: false };
  }
}

/**
 * Recherche BRUTE : la requête part telle quelle, et rien n'est ajouté.
 *
 * ── Pourquoi une seconde porte à côté de `performWebSearch` ─────────────────
 *
 * `performWebSearch` a été écrite pour la conversation : elle réécrit la
 * requête (`extractSearchKeywords`, qui devine un nom d'entreprise dans une
 * phrase) et va lire les pages /contact des trois premiers résultats pour en
 * extraire e-mails et téléphones. Une étude de marché ne veut ni l'un ni
 * l'autre : ses requêtes sont déjà précises, et des coordonnées personnelles
 * collées aux extraits partiraient ensuite au modèle avec la source.
 *
 * Les deux moteurs, le dédoublonnage par adresse, et c'est tout.
 */
export async function rechercheBrute(
  query: string,
  imputation?: ImputationRecherche,
): Promise<WebSearchResult[]> {
  return (await rechercheAvecEtat(query, imputation)).resultats;
}

/**
 * La même recherche, avec ce que l'appelant doit savoir pour ne pas mentir :
 * les moteurs ont-ils RÉPONDU ?
 *
 * « Rien trouvé » et « le moteur ne répond pas » rendent la même liste vide. Un
 * agent qui ne les distingue pas dit à la personne qu'il n'existe aucun journal
 * à Bayeux — alors que personne n'a cherché.
 */
export async function rechercheAvecEtat(
  query: string,
  /**
   * À qui imputer un éventuel secours PAYANT (le connecteur de Mistral).
   *
   * ⚠️  Sans elle, le secours ne part pas. Ce n'est pas une précaution de
   *     style : un appel de modèle que personne ne porte n'apparaît ni dans
   *     « qui consomme » ni dans le coût de l'IA de /admin, et la dépense
   *     devient invisible. Les appelants qui ont une entreprise sous la main la
   *     passent ; les autres gardent le comportement d'avant (refus annoncé).
   */
  imputation?: ImputationRecherche,
): Promise<{ resultats: WebSearchResult[]; refuse: boolean }> {
  // ── Une recherche déjà faite n'est pas refaite ────────────────────────────
  //
  // Le moteur compte les requêtes, pas les questions : un modèle qui relance la
  // même recherche, deux personnes qui cherchent la même chose, et le quota de
  // tout le serveur est entamé pour rien. Dix minutes : les résultats d'un
  // moteur ne changent pas plus vite.
  const cle = query.replace(/\s+/g, " ").trim().toLowerCase();
  const garde = memoire.get(cle);
  if (garde && Date.now() - garde.le < MEMOIRE_MS) return { resultats: garde.resultats.map((r) => ({ ...r })), refuse: false };

  const r = await interrogerLesMoteurs(query, imputation);
  // ⚠️  Seulement ce qui a RENDU quelque chose : garder un « rien », ce serait
  //     faire durer dix minutes une réponse que le moteur n'a peut-être donnée
  //     que parce qu'il se lassait.
  if (r.resultats.length > 0) {
    memoire.set(cle, { le: Date.now(), resultats: r.resultats });
    if (memoire.size > MEMOIRE_MAX) memoire.delete(memoire.keys().next().value as string);
  }
  return r;
}

const MEMOIRE_MS = 10 * 60_000;
const MEMOIRE_MAX = 200;
const memoire = new Map<string, { le: number; resultats: WebSearchResult[] }>();

async function interrogerLesMoteurs(
  query: string,
  imputation?: ImputationRecherche,
): Promise<{ resultats: WebSearchResult[]; refuse: boolean }> {
  // Le moteur libre d'abord : s'il a répondu — même « rien » —, c'est sa réponse.
  const libre = await interrogerSearxng(query);
  if (libre.repondu) return { resultats: libre.resultats, refuse: false };
  const [retourDdg, retourYahoo] = await Promise.all([interrogerDuckDuckGo(query, true), interrogerYahoo(query, true)]);
  const refuse = !retourDdg.repondu && !retourYahoo.repondu;
  const ddg = retourDdg.resultats;
  const yahoo = retourYahoo.resultats;
  const vus = new Set<string>();
  const sortie: WebSearchResult[] = [];
  // Alternance des moteurs : les premiers résultats de chacun avant les
  // suivants — sinon les huit sources d'une section viennent toutes du même.
  //
  // ⚠️  Bing (HTML) a été essayé et retiré : sans JavaScript ni cookie, il
  //     rend une page dégradée dont les « résultats » sont des pages d'accueil
  //     sans rapport (Adidas, Fortnite, une agence d'hôtesses) — pires que rien.
  const max = Math.max(ddg.length, yahoo.length);
  const fusion: WebSearchResult[] = [];
  for (let i = 0; i < max; i += 1) {
    for (const liste of [ddg, yahoo]) if (liste[i]) fusion.push(liste[i]);
  }
  for (const r of fusion) {
    const cle = r.url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
    if (vus.has(cle)) continue;
    vus.add(cle);
    sortie.push(r);
  }

  // ── Le dernier secours : le connecteur de Mistral ─────────────────────────
  //
  // On n'y vient QUE si les trois chemins gratuits ont refusé — pas s'ils ont
  // répondu « rien ». C'est ce qui le rend presque gratuit à l'usage : en
  // régime normal, il ne part jamais.
  //
  // Il coûte près de 3 centimes l'appel (30 $ les 1 000, plus les jetons) et
  // prend 6 à 7 secondes, d'où sa place en dernier, son imputation obligatoire,
  // et sa bride : une par personne toutes les cinq minutes, un plafond par jour
  // (`lib/web/recherche-mistral.ts`).
  // ⚠️  16/10/2026 : Brave Search EN DIRECT d'abord, dès que sa clé est posée —
  //     les mêmes résultats que le connecteur de Mistral, qui l'interroge, pour
  //     environ six fois moins cher. Mistral ne reste le secours que sans elle.
  //     L'un OU l'autre, jamais les deux : la bride ne compte qu'un appel.
  if (refuse && imputation) {
    const secours = cleBrave() ? await chercherParBrave(query, imputation) : await chercherParMistral(query, imputation);
    if (secours.repondu) return { resultats: secours.resultats, refuse: false };
  }

  return { resultats: sortie, refuse };
}

/** Performs live web search using DuckDuckGo HTML, Yahoo FR & deep page contact crawling */
export async function performWebSearch(query: string): Promise<WebSearchResult[]> {
  // 1. Le moteur libre du serveur ; DuckDuckGo et Yahoo, lus en direct, en secours.
  const libre = await interrogerSearxng(extractSearchKeywords(query));
  const combinedResults = libre.resultats.length
    ? libre.resultats
    : [...(await performDuckDuckGoSearch(query)), ...(await performDirectFetchSearch(query))];

  if (combinedResults.length > 0) {
    const topResults = combinedResults.slice(0, 6);

    // Deep-crawl top 3 primary official company domain links & subpages (/contact, /mentions-legales) in parallel
    const deepCrawlProms = topResults.slice(0, 3).map(async (resItem) => {
      if (
        resItem.url.startsWith("http") &&
        !resItem.url.includes("societe.com") &&
        !resItem.url.includes("pappers.fr")
      ) {
        const extraInfo = await deepCrawlPageDetails(resItem.url);
        if (extraInfo) {
          resItem.snippet += extraInfo;
        }
      }
    });
    await Promise.allSettled(deepCrawlProms);

    return topResults;
  }

  // 2. Try AgenticSeek sidecar reasoning engine
  const agenticRes = await invokeAgenticSeek(query);
  if (agenticRes.success && agenticRes.results && agenticRes.results.length > 0) {
    return agenticRes.results.slice(0, 6);
  }

  return [];
}
