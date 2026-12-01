import "server-only";

import { inflateSync } from "node:zlib";

/**
 * D'un fichier téléchargé à du TEXTE, par parties.
 *
 * ── Pourquoi par parties ────────────────────────────────────────────────────
 *
 * Ce que l'assistant lit reste dans la conversation, et repart au modèle à
 * chaque tour : un contrat de quarante pages rendu d'un bloc coûterait cher à
 * chaque question suivante, pour un texte dont on ne voulait qu'un article. Un
 * fichier se lit donc par tranches — la première d'abord, la suite à la
 * demande — et chaque réponse dit où l'on en est.
 *
 * ── Un PDF se paie à la PAGE ────────────────────────────────────────────────
 *
 * Il est lu par le service de lecture de documents (le même que pour un
 * fichier joint : un extracteur local ne verrait rien d'un PDF numérisé), qui
 * facture chaque page traitée. On ne lui envoie donc QUE les pages de la
 * tranche demandée (`pages`, comptées à partir de zéro — relevé dans la
 * documentation de Mistral le 10/10/2026). Il faut pour cela savoir combien le
 * document en compte : `pagesDuPdf` le lit dans sa structure, sans l'envoyer
 * nulle part.
 *
 * ⚠️  Ce module ne touche ni au réseau ni à la base : le service de lecture
 *     lui est PASSÉ (`Ocr`), ce qui permet de l'éprouver sans rien payer.
 */

export type NatureDeFichier = "pdf" | "tableur" | "csv" | "texte" | "word";

/** Caractères rendus par tranche, pour tout ce qui n'est pas un PDF. */
export const CARACTERES_PAR_PARTIE = 20_000;
/** Pages envoyées au service de lecture par tranche de PDF — donc ce qu'une lecture peut coûter au plus. */
export const PAGES_PAR_PARTIE = 6;
/** Ce qu'on garde du texte d'une tranche de PDF : six pages très denses le dépassent rarement. */
const TEXTE_DE_PDF_MAX = 28_000;
/** Au-delà, on ne lit plus : cent vingt pages, ou quatre cent mille caractères. */
export const PARTIES_MAX = 20;
/** Lignes gardées par feuille d'un classeur. */
const LIGNES_PAR_FEUILLE = 3000;
/** Ce qu'un document Word peut peser une fois décompressé. Au-delà, ce n'est pas un document : c'est une bombe. */
const XML_MAX = 24 * 1024 * 1024;

/** Les formats lus, dits à la personne quand un fichier n'en est pas. */
export const FORMATS_LUS = "PDF, Word (.docx), Excel (.xlsx), CSV, texte, Google Docs, Sheets et Slides";

const PAR_EXTENSION: Readonly<Record<string, NatureDeFichier>> = {
  ".pdf": "pdf",
  ".xlsx": "tableur",
  ".csv": "csv",
  ".tsv": "csv",
  ".txt": "texte",
  ".md": "texte",
  ".docx": "word",
};

const PAR_TYPE: Readonly<Record<string, NatureDeFichier>> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "tableur",
  "text/csv": "csv",
  "text/tab-separated-values": "csv",
  "text/plain": "texte",
  "text/markdown": "texte",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
};

/** Ce que nous savons lire de ce fichier, d'après son nom puis d'après son type — ou `null`. */
export function natureDuFichier(nom: string, type: string | null): NatureDeFichier | null {
  const point = nom.lastIndexOf(".");
  const extension = point === -1 ? "" : nom.slice(point).toLowerCase();
  const parNom = PAR_EXTENSION[extension];
  if (parNom) return parNom;
  const parType = type ? PAR_TYPE[type.split(";")[0].trim().toLowerCase()] : undefined;
  return parType ?? null;
}

export type MotifDIllisibilite =
  /** Un format que nous ne lisons pas. */
  | "format"
  /** Le fichier ne contient pas de texte. */
  | "vide"
  /** Ce n'est pas ce que son nom annonce, ou il est abîmé, ou protégé. */
  | "contenu"
  /** La tranche demandée n'existe pas. */
  | "partie"
  /** Le service de lecture des PDF n'a pas abouti. */
  | "service";

export class LectureImpossible extends Error {
  readonly motif: MotifDIllisibilite;
  /** Ce que le service de lecture a dit, quand c'est lui. Déjà écrit pour être lu par une personne. */
  readonly detail: string | null;
  constructor(motif: MotifDIllisibilite, detail: string | null = null) {
    super(`Lecture impossible (${motif}).`);
    this.name = "LectureImpossible";
    this.motif = motif;
    this.detail = detail;
  }
}

/** Le service qui lit les pages d'un PDF. `pages` : leurs numéros, comptés à partir de ZÉRO. */
export type Ocr = (octets: Uint8Array, nom: string, pages: readonly number[]) => Promise<{ texte: string; pagesTraitees: number }>;

