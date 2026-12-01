/**
 * D'où vient une visite — et rien de plus précis que cela.
 *
 * ── Ce qui est retenu ───────────────────────────────────────────────────────
 *
 * Le SITE d'où l'on arrive (« google », « linkedin », le nom de domaine d'un
 * annuaire), ou l'étiquette d'un lien que nous avons nous-mêmes diffusé
 * (`https://node-os.fr/?s=salon-batimat` → `c:salon-batimat`). C'est ce qui dit
 * quel canal amène du monde, et lequel amène des inscriptions.
 *
 * ── Ce qui ne l'est JAMAIS ──────────────────────────────────────────────────
 *
 * Ni la page d'où l'on vient, ni les mots d'une recherche, ni aucun paramètre
 * de l'adresse : le navigateur n'envoie que le nom d'hôte, et ce module ne
 * garde de lui qu'un nom de domaine. Un nom de domaine ne désigne personne.
 *
 * ── Pourquoi le serveur refait le tri ───────────────────────────────────────
 *
 * Ce que le navigateur envoie s'écrit à la main. Sans ce passage, n'importe
 * qui remplirait la table de provenances inventées — ou y déposerait un texte
 * quelconque. Ici, tout ce qui ne ressemble pas à un nom de domaine ou à une
 * étiquette courte devient « autre », et le nombre de provenances distinctes
 * par jour est borné à l'écriture (`PROVENANCES_PAR_JOUR`).
 */

/** Quand il n'y a pas de site d'origine : adresse tapée, favori, lien d'un e-mail ou d'une application. */
export const DIRECT = "direct";
/** Ce qui ne se laisse pas ranger, ou dépasse la borne du jour. */
export const AUTRE = "autre";
/** Provenances distinctes admises par jour. Au-delà, tout va dans « autre ». */
export const PROVENANCES_PAR_JOUR = 40;

/** Moteurs, réseaux et messageries sous UN nom : `news.google.com` et `www.google.fr` sont « google ». */
const CONNUES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^mail\.google\.com$|^com\.google\.android\.gm$/, "gmail"],
  [/(^|\.)google\.[a-z.]{2,6}$|^com\.google\.android\.googlequicksearchbox$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)qwant\.com$/, "qwant"],
  [/(^|\.)ecosia\.org$/, "ecosia"],
  [/(^|\.)yahoo\.[a-z.]{2,6}$/, "yahoo"],
  [/(^|\.)search\.brave\.com$/, "brave"],
  [/(^|\.)linkedin\.com$|^lnkd\.in$|^com\.linkedin\.android$/, "linkedin"],
  [/(^|\.)facebook\.com$|^fb\.me$|^com\.facebook\.(katana|orca)$/, "facebook"],
  [/(^|\.)instagram\.com$|^com\.instagram\.android$/, "instagram"],
  [/(^|\.)(twitter|x)\.com$|^t\.co$/, "x"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"],
  [/(^|\.)whatsapp\.com$|^wa\.me$|^com\.whatsapp$/, "whatsapp"],
  [/(^|\.)outlook\.(com|live\.com)$|(^|\.)office\.com$/, "outlook"],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$/, "chatgpt"],
  [/(^|\.)perplexity\.ai$/, "perplexity"],
  [/(^|\.)claude\.ai$/, "claude"],
  [/(^|\.)mistral\.ai$/, "mistral"],
];

/** Les noms lisibles, pour le tableau de bord. Une provenance absente d'ici s'affiche telle quelle. */
export const LIBELLES_SOURCES: Record<string, string> = {
  [DIRECT]: "Accès direct",
  [AUTRE]: "Autres",
  google: "Google",
  gmail: "Gmail",
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
  qwant: "Qwant",
  ecosia: "Ecosia",
  yahoo: "Yahoo",
  brave: "Brave",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  outlook: "Outlook",
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  claude: "Claude",
  mistral: "Mistral",
};

/** Le nom à afficher : celui de la table, « Lien : … » pour une étiquette, sinon le domaine tel quel. */
export function libelleDeSource(source: string): string {
  if (source.startsWith("c:")) return `Lien « ${source.slice(2)} »`;
  return LIBELLES_SOURCES[source] ?? source;
}

/** Ce que la base admet : `^[a-z0-9][a-z0-9.:-]{0,39}$` (migration 071). */
const ADMISE = /^[a-z0-9][a-z0-9.:-]{0,39}$/;
/** Une étiquette de lien : courte, sans rien qui ressemble à une adresse. */
const ETIQUETTE = /^[a-z0-9][a-z0-9-]{0,30}$/;
/** Un nom de domaine : au moins un point, des lettres, des chiffres, des tirets. */
const DOMAINE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** L'hôte ramené à l'essentiel : minuscules, sans `www.`, sans port. */
function hoteNu(brut: string): string {
  return brut.trim().toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
}

/**
 * La provenance d'une visite.
 *
 * @param campagne  l'étiquette du lien (`?s=…` ou `?utm_source=…`), telle que reçue
 * @param referent  le NOM D'HÔTE du site d'où l'on arrive, tel que reçu
 * @param site      notre propre domaine : en venir n'est pas une provenance
 */
export function sourceDeLaVisite(o: { campagne?: unknown; referent?: unknown; site: string }): string {
  // Notre étiquette d'abord : c'est nous qui l'avons posée sur le lien, et
  // elle en dit plus que le site où le lien a été cliqué.
  if (typeof o.campagne === "string") {
    const etiquette = o.campagne.trim().toLowerCase();
    if (ETIQUETTE.test(etiquette)) return `c:${etiquette}`;
  }

  if (typeof o.referent !== "string" || o.referent.trim() === "") return DIRECT;
  const hote = hoteNu(o.referent);
  if (hote === "") return DIRECT;

  // Venir d'une de nos pages — le site public, ou l'espace d'un client — n'est
  // pas une provenance : c'est une visite qui continue.
  const nous = hoteNu(o.site);
  if (nous && (hote === nous || hote.endsWith(`.${nous}`))) return DIRECT;

  for (const [motif, nom] of CONNUES) if (motif.test(hote)) return nom;

  // Un domaine inconnu est gardé sous son nom : c'est justement lui qu'on
  // veut voir apparaître (un annuaire, un article, un partenaire).
  if (DOMAINE.test(hote) && ADMISE.test(hote)) return hote;
  return AUTRE;
}

/** Une provenance déjà rangée (relue de la base, ou reçue du navigateur) est-elle recevable telle quelle ? */
export function sourceRecevable(source: unknown): source is string {
  if (typeof source !== "string" || !ADMISE.test(source)) return false;
  if (source === DIRECT || source === AUTRE || source in LIBELLES_SOURCES) return true;
  if (source.startsWith("c:")) return ETIQUETTE.test(source.slice(2));
  return DOMAINE.test(source);
}

/** Les robots qui lisent les pages : ils ne sont ni des visites, ni des inscriptions entamées. */
const ROBOTS =
  /bot\b|bot[/;) ]|crawl|spider|slurp|bingpreview|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp\/|preview|monitor|uptime|pingdom|curl\/|wget\/|python-|node-fetch|axios\/|go-http|okhttp|java\//i;

/** Cet agent est-il un robot déclaré ? Un agent absent en est un : aucun navigateur n'en est dépourvu. */
export function estUnRobot(agent: string | null | undefined): boolean {
  if (!agent || agent.trim().length < 8) return true;
  return ROBOTS.test(agent);
}
