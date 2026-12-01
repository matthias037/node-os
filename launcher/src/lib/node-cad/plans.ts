import "server-only";

import { MISTRAL } from "@/lib/node-cad/ia";
import { LECTURE_PLAN } from "@/lib/node-cad/ia-aide";

/**
 * Un plan joint en image (JPG, PNG) : ce que le serveur ajoute pour que NØDE IA le lise sans
 * rien inventer.
 *
 * ── Pourquoi (banc du 25/10/2026, Mistral Large, un plan de carter A3 en 904 × 636) ─────────
 *
 * Envoyé seul, le plan donne les cotes simples (134,5, 152, 86,5), mais la matière, la masse et
 * les alésages sont inventés (A316 pour AS7G, 1,741 kg pour 3,041, des Ø25 H6 et des M6 absents
 * du plan). L'OCR de Mistral lit le cartouche presque juste, pas les cotes des vues. Les vues
 * recadrées et agrandies se lisent mieux, sauf les cotes écrites à la verticale (presque tous
 * les diamètres d'une coupe) : tournée d'un quart de tour, la même vue les donne. D'où, pour une
 * image qui ressemble à un plan : le texte de l'OCR, chaque vue (l'OCR rend leurs cadres)
 * agrandie droite puis tournée, et une réponse sans outil : le relevé, que la personne confirme
 * avant toute modélisation. Les petits chiffres des écarts restent trop fins (Mistral découpe
 * l'image en carrés de 28 px, jusqu'à ~1 540 px de côté) : le relevé dit seulement qu'il y en a.
 *
 * ── Pourquoi ici et pas dans NØDE CAD ───────────────────────────────────────────────────────
 *
 * Le serveur prépare déjà ce que Mistral reçoit (`corpsPourMistral`) : la lecture vaut pour
 * toutes les versions de l'application, sans en publier une nouvelle. Elle ne s'ajoute qu'à la
 * requête qui apporte l'image ; les tours suivants renvoient la conversation de l'application,
 * sans ces vues : elles ne se paient qu'une fois.
 */

/** Les images d'un message lues comme des plans, au plus. */
export const MAX_PLANS = 2;
/** Les images d'une requête, conversation comprise, au plus : au-delà, Mistral la refuse. */
export const MAX_IMAGES = 8;
/** Le grand côté d'une vue agrandie, en pixels (~1 400 : mesuré lisible sur le banc). */
export const COTE_VUE = 1400;
/** L'agrandissement au plus : au-delà, un petit détail devient flou sans rien gagner. */
const AGRANDI_MAX = 4;
/** Le texte de l'OCR transmis, au plus. */
const MAX_TEXTE_OCR = 8_000;

type Cadre = { top_left_x?: unknown; top_left_y?: unknown; bottom_right_x?: unknown; bottom_right_y?: unknown };

/** Ce que l'OCR de Mistral rend pour une image (les seuls champs lus ici). */
export interface LectureOcr {
  pages?: Array<{
    markdown?: unknown;
    dimensions?: { width?: unknown; height?: unknown };
    /** Les dessins de la page : sur un plan, ses vues (le cartouche, lui, est lu en texte). */
    images?: Cadre[];
  }>;
}

/** Lit une image en `data:` ; `null` si elle n'a pas pu l'être. */
export type Ocr = (dataUrl: string) => Promise<LectureOcr | null>;

type Sharp = typeof import("sharp").default;

/** sharp (déjà dans l'image du serveur, pour Next), chargé au premier plan ; `null` s'il manque. */
let sharpCharge: Promise<Sharp | null> | null = null;
function chargerSharp(): Promise<Sharp | null> {
  sharpCharge ??= import("sharp").then(
    (m) => m.default,
    (err) => {
      console.error("[node-cad ia] sharp manque : les plans joints partent sans être lus par le serveur.", err);
      return null;
    },
  );
  return sharpCharge;
}

