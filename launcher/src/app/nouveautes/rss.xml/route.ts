import { NOUVEAUTES, TYPES_NOUVEAUTE, derniereNouveaute } from "@/config/nouveautes";
import { urlPublique } from "@/lib/site-url";

/**
 * `/nouveautes/rss.xml` — le fil des nouveautés, pour un lecteur de flux.
 *
 * RSS 2.0, sans dépendance : vingt lignes de XML valent mieux qu'un paquet de
 * plus dans l'image de production. Le chemin porte un point : le `matcher` du
 * proxy l'écarte, comme `sitemap.xml` et `llms.txt` — un lecteur de flux n'a
 * jamais de session, et il doit le lire quand même.
 *
 * ⚠️  Les dates sont des dates MURALES (jour de mise en ligne, sans heure) :
 *     elles sont posées à 10 h UTC (midi à Paris l'été, 11 h l'hiver), pour
 *     qu'aucun fuseau ne les fasse glisser d'un jour.
 */

export const dynamic = "force-dynamic";

function echapper(texte: string): string {
  return texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function dateRss(date: string): string {
  return new Date(`${date}T10:00:00Z`).toUTCString();
}

export function fluxDesNouveautes(): string {
  const base = urlPublique();
  const articles = NOUVEAUTES.map((n) => {
    const url = `${base}/nouveautes/${n.slug}`;
    const corps = [n.resume, ...n.description, ...n.points.map((p) => `• ${p}`), ...(n.limites ?? []).map((l) => `Bon à savoir : ${l}`)].join("\n");
    return [
      "    <item>",
      `      <title>${echapper(n.titre)}</title>`,
      `      <link>${url}</link>`,
      `      <guid isPermaLink="true">${url}</guid>`,
      `      <pubDate>${dateRss(n.date)}</pubDate>`,
      `      <category>${echapper(TYPES_NOUVEAUTE[n.type].libelle)}</category>`,
      `      <description>${echapper(corps)}</description>`,
      "    </item>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Nouveautés de NØDE OS</title>",
    `    <link>${base}/nouveautes</link>`,
    `    <atom:link href="${base}/nouveautes/rss.xml" rel="self" type="application/rss+xml" />`,
    "    <description>Les nouvelles fonctions de NØDE OS, ses améliorations et son actualité.</description>",
    "    <language>fr-FR</language>",
    `    <lastBuildDate>${dateRss(derniereNouveaute())}</lastBuildDate>`,
    ...articles,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

export async function GET() {
  return new Response(fluxDesNouveautes(), {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
