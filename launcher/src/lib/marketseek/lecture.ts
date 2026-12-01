import "server-only";

import { LONGUEUR_EXTRAIT } from "@/config/marketseek";

/**
 * Lire une page du web, pour en donner le texte au modèle.
 *
 * ── Pourquoi lire les pages, et pas seulement les extraits de recherche ─────
 *
 * Un extrait de moteur fait deux lignes. Une étude de marché a besoin des
 * chiffres qui sont DANS l'article : la taille du marché est au troisième
 * paragraphe, jamais dans le résumé. Sans lecture, le modèle ne dispose que de
 * titres et « complète » — c'est exactement ce qu'on lui interdit.
 *
 * ── ⚠️  LE SERVEUR VA CHERCHER UNE ADRESSE QU'IL N'A PAS CHOISIE ────────────
 *
 * Les adresses viennent des moteurs de recherche, donc du web. Sans garde, une
 * page qui pointerait vers `http://10.0.0.5/` ou `http://localhost:5432` ferait
 * lire au launcher ses propres services internes — la plateforme d'agents, la
 * base, Frappe — et renverrait leur réponse dans une étude. On refuse donc tout
 * ce qui n'est pas un nom de domaine public en HTTPS ou HTTP, et l'on n'envoie
 * jamais de cookie ni d'en-tête d'authentification.
 */

const DELAI_MS = 8_000;
const TAILLE_MAX = 1_500_000;

/** Vrai si l'hôte est une adresse privée, locale ou réservée. */
function hoteInterdit(hote: string): boolean {
  const h = hote.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  // IPv4 littérale : on refuse les plages privées, de bouclage et de lien local.
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  // IPv6 littérale : refusée en bloc — aucune source d'étude n'en a besoin.
  if (h.includes(":")) return true;
  // Un hôte sans point n'est pas un domaine public (nom de conteneur Docker).
  return !h.includes(".");
}

export function adresseLisible(url: string): URL | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (hoteInterdit(u.hostname)) return null;
  return u;
}

/** Le texte d'une page HTML, sans ses menus, scripts et styles. */
export function texteDeHtml(html: string): string {
  let t = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  // Les fins de bloc deviennent des retours à la ligne : le modèle lit mieux
  // des paragraphes qu'un bloc continu.
  t = t.replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, "\n");
  t = t.replace(/<br\s*\/?>/gi, "\n");
  t = t.replace(/<[^>]+>/g, " ");
  t = t
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&euro;/g, "€")
    .replace(/&eacute;/g, "é")
    .replace(/&egrave;/g, "è")
    .replace(/&agrave;/g, "à")
    .replace(/&ccedil;/g, "ç");
  return t
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0)
    .join("\n");
}

/**
 * Le texte d'une page, borné, ou `null` si elle ne se lit pas.
 *
 * ⚠️  `null` et non une exception : une page indisponible n'empêche pas
 *     l'étude, elle réduit seulement une section à ses extraits de recherche.
 *     Le modèle le voit — la source porte alors « extrait seulement ».
 */
export async function lirePage(url: string): Promise<string | null> {
  const u = adresseLisible(url);
  if (!u) return null;

  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    const reponse = await fetch(u.toString(), {
      signal: controle.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; NODE-OS-MarketSeek/1.0; +https://node-os.fr)",
        Accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8,*/*;q=0.1",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.6",
      },
    });
    if (!reponse.ok) return null;

    // ⚠️  Une redirection peut mener vers un hôte interdit : on revérifie
    //     l'adresse FINALE, pas seulement celle de départ.
    if (reponse.url && !adresseLisible(reponse.url)) return null;

    const type = reponse.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) return null;

    const taille = Number(reponse.headers.get("content-length") ?? 0);
    if (taille > TAILLE_MAX) return null;

    const brut = await reponse.text();
    if (brut.length > TAILLE_MAX) return null;

    const texte = /text\/plain/i.test(type) ? brut : texteDeHtml(brut);
    if (texte.length < 200) return null;
    return texte.slice(0, LONGUEUR_EXTRAIT);
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}
