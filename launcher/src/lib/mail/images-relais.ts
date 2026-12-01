import { isIP } from "node:net";
import { CHEMIN_RELAIS } from "@/lib/mail/relais-chemin";

export { CHEMIN_RELAIS };

/**
 * Les images d'un e-mail, passées par NOTRE serveur.
 *
 * ── Pourquoi un relais ──────────────────────────────────────────────────────
 *
 * Jusqu'au 20/10/2026, le cadre du message refusait toute image distante : le
 * pixel invisible d'un e-mail commercial dit à l'expéditeur que le message a
 * été ouvert, quand, depuis quelle adresse IP et avec quel navigateur. Le prix
 * était lourd — aucun logo, aucune image, dans aucun message (« Je ne vois aucun
 * logo ni aucune image », Matthias). Il a choisi le relais, comme Gmail.
 *
 * Le navigateur ne parle plus jamais à l'expéditeur : il demande l'image à
 * `/api/mail/image/…`, et c'est le serveur qui va la chercher. L'expéditeur voit
 * l'adresse de notre serveur, jamais celle du salarié ni son navigateur.
 *
 * ⚠️  CE QUE LE RELAIS NE CACHE PAS : le fait que le message a été ouvert, ni
 *     à peu près quand. Une image propre à chaque destinataire est demandée à
 *     la première ouverture. On retire les pixels qui se déclarent comme tels
 *     (1 × 1, cachés) ; un mouchard de taille normale passe. Ne jamais écrire
 *     « aucun suivi » à l'écran.
 *
 * ── Ce qui tient la sécurité ────────────────────────────────────────────────
 *
 *   1. La CSP du cadre n'accepte QUE `<origine>/api/mail/image/`. Une adresse
 *      que ce module n'aurait pas réécrite (syntaxe exotique, port refusé)
 *      reste BLOQUÉE, elle ne fuit pas. Une erreur ici coûte une image, jamais
 *      une fuite.
 *   2. Le relais ne sert que des adresses SIGNÉES par le serveur : ce n'est pas
 *      un mandataire ouvert que n'importe qui pourrait utiliser.
 *   3. Il refuse toute adresse interne (`ipInterdite`) — sans quoi un e-mail
 *      pourrait faire lire au serveur ses propres services (PostgreSQL, Frappe,
 *      le provisionneur) : la faille « SSRF ».
 *   4. Il ne sert que des octets reconnus comme une image (`typeImage`), sous
 *      nos en-têtes, jamais ceux de l'expéditeur.
 *
 * Ce fichier est PUR (aucun secret, aucun réseau) : la signature reçoit sa clé
 * en paramètre, pour être testée hors de Next.
 */

/** Une journée, en millisecondes : l'unité d'expiration des adresses. */
const JOUR = 86_400_000;

/**
 * Durée de validité d'une adresse signée, en jours.
 *
 * ⚠️  Arrondie AU JOUR : la même image produit la même adresse toute la
 *     journée, donc le navigateur la garde en cache d'un message à l'autre.
 *     Une expiration à la seconde aurait refait la demande à chaque ouverture —
 *     c'est-à-dire un signal de plus à l'expéditeur.
 */
const VALIDITE_JOURS = 8;

// ── Adresses acceptées ─────────────────────────────────────────────────────

/**
 * L'adresse d'une image, si on accepte d'aller la chercher.
 *
 * `http`/`https` seulement, ports par défaut seulement (un port exotique est
 * le signe d'un service interne, rarement d'une image), et sans identifiants
 * (`https://moi:secret@…`). `//hote/…` est lu comme `https://`.
 */
export function adresseImageAcceptable(brute: string): URL | null {
  const texte = brute.trim();
  if (!texte) return null;
  let url: URL;
  try {
    url = new URL(texte.startsWith("//") ? `https:${texte}` : texte);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.port !== "") return null;
  if (url.username || url.password) return null;
  const hote = url.hostname.replace(/^\[|\]$/g, "");
  if (!hote) return null;
  if (isIP(hote) && ipInterdite(hote)) return null;
  url.hash = "";
  return url;
}