/** L'adresse `data:` d'une partie image d'un message (`{image_url: "…"}` ou `{image_url: {url}}`). */
function urlDImage(partie: unknown): string | null {
  const p = partie as { type?: unknown; image_url?: unknown };
  if (p?.type !== "image_url") return null;
  const url = typeof p.image_url === "string" ? p.image_url : (p.image_url as { url?: unknown } | null)?.url;
  return typeof url === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(url) ? url : null;
}

/** Les images déjà dans la requête, tous messages confondus (photos jointes, rendus d'outils). */
function imagesDans(messages: unknown[]): number {
  return messages.reduce<number>((n, m) => {
    const contenu = (m as { content?: unknown })?.content;
    return n + (Array.isArray(contenu) ? contenu.filter((p) => (p as { type?: unknown })?.type === "image_url").length : 0);
  }, 0);
}

/**
 * Une image claire et presque sans couleur, comme un plan (un rendu sur fond sombre ou une photo
 * en couleurs, non) : seules celles-là vont à l'OCR, qui décide.
 */
export async function clairEtSansCouleur(sharp: Sharp, image: Buffer): Promise<boolean> {
  const { data } = await sharp(image)
    .flatten({ background: "#ffffff" })
    .normalise()
    .resize(256, 256, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let clairs = 0;
  let colores = 0;
  for (let i = 0; i + 2 < data.length; i += 3) {
    const haut = Math.max(data[i], data[i + 1], data[i + 2]);
    const bas = Math.min(data[i], data[i + 1], data[i + 2]);
    if (bas > 200) clairs++;
    if (haut - bas > 60) colores++;
  }
  const n = Math.max(1, data.length / 3);
  return clairs / n >= 0.5 && colores / n <= 0.1;
}

/** Ce qui, dans le texte lu par l'OCR, signe un plan : trois de ces repères au moins. */
const REPERES_PLAN = [
  /[ÉE]CHELLE|\bSCALE\b/i,
  /MATI[ÈE]RE|MAT[ÉE]RIAU|MATERIAL/i,
  /TOL[ÉE]RANCE/i,
  /\bMASSE\b|\bMASS\b|\bPOIDS\b|\bWEIGHT\b/i,
  /\bCOUPE\b|\bSECTION\b/i,
  /D[ÉE]TAIL/i,
  /\bFORMAT\b/i,
  /DESSIN[ÉE]|\bDRAWN\b/i,
  /\bFEUILLE\b|\bSHEET\b/i,
  /PROJECTION/i,
  /[Ø⌀∅]/,
  /±/,
];

export function ressembleAUnPlan(texte: string): boolean {
  return REPERES_PLAN.filter((r) => r.test(texte)).length >= 3;
}

/** Le texte de la première page lue, sans les renvois aux images (`![img-0.jpeg](img-0.jpeg)`). */
export function texteDuPlan(lecture: LectureOcr): string {
  const markdown = lecture.pages?.[0]?.markdown;
  const texte = (typeof markdown === "string" ? markdown : "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return texte.length > MAX_TEXTE_OCR ? `${texte.slice(0, MAX_TEXTE_OCR)}\n(… texte coupé)` : texte;
}

/** Des matières courantes d'atelier, telles qu'un cartouche les écrit. */
const MATIERES = [
  ...["AS7G", "AS7G03", "AS7G06", "AS9U3", "AS10G", "AS12", "AS13", "AU4G", "AU4G1", "AU2GN", "AG3", "AG5", "AZ5GU", "2017A", "2024", "5083", "5754", "6060", "6061", "6082", "7075"],
  ...["S235", "S275", "S355", "E24", "E36", "C35", "C45", "XC18", "XC38", "XC48", "42CrMo4", "25CrMo4", "35NCD16", "16NC6", "16MnCr5", "100Cr6", "Z38CDV5"],
  ...["304", "304L", "316", "316L", "Z2CN18-10", "Z6CN18-09", "Z2CND17-12", "X5CrNi18-10", "X2CrNiMo17-12-2", "FGL250", "FGS400", "CuZn39Pb3", "CuSn8", "CuSn12", "UZ39Pb2"],
];
/** Les caractères que l'OCR confond, ramenés à un seul : un 7 lu T, un 0 lu O… */
const CONFUSIONS: Record<string, string> = { T: "7", O: "0", S: "5", I: "1", B: "8", Z: "2", G: "6" };
const confondu = (mot: string) => mot.toUpperCase().replace(/[TOSIBZG]/g, (c) => CONFUSIONS[c]);
const MATIERE_DE = new Map(MATIERES.map((m) => [confondu(m), m]));
const CONNUES = new Set(MATIERES.map((m) => m.toUpperCase()));

/**
 * Les mots du texte lu qui ne désignent aucune matière, mais une matière courante avec un
 * caractère confondu : « ASTG » pour AS7G (banc du 25/10/2026, l'OCR l'a toujours lu ainsi, et le
 * modèle a « corrigé » une fois en AISI 304). La note est donnée au modèle telle quelle.
 */
export function matieresMalLues(texte: string): string[] {
  const notes = new Set<string>();
  for (const mot of texte.split(/[\s|]+/).map((m) => m.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))) {
    if (mot.length < 4 || CONNUES.has(mot.toUpperCase())) continue;
    const proche = MATIERE_DE.get(confondu(mot));
    if (proche) notes.add(`« ${mot} » ne désigne aucune matière connue : ${proche} ? (caractère mal lu par l'OCR)`);
  }
  return [...notes];
}

/** Une zone d'image, en pixels : [x0, y0, x1, y1]. */
type Zone = [number, number, number, number];

/**
 * Les zones à agrandir, les plus grandes d'abord : les dessins que l'OCR a repérés (les vues),
 * avec une marge pour les cotes qui débordent ; sans eux, quatre quarts qui se chevauchent.
 */
export function zonesDuPlan(largeur: number, hauteur: number, lecture: LectureOcr): Zone[] {
  const page = lecture.pages?.[0];
  const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const sx = largeur / (nombre(page?.dimensions?.width) || largeur);
  const sy = hauteur / (nombre(page?.dimensions?.height) || hauteur);
  const marge = 0.04 * Math.max(largeur, hauteur);
  const surface = largeur * hauteur;
  const cadres = (page?.images ?? [])
    .map((c): Zone => [
      Math.max(0, Math.floor(nombre(c?.top_left_x) * sx - marge)),
      Math.max(0, Math.floor(nombre(c?.top_left_y) * sy - marge)),
      Math.min(largeur, Math.ceil(nombre(c?.bottom_right_x) * sx + marge)),
      Math.min(hauteur, Math.ceil(nombre(c?.bottom_right_y) * sy + marge)),
    ])
    // Une zone minuscule (un logo) ou presque toute la page n'agrandit rien d'utile.
    .filter(([x0, y0, x1, y1]) => [x0, y0, x1, y1].every(Number.isFinite) && (x1 - x0) * (y1 - y0) > 0.01 * surface && (x1 - x0) * (y1 - y0) < 0.6 * surface);
  const zones: Zone[] =
    cadres.length > 0
      ? cadres
      : [
          [0, 0, 0.6, 0.6],
          [0.4, 0, 1, 0.6],
          [0, 0.4, 0.6, 1],
          [0.4, 0.4, 1, 1],
        ].map(([a, b, c, d]) => [Math.round(a * largeur), Math.round(b * hauteur), Math.round(c * largeur), Math.round(d * hauteur)]);
  return zones.sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
}

/** Une vue agrandie : sa zone (1, 2… dans l'ordre de lecture), tournée ou non, en JPEG (base64). */
export interface Vue {
  zone: number;
  tournee: boolean;
  jpeg: string;
}

/**
 * Les vues d'un plan, `budget` images au plus : chaque zone agrandie jusqu'à {@link COTE_VUE},
 * droite pour les cotes horizontales, puis tournée d'un quart de tour pour les verticales (les
 * plus grandes zones d'abord), rendues dans l'ordre de lecture.
 */
export async function vuesDuPlan(sharp: Sharp, image: Buffer, lecture: LectureOcr, budget: number): Promise<Vue[]> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  const zones = zonesDuPlan(width, height, lecture).slice(0, Math.max(0, budget));
  const tournees = new Set(zones.slice(0, Math.max(0, budget - zones.length)));
  zones.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const vues: Vue[] = [];
  for (const [i, zone] of zones.entries()) {
    const [x0, y0, x1, y1] = zone;
    const facteur = Math.min(AGRANDI_MAX, COTE_VUE / Math.max(x1 - x0, y1 - y0));
    const agrandie = await sharp(image)
      .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
      .resize(Math.round((x1 - x0) * facteur), Math.round((y1 - y0) * facteur), { kernel: "lanczos3" })
      .flatten({ background: "#ffffff" })
      .toBuffer();
    vues.push({ zone: i + 1, tournee: false, jpeg: (await sharp(agrandie).jpeg({ quality: 88 }).toBuffer()).toString("base64") });
    // Une cote verticale se lit de bas en haut : un quart de tour à droite la met à l'horizontale.
    if (tournees.has(zone)) {
      vues.push({ zone: i + 1, tournee: true, jpeg: (await sharp(agrandie).rotate(90).jpeg({ quality: 88 }).toBuffer()).toString("base64") });
    }
  }
  return vues;
}