export interface FichierLu {
  nature: NatureDeFichier;
  texte: string;
  /** La tranche rendue, comptée à partir de 1. */
  partie: number;
  /** Combien il y en a — `null` pour un PDF dont on n'a pas su compter les pages. */
  parties: number | null;
  /** Il reste à lire après cette tranche. */
  suite: boolean;
  /** Pour un PDF : les pages de cette tranche (à partir de 1), et le total quand on le connaît. */
  pages?: { de: number; a: number; sur: number | null };
  /** Pages envoyées au service de lecture : ce qui se paie. */
  pagesPayees: number;
  /** Une partie du contenu a été laissée de côté (classeur trop long, pages trop denses). */
  coupe: boolean;
}

// ── Les pages d'un PDF, comptées sans l'envoyer nulle part ──────────────────

/** Où s'ouvre le dictionnaire qui contient cette position — ou -1. */
function ouvertureDuDictionnaire(source: string, position: number): number {
  let profondeur = 0;
  const borne = Math.max(0, position - 400_000);
  for (let i = position - 1; i > borne; i--) {
    if (source[i] === ">" && source[i - 1] === ">") {
      profondeur++;
      i--;
    } else if (source[i] === "<" && source[i - 1] === "<") {
      if (profondeur === 0) return i - 1;
      profondeur--;
      i--;
    }
  }
  return -1;
}

/** Où se ferme le dictionnaire ouvert à cette position — ou -1. */
function fermetureDuDictionnaire(source: string, ouverture: number): number {
  let profondeur = 0;
  const borne = Math.min(source.length - 1, ouverture + 1_000_000);
  for (let i = ouverture + 2; i < borne; i++) {
    if (source[i] === "<" && source[i + 1] === "<") {
      profondeur++;
      i++;
    } else if (source[i] === ">" && source[i + 1] === ">") {
      if (profondeur === 0) return i + 2;
      profondeur--;
      i++;
    }
  }
  return -1;
}

/** Les « /Count » des nœuds de pages écrits en clair dans ce texte. */
function comptesDePages(source: string): number[] {
  const comptes: number[] = [];
  const motif = /\/Type\s*\/Pages(?![A-Za-z])/g;
  for (let m = motif.exec(source); m; m = motif.exec(source)) {
    const ouverture = ouvertureDuDictionnaire(source, m.index);
    if (ouverture < 0) continue;
    const fermeture = fermetureDuDictionnaire(source, ouverture);
    if (fermeture < 0) continue;
    const compte = /\/Count\s+(\d{1,6})(?!\d)/.exec(source.slice(ouverture, fermeture));
    if (compte) comptes.push(Number(compte[1]));
  }
  return comptes;
}

/**
 * Combien de pages compte ce PDF — ou `null` si sa structure ne le dit pas
 * (document protégé, ou abîmé).
 *
 * L'arbre des pages d'un PDF porte, à sa racine, le nombre total de pages
 * (`/Type /Pages … /Count N`). Il est écrit en clair dans la plupart des
 * documents ; les autres le rangent dans des « flux d'objets » compressés, que
 * l'on ouvre ici pour l'y lire. Le plus grand compte trouvé est celui de la
 * racine.
 */
export function pagesDuPdf(octets: Uint8Array): number | null {
  // En latin-1 : un caractère par octet, ce qui permet de retrouver les octets d'un flux.
  const source = Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength).toString("latin1");
  let comptes = comptesDePages(source);

  if (comptes.length === 0) {
    const flux = /\/Type\s*\/ObjStm(?![A-Za-z])/g;
    let ouverts = 0;
    for (let m = flux.exec(source); m && ouverts < 600; m = flux.exec(source)) {
      const debut = /stream\r?\n/g;
      debut.lastIndex = m.index;
      const d = debut.exec(source);
      if (!d) break;
      const fin = source.indexOf("endstream", debut.lastIndex);
      if (fin < 0) break;
      ouverts++;
      try {
        const clair = inflateSync(Buffer.from(source.slice(debut.lastIndex, fin), "latin1"), { maxOutputLength: 8 * 1024 * 1024 });
        comptes = comptes.concat(comptesDePages(clair.toString("latin1")));
      } catch {
        // Un flux chiffré, ou compressé autrement : il ne dira rien.
      }
      flux.lastIndex = fin;
    }
  }

  const total = Math.max(0, ...comptes);
  return total >= 1 && total <= 50_000 ? total : null;
}

// ── Le texte d'un document Word ─────────────────────────────────────────────

const entite = (code: number): string => (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "");