/**
 * Une adresse IP que le relais ne doit JAMAIS joindre.
 *
 * Boucle locale, réseaux privés (dont ceux de Docker, 172.16/12), lien local
 * (169.254 : les métadonnées des hébergeurs), partage d'opérateur (100.64/10),
 * multidiffusion et plages réservées. En IPv6 : `::`, `::1`, fc00::/7,
 * fe80::/10, ff00::/8, et les adresses qui EMBARQUENT une IPv4 (`::ffff:…`,
 * NAT64) — jugées sur leur IPv4.
 *
 * ⚠️  Une adresse illisible est INTERDITE : dans le doute, on ne sort pas.
 */
export function ipInterdite(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Interdite(ip);
  if (v === 6) return ipv6Interdite(ip.toLowerCase());
  return true;
}

function ipv4Interdite(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function ipv6Interdite(ip: string): boolean {
  // IPv4 embarquée, écrite en pointé (`::ffff:10.0.0.1`, `64:ff9b::10.0.0.1`).
  const pointee = ip.match(/:(\d+\.\d+\.\d+\.\d+)$/);
  if (pointee) return ipv4Interdite(pointee[1]) || !/^(::ffff:|::|64:ff9b::)/.test(ip);
  const mots = developper(ip);
  if (!mots) return true;
  if (mots.every((m) => m === 0)) return true; // ::
  if (mots.slice(0, 7).every((m) => m === 0) && mots[7] === 1) return true; // ::1
  // IPv4 embarquée écrite en hexadécimal (`::ffff:a00:1`).
  const mappee = mots.slice(0, 5).every((m) => m === 0) && mots[5] === 0xffff;
  const nat64 = mots[0] === 0x64 && mots[1] === 0xff9b && mots.slice(2, 6).every((m) => m === 0);
  if (mappee || nat64) {
    return ipv4Interdite(`${mots[6] >> 8}.${mots[6] & 255}.${mots[7] >> 8}.${mots[7] & 255}`);
  }
  if ((mots[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((mots[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((mots[0] & 0xff00) === 0xff00) return true; // ff00::/8
  if (mots[0] === 0x2001 && mots[1] === 0x0db8) return true; // documentation
  return false;
}

/** Les huit mots d'une IPv6 sans partie pointée, ou `null`. */
function developper(ip: string): number[] | null {
  const [gauche, droite, ...reste] = ip.split("::");
  if (reste.length) return null;
  const g = gauche ? gauche.split(":") : [];
  const d = droite !== undefined ? (droite ? droite.split(":") : []) : null;
  const manquants = d === null ? 0 : 8 - g.length - d.length;
  if (manquants < 0) return null;
  const tous = [...g, ...Array(manquants).fill("0"), ...(d ?? [])];
  if (tous.length !== 8) return null;
  const mots = tous.map((m) => (/^[0-9a-f]{1,4}$/.test(m) ? parseInt(m, 16) : NaN));
  return mots.some(Number.isNaN) ? null : mots;
}

// ── Adresses signées ───────────────────────────────────────────────────────

/** Le calcul de signature, fourni par l'appelant (HMAC côté serveur). */
export type Signer = (texte: string) => string;

function base64url(texte: string): string {
  return Buffer.from(texte, "utf8").toString("base64url");
}

/** Le jour d'expiration d'une adresse émise maintenant. */
export function expirationDepuis(maintenant: number): number {
  return Math.floor(maintenant / JOUR) + VALIDITE_JOURS;
}

/**
 * Le jeton d'une image : `<expiration>.<signature>.<adresse en base64url>`.
 *
 * Un seul segment de chemin, sans `&` ni `=` : il se recopie tel quel dans un
 * attribut HTML comme dans un `url()` CSS, sans échappement à réussir.
 */
export function jetonImage(url: string, expiration: number, signer: Signer): string {
  return `${expiration}.${signer(`mail-image:${expiration}:${url}`)}.${base64url(url)}`;
}

/**
 * L'adresse d'image que porte un jeton, s'il est intact et pas expiré.
 *
 * `memeSignature` compare à temps constant (fourni par l'appelant, comme le
 * calcul). L'adresse est re-contrôlée par `adresseImageAcceptable` : la
 * signature prouve que NOUS l'avons émise, pas qu'elle reste acceptable si la
 * règle s'est durcie depuis.
 */
export function lireJeton(
  jeton: string,
  maintenant: number,
  signer: Signer,
  memeSignature: (a: string, b: string) => boolean,
): URL | null {
  const morceaux = jeton.split(".");
  if (morceaux.length !== 3) return null;
  const [exp, signature, code] = morceaux;
  if (!/^\d{1,8}$/.test(exp) || !/^[0-9a-f]+$/.test(signature) || !/^[A-Za-z0-9_-]+$/.test(code)) {
    return null;
  }
  const expiration = Number(exp);
  if (expiration < Math.floor(maintenant / JOUR)) return null;
  const url = Buffer.from(code, "base64url").toString("utf8");
  if (!memeSignature(signer(`mail-image:${expiration}:${url}`), signature)) return null;
  return adresseImageAcceptable(url);
}

// ── Images rangées dans le message (pièces jointes) ────────────────────────

/**
 * Qui lit, et quel fichier : ce que porte le jeton d'une image intégrée.
 *
 * ── Pourquoi un second genre de jeton ───────────────────────────────────────
 *
 * Un logo de signature voyage DANS le message (`cid:`). À la réception, Frappe
 * le range comme pièce jointe (`File`) et remplace `cid:…` par son adresse
 * locale, `/private/files/logo.png?fid=<File>` ou `/files/logo.png`. Le cadre
 * du message ne peut pas la charger : sa CSP ne l'admet pas, et son origine
 * opaque ne transmet pas le cookie de session qu'exige
 * `/api/mail/piece-jointe/…`.
 *
 * Contrairement à une image distante, ce fichier n'est PAS public : c'est une
 * pièce jointe d'un message privé. Le jeton nomme donc la personne et
 * l'entreprise, et le serveur REVÉRIFIE à chaque demande que cette personne
 * peut encore lire le message (`servirPieceJointe`, `comptesAutorises`). La
 * signature prouve que NOUS avons émis l'adresse ; elle ne remplace pas le
 * droit, qui peut avoir été retiré depuis.
 */
export interface RefPiece {
  tenantId: string;
  userId: string;
  fileId: string;
}

/** Une pièce jointe du message affiché : son `File` et son `file_url`. */
export interface FichierDuMessage {
  id: string;
  url: string;
}

const PREFIXE_PIECE = "p";

/**
 * Le jeton d'une image intégrée : `p.<expiration>.<signature>.<référence>`.
 *
 * Quatre morceaux, là où celui d'une image distante en a trois : `lireJeton`
 * refuse donc un jeton de pièce, et `lireJetonPiece` un jeton d'image —
 * d'autant que les signatures portent des préfixes différents.
 */
export function jetonPiece(ref: RefPiece, expiration: number, signer: Signer): string {
  const code = base64url(JSON.stringify([ref.tenantId, ref.userId, ref.fileId]));
  return `${PREFIXE_PIECE}.${expiration}.${signer(`mail-piece:${expiration}:${code}`)}.${code}`;
}

/** La référence que porte un jeton de pièce, s'il est intact et pas expiré. */
export function lireJetonPiece(
  jeton: string,
  maintenant: number,
  signer: Signer,
  memeSignature: (a: string, b: string) => boolean,
): RefPiece | null {
  const morceaux = jeton.split(".");
  if (morceaux.length !== 4 || morceaux[0] !== PREFIXE_PIECE) return null;
  const [, exp, signature, code] = morceaux;
  if (!/^\d{1,8}$/.test(exp) || !/^[0-9a-f]+$/.test(signature) || !/^[A-Za-z0-9_-]+$/.test(code)) {
    return null;
  }
  const expiration = Number(exp);
  if (expiration < Math.floor(maintenant / JOUR)) return null;
  if (!memeSignature(signer(`mail-piece:${expiration}:${code}`), signature)) return null;
  let valeur: unknown;
  try {
    valeur = JSON.parse(Buffer.from(code, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!Array.isArray(valeur) || valeur.length !== 3 || !valeur.every((v) => typeof v === "string" && v)) {
    return null;
  }
  const [tenantId, userId, fileId] = valeur as string[];
  return { tenantId, userId, fileId };
}

/** Un chemin décodé, pour comparer `logo%20bleu.png` et `logo bleu.png`. */
function cheminDecode(chemin: string): string {
  try {
    return decodeURIComponent(chemin);
  } catch {
    return chemin;
  }
}

/**
 * Le `File` qu'une adresse du message désigne, parmi SES pièces jointes.
 *
 * N'accepte que les chemins RELATIFS que Frappe écrit (`/files/…`,
 * `/private/files/…`). `?fid=` (Frappe 15, `File.unique_url`) désigne le
 * fichier sans ambiguïté ; sans lui, on compare au `file_url`.
 *
 * ⚠️  Jamais une adresse absolue : `https://ailleurs.fr/files/logo.png` est une
 *     image de l'expéditeur, pas la nôtre — elle suit le relais distant.
 * ⚠️  Uniquement les fichiers de CE message. La déduplication de Frappe fait
 *     partager un même `file_url` à plusieurs `File` ; on ne prend jamais
 *     celui d'un autre message, même quand les octets sont identiques.
 */
export function fichierDesigne(brute: string, fichiers: FichierDuMessage[]): string | null {
  const texte = brute.trim();
  if (!/^\/(private\/)?files\//.test(texte)) return null;
  const [cheminBrut, requete = ""] = texte.split("#")[0].split("?");
  const fid = new URLSearchParams(requete).get("fid");
  if (fid) return fichiers.some((f) => f.id === fid) ? fid : null;
  const chemin = cheminDecode(cheminBrut);
  return fichiers.find((f) => cheminDecode(f.url.split("?")[0]) === chemin)?.id ?? null;
}

// ── Réécriture du HTML ─────────────────────────────────────────────────────

/** Transforme une adresse d'image en adresse du relais, ou `null` (laissée telle quelle). */
export type Relayer = (url: string) => string | null;

/**
 * Un relayeur prêt à l'emploi : adresse acceptée → `<origine>/api/mail/image/<jeton>`.
 */
export function relayeur(
  origine: string,
  maintenant: number,
  signer: Signer,
  /** Les pièces jointes du message, et qui le lit : pour ses images intégrées. */
  pieces?: { tenantId: string; userId: string; fichiers: FichierDuMessage[] },
): Relayer {
  const expiration = expirationDepuis(maintenant);
  return (brute) => {
    if (pieces) {
      const fileId = fichierDesigne(brute, pieces.fichiers);
      if (fileId) {
        const ref = { tenantId: pieces.tenantId, userId: pieces.userId, fileId };
        return `${origine}${CHEMIN_RELAIS}${jetonPiece(ref, expiration, signer)}`;
      }
    }
    const url = adresseImageAcceptable(brute);
    return url ? `${origine}${CHEMIN_RELAIS}${jetonImage(url.href, expiration, signer)}` : null;
  };
}

const ENTITES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };

/** Décode les entités d'une valeur d'attribut, comme le navigateur le ferait. */
function decoderEntites(texte: string): string {
  return texte.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (tout, nom: string) => {
    if (nom[0] === "#") {
      const code = nom[1] === "x" || nom[1] === "X" ? parseInt(nom.slice(2), 16) : parseInt(nom.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : tout;
    }
    return ENTITES[nom.toLowerCase()] ?? tout;
  });
}

function echapperAttribut(texte: string): string {
  return texte.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/** Réécrit les `url(…)` d'une feuille de style ou d'un attribut `style` déjà décodé. */
function reecrireUrlCss(css: string, relayer: Relayer): string {
  return css.replace(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi, (tout, _q, adresse: string) => {
    const relais = relayer(adresse);
    return relais ? `url(${relais})` : tout;
  });
}

/** Une dimension en pixels lue dans un attribut (`1`, `1px`), ou `null`. */
function dimension(valeur: string | undefined): number | null {
  if (valeur === undefined) return null;
  const m = valeur.trim().match(/^(\d+(?:\.\d+)?)(px)?$/i);
  return m ? Number(m[1]) : null;
}

/**
 * Une image qui se DÉCLARE mouchard : minuscule (au plus 2 × 2 pixels, ou une
 * dimension nulle) ou cachée. Elle n'a rien à montrer ; la retirer évite au
 * moins ces signaux-là.
 */
export function estPixelEspion(attributs: Record<string, string>): boolean {
  const style = (attributs.style ?? "").toLowerCase().replace(/\s+/g, "");
  if (/display:none|visibility:hidden|opacity:0(?![.\d])/.test(style)) return true;
  if ("hidden" in attributs) return true;
  const l = dimension(attributs.width) ?? dimension(style.match(/(?:^|;)(?:max-)?width:([\d.]+px)/)?.[1]);
  const h = dimension(attributs.height) ?? dimension(style.match(/(?:^|;)(?:max-)?height:([\d.]+px)/)?.[1]);
  if (l === 0 || h === 0) return true;
  return l !== null && h !== null && l <= 2 && h <= 2;
}

const BALISE = /<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUT = /(\s+)([^\s"'<>\/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * Le HTML d'un message, ses images redirigées vers le relais.
 *
 * Touche : `src` des `<img>`, `background` (tableaux des lettres
 * d'information), `url(…)` des attributs `style` et des blocs `<style>`.
 * Retire : les pixels qui se déclarent comme tels, et `srcset` — le navigateur
 * le préfère à `src`, et la CSP le bloquerait de toute façon : sans ce retrait,
 * l'image resterait cassée.
 *
 * ⚠️  Ce n'est PAS un désinfecteur, et il n'a pas à l'être : le message reste
 *     dans le bac à sable sans script, sous une CSP qui refuse toute image hors
 *     du relais. Une balise mal lue ici donne une image absente, rien de plus.
 */
export function reecrireImages(html: string, relayer: Relayer): string {
  const avecStyles = html.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_t, ouvre: string, css: string, ferme: string) => ouvre + reecrireUrlCss(css, relayer) + ferme,
  );

  return avecStyles.replace(BALISE, (balise, nomBrut: string, attributsBruts: string) => {
    const nom = nomBrut.toLowerCase();
    if (!attributsBruts.trim()) return balise;

    const valeurs: Record<string, string> = {};
    for (const m of attributsBruts.matchAll(ATTRIBUT)) {
      valeurs[m[2].toLowerCase()] = decoderEntites(m[4] ?? m[5] ?? m[6] ?? "");
    }
    if (nom === "img" && estPixelEspion(valeurs)) return "";

    const attributs = attributsBruts.replace(ATTRIBUT, (tout, espace: string, nomAttr: string, egal?: string) => {
      const cle = nomAttr.toLowerCase();
      if (egal === undefined) return tout;
      const valeur = valeurs[cle] ?? "";
      if (cle === "srcset" && (nom === "img" || nom === "source")) return "";
      if ((cle === "src" && nom === "img") || cle === "background") {
        const relais = relayer(valeur);
        return relais ? `${espace}${nomAttr}="${echapperAttribut(relais)}"` : tout;
      }
      if (cle === "style" && /url\(/i.test(valeur)) {
        const css = reecrireUrlCss(valeur, relayer);
        return css === valeur ? tout : `${espace}${nomAttr}="${echapperAttribut(css)}"`;
      }
      return tout;
    });
    return `<${nomBrut}${attributs}>`;
  });
}

// ── Ce que le relais accepte de servir ─────────────────────────────────────

/**
 * Le type d'une image, reconnu à ses PREMIERS OCTETS — jamais à l'en-tête de
 * l'expéditeur, qui dit ce qu'il veut.
 *
 * ⚠️  SVG volontairement absent : c'est un document, qui peut porter du script.
 *     Servi depuis notre origine et ouvert directement, il s'exécuterait avec
 *     le cookie de session à portée. Les messageries ne l'affichent pas non plus.
 */
export function typeImage(octets: Uint8Array): string | null {
  const o = octets;
  const texte = (debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));
  if (o.length >= 8 && o[0] === 0x89 && texte(1, 4) === "PNG") return "image/png";
  if (o.length >= 3 && o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "image/jpeg";
  if (o.length >= 6 && (texte(0, 6) === "GIF87a" || texte(0, 6) === "GIF89a")) return "image/gif";
  if (o.length >= 12 && texte(0, 4) === "RIFF" && texte(8, 12) === "WEBP") return "image/webp";
  if (o.length >= 12 && texte(4, 8) === "ftyp" && /^avi[fs]$/.test(texte(8, 12))) return "image/avif";
  if (o.length >= 2 && texte(0, 2) === "BM") return "image/bmp";
  if (o.length >= 4 && o[0] === 0 && o[1] === 0 && o[2] === 1 && o[3] === 0) return "image/x-icon";
  return null;
}