/**
 * La requête, son dernier message lu s'il vient de la personne et porte un plan : derrière ses
 * images, le relevé à faire ({@link LECTURE_PLAN}), le texte de l'OCR et les vues agrandies, et
 * aucun outil pour cette réponse. Rend aussi les pages lues par l'OCR, à compter sur le compte.
 * Une image qui n'est pas un plan, ou une lecture en échec, laisse le message tel quel.
 */
export async function avecPlansLus(corps: Record<string, unknown>, ocr: Ocr): Promise<{ corps: Record<string, unknown>; pages: number; plans: number }> {
  const messages = Array.isArray(corps.messages) ? corps.messages : [];
  const dernier = messages.at(-1) as { role?: unknown; content?: unknown } | undefined;
  if (dernier?.role !== "user" || !Array.isArray(dernier.content)) return { corps, pages: 0, plans: 0 };
  const images = dernier.content.map(urlDImage).filter((u): u is string => u !== null).slice(0, MAX_PLANS);
  if (images.length === 0) return { corps, pages: 0, plans: 0 };
  const sharp = await chargerSharp();
  if (!sharp) return { corps, pages: 0, plans: 0 };

  let pages = 0;
  let plans = 0;
  let budget = MAX_IMAGES - imagesDans(messages);
  const ajouts: unknown[] = [];
  for (const [n, url] of images.entries()) {
    const image = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    if (!(await clairEtSansCouleur(sharp, image).catch(() => false))) continue;
    const lecture = await ocr(url).catch(() => null);
    if (!lecture) continue;
    pages++;
    const texte = texteDuPlan(lecture);
    if (!ressembleAUnPlan(texte)) continue;
    // Deux plans : la moitié des images qui restent pour le premier.
    const vues = await vuesDuPlan(sharp, image, lecture, n === 0 && images.length > 1 ? Math.floor(budget / 2) : budget).catch(() => [] as Vue[]);
    budget -= vues.length;
    plans++;
    const quel = images.length > 1 ? ` (image ${n + 1})` : "";
    const notes = matieresMalLues(texte).map((n) => `\n(Note : ${n}.)`).join("");
    ajouts.push({ type: "text", text: `### Texte du plan${quel} lu par l'OCR (fiable pour le cartouche, pas pour les cotes des vues)\n${texte}${notes}` });
    for (const vue of vues) {
      const legende = vue.tournee
        ? `Zone ${vue.zone} du plan${quel}, tournée d'un quart de tour : ses cotes verticales s'y lisent à l'horizontale.`
        : `Zone ${vue.zone} du plan${quel}, agrandie.`;
      ajouts.push({ type: "text", text: legende }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${vue.jpeg}` } });
    }
  }
  if (plans === 0) return { corps, pages, plans };
  // Les règles du relevé après les images : derrière sept images, celles d'avant étaient oubliées.
  const lu = { ...dernier, content: [...dernier.content, ...ajouts, { type: "text", text: LECTURE_PLAN }] };
  const sortie: Record<string, unknown> = { ...corps, messages: [...messages.slice(0, -1), lu] };
  // Le relevé d'abord : la personne le confirme avant que rien ne soit modélisé. Une copie, pas
  // une rédaction : sans hasard.
  if (sortie.tools) sortie.tool_choice = "none";
  sortie.temperature = 0;
  return { corps: sortie, pages, plans };
}

/**
 * Un écart collé à une cote (« 27,35 ±0,05 », « 28,5⁺⁰·⁰⁵ », « 152 -0,08 ») : banc du 25/10/2026,
 * Mistral Large en écrit dans la colonne Cote du relevé une fois sur deux, consigne ou pas,
 * le plus souvent la tolérance générale. Ces chiffres sont trop fins pour ses images : la colonne
 * Écarts dit seulement qu'il y en a.
 */
const ECART_COLLE =
  /(?<=[\d)])\s*(?:±\s*\d[\d.,]*|\(\s*[+\-−±][^)]*\)|[+\-−]\s*\d+[.,]\d+(?:\s*\/\s*[+\-−]?\s*\d+(?:[.,]\d+)?)?(?![\p{L}\d])|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻·]+)/gu;

/** Le relevé d'un plan, sans les écarts que le modèle a collés aux cotes de ses tableaux. */
export function releveSansEcarts(contenu: string): string {
  return contenu
    .split("\n")
    .map((ligne) => {
      const cellules = /^(\|)([^|]*)(\|.*\|\s*)$/.exec(ligne);
      if (!cellules) return ligne;
      const cote = cellules[2].replace(ECART_COLLE, "");
      return cote.trim() && cote !== cellules[2] ? `${cellules[1]}${cote}${cellules[3]}` : ligne;
    })
    .join("\n");
}

/** La réponse de Mistral au relevé d'un plan (`chat.completion` en JSON), son texte passé par {@link releveSansEcarts}. */
export function reponseDuReleve(texte: string): string {
  try {
    const v = JSON.parse(texte) as { choices?: Array<{ message?: { content?: unknown } }> };
    const message = v.choices?.[0]?.message;
    if (!message || typeof message.content !== "string") return texte;
    message.content = releveSansEcarts(message.content);
    return JSON.stringify(v);
  } catch {
    return texte;
  }
}

/** L'OCR de Mistral sur une image en `data:` (jamais une adresse : le serveur ne va rien chercher). */
export function ocrMistral(cle: string): Ocr {
  return async (dataUrl) => {
    if (!dataUrl.startsWith("data:image/")) return null;
    try {
      const reponse = await fetch(`${MISTRAL}/ocr`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cle}` },
        body: JSON.stringify({ model: "mistral-ocr-latest", document: { type: "image_url", image_url: dataUrl } }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!reponse.ok) {
        console.error(`[node-cad ia] OCR d'un plan : Mistral a répondu ${reponse.status}.`);
        return null;
      }
      return (await reponse.json()) as LectureOcr;
    } catch (err) {
      console.error("[node-cad ia] OCR d'un plan injoignable.", err instanceof Error ? err.name : err);
      return null;
    }
  };
}