/** Le texte du corps d'un document Word, d'après son XML : un paragraphe par ligne, une cellule par tabulation. */
export function texteDeWordXml(xml: string): string {
  return (
    xml
      // Ce qui n'est pas du texte à lire : le code d'un champ, et ce qu'une révision a SUPPRIMÉ.
      .replace(/<w:instrText\b[^>]*>[^<]*<\/w:instrText>/g, "")
      .replace(/<w:delText\b[^>]*>[^<]*<\/w:delText>/g, "")
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n")
      // Dans un tableau, le dernier paragraphe d'une cellule ne va pas à la ligne : c'est la cellule qui sépare.
      .replace(/<\/w:p>\s*<\/w:tc>/g, "</w:tc>")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<\/w:(?:p|tr)>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d{1,7});/g, (_, n: string) => entite(Number(n)))
      .replace(/&#x([0-9a-fA-F]{1,6});/g, (_, n: string) => entite(Number.parseInt(n, 16)))
      // En dernier : « &amp;lt; » doit rester « &lt; », pas devenir « < ».
      .replace(/&amp;/g, "&")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

async function texteDuWord(octets: Uint8Array): Promise<string> {
  const JSZip = (await import("jszip")).default;
  let entree: import("jszip").JSZipObject | null;
  try {
    entree = (await JSZip.loadAsync(octets)).file("word/document.xml");
  } catch {
    throw new LectureImpossible("contenu");
  }
  if (!entree) throw new LectureImpossible("contenu");

  // Décompressé au fil de l'eau, et abandonné au-delà de la borne : quelques
  // kilo-octets de zip peuvent en annoncer des gigas.
  const xml = await new Promise<string>((resoudre, rejeter) => {
    const morceaux: Buffer[] = [];
    let total = 0;
    const flux = entree.nodeStream("nodebuffer");
    flux.on("data", (m: Buffer) => {
      total += m.length;
      if (total > XML_MAX) {
        (flux as unknown as { destroy(): void }).destroy();
        rejeter(new LectureImpossible("contenu"));
        return;
      }
      morceaux.push(m);
    });
    flux.on("error", () => rejeter(new LectureImpossible("contenu")));
    flux.on("end", () => resoudre(Buffer.concat(morceaux).toString("utf8")));
  });
  return texteDeWordXml(xml);
}

// ── Le texte d'un classeur ──────────────────────────────────────────────────

function cellule(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    // Une formule : son RÉSULTAT, pas son expression.
    if (o.result !== undefined) return cellule(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.text !== undefined) return String(o.text).trim();
    return "";
  }
  return String(v).replace(/[\t\r\n]+/g, " ").trim();
}

async function texteDuClasseur(octets: Uint8Array): Promise<{ texte: string; coupe: boolean }> {
  const ExcelJS = (await import("exceljs")).default;
  const classeur = new ExcelJS.Workbook();
  try {
    await classeur.xlsx.load(Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength) as unknown as ArrayBuffer);
  } catch {
    throw new LectureImpossible("contenu");
  }
  const feuilles: string[] = [];
  let coupe = false;
  classeur.eachSheet((feuille) => {
    const lignes: string[] = [];
    feuille.eachRow({ includeEmpty: false }, (ligne) => {
      if (lignes.length >= LIGNES_PAR_FEUILLE) {
        coupe = true;
        return;
      }
      const valeurs = Array.isArray(ligne.values) ? ligne.values.slice(1) : [];
      const cellules = valeurs.map(cellule);
      // Les colonnes par des tabulations : un nom d'entreprise contient souvent une virgule.
      if (cellules.some((c) => c !== "")) lignes.push(cellules.join("\t"));
    });
    if (lignes.length > 0) feuilles.push(`### Feuille « ${feuille.name} »\n${lignes.join("\n")}`);
  });
  return { texte: feuilles.join("\n\n"), coupe };
}

// ── Le texte d'un fichier de texte ──────────────────────────────────────────

/** Le caractère que le décodage pose à la place d'un octet qui n'est pas de l'UTF-8. */
const REMPLACEMENT = String.fromCharCode(0xfffd);

/** Un fichier de texte, dans le bon alphabet. */
export function texteBrut(octets: Uint8Array): string {
  const tampon = Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength);
  // Un octet nul dans les premiers kilo-octets : ce n'est pas du texte.
  if (tampon.subarray(0, 4096).includes(0)) throw new LectureImpossible("contenu");
  let texte = tampon.toString("utf8");
  // Un export d'Excel en France est rarement en UTF-8 : beaucoup de caractères
  // de remplacement disent qu'il faut le relire comme Windows l'a écrit.
  const remplaces = texte.split(REMPLACEMENT).length - 1;
  if (remplaces > 0 && remplaces * 200 > texte.length) texte = new TextDecoder("windows-1252").decode(tampon);
  // `trim` retire aussi la marque d'ordre des octets que certains logiciels posent en tête d'un fichier.
  return texte.replace(/\r\n?/g, "\n").trim();
}

/** Découpe un texte en tranches, en coupant de préférence à une fin de ligne. */
export function tranches(texte: string, taille: number = CARACTERES_PAR_PARTIE): string[] {
  const rendu: string[] = [];
  let debut = 0;
  while (debut < texte.length) {
    let fin = Math.min(texte.length, debut + taille);
    if (fin < texte.length) {
      // La dernière fin de ligne de la seconde moitié de la tranche, s'il y en a une.
      const ligne = texte.lastIndexOf("\n", fin);
      if (ligne > debut + taille / 2) fin = ligne + 1;
    }
    rendu.push(texte.slice(debut, fin));
    debut = fin;
  }
  return rendu;
}

const commencePar = (octets: Uint8Array, signature: string, dans = 0): boolean => {
  const tete = Buffer.from(octets.buffer, octets.byteOffset, Math.min(octets.byteLength, signature.length + dans)).toString("latin1");
  return tete.includes(signature);
};

/**
 * Tout le texte d'un fichier qui n'est pas un PDF, d'un bloc.
 *
 * Les Dossiers en rendent une tranche ; les Documents d'entreprise lisent le
 * fichier entier, une fois, au dépôt.
 *
 * @returns `coupe` : un classeur trop long dont des lignes ont été laissées.
 * @throws LectureImpossible
 */
export async function texteEntier(
  nature: Exclude<NatureDeFichier, "pdf">,
  octets: Uint8Array,
): Promise<{ texte: string; coupe: boolean }> {
  let texte: string;
  let coupe = false;
  if (nature === "tableur" || nature === "word") {
    // Un classeur et un document Word sont des archives zip.
    if (!commencePar(octets, "PK")) throw new LectureImpossible("contenu");
    if (nature === "word") texte = await texteDuWord(octets);
    else ({ texte, coupe } = await texteDuClasseur(octets));
  } else {
    texte = texteBrut(octets);
  }
  if (!texte.trim()) throw new LectureImpossible("vide");
  return { texte, coupe };
}

/**
 * Lit UNE tranche d'un fichier.
 *
 * @param partie La tranche voulue, à partir de 1.
 * @throws LectureImpossible quand il n'y a rien à rendre — avec le motif.
 */
export async function lireFichier(
  fichier: { nom: string; type: string | null; octets: Uint8Array },
  partie: number,
  ocr: Ocr,
): Promise<FichierLu> {
  const nature = natureDuFichier(fichier.nom, fichier.type);
  if (!nature) throw new LectureImpossible("format");
  if (!Number.isInteger(partie) || partie < 1 || partie > PARTIES_MAX) throw new LectureImpossible("partie");
  if (fichier.octets.byteLength === 0) throw new LectureImpossible("vide");

  if (nature === "pdf") {
    // « %PDF- » dans le premier kilo-octet : la norme tolère quelques octets avant.
    if (!commencePar(fichier.octets, "%PDF-", 1024)) throw new LectureImpossible("contenu");
    const total = pagesDuPdf(fichier.octets);
    const premiere = (partie - 1) * PAGES_PAR_PARTIE;
    if (total !== null && premiere >= total) throw new LectureImpossible("partie");
    const derniere = Math.min(premiere + PAGES_PAR_PARTIE, total ?? Number.POSITIVE_INFINITY) - 1;
    const pages = Array.from({ length: derniere - premiere + 1 }, (_, i) => premiere + i);
    const lu = await ocr(fichier.octets, fichier.nom, pages);
    const texte = lu.texte.trim();
    if (!texte) throw new LectureImpossible("vide");
    const garde = tranches(texte, TEXTE_DE_PDF_MAX)[0];
    return {
      nature,
      texte: garde,
      partie,
      parties: total === null ? null : Math.min(PARTIES_MAX, Math.ceil(total / PAGES_PAR_PARTIE)),
      // Sans le total : une tranche pleine laisse penser qu'il y a une suite.
      suite: partie < PARTIES_MAX && (total === null ? lu.pagesTraitees >= PAGES_PAR_PARTIE : derniere + 1 < total),
      pages: { de: premiere + 1, a: premiere + Math.max(1, Math.min(pages.length, lu.pagesTraitees || pages.length)), sur: total },
      pagesPayees: lu.pagesTraitees,
      coupe: garde.length < texte.length,
    };
  }

  const { texte, coupe } = await texteEntier(nature, fichier.octets);

  const toutes = tranches(texte);
  if (partie > toutes.length) throw new LectureImpossible("partie");
  return {
    nature,
    texte: toutes[partie - 1],
    partie,
    parties: Math.min(PARTIES_MAX, toutes.length),
    suite: partie < Math.min(PARTIES_MAX, toutes.length),
    pagesPayees: 0,
    // Ce qui dépasse la dernière tranche lisible est, lui aussi, laissé de côté.
    coupe: coupe || toutes.length > PARTIES_MAX,
  };
}
