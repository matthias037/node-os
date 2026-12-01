import JSZip from "jszip";

/**
 * Une analyse de l'atelier, mise en document Word (26/10/2026).
 *
 * ── Pourquoi Word, et pas PDF ───────────────────────────────────────────────
 *
 * Le document part dans les Documents d'entreprise, où il est lu et indexé
 * pour que les assistants le retrouvent (« par rapport à l'analyse du 26/10 »).
 * Un PDF y est lu PAGE PAR PAGE par le service de lecture, qui se paie et se
 * plafonne au mois ; un fichier Word se lit sans rien coûter. Et Word s'ouvre
 * partout : Word, Pages, Google Docs, LibreOffice.
 *
 * ── Ce qui est rendu ────────────────────────────────────────────────────────
 *
 * Le sous-ensemble de Markdown que l'atelier écrit : titres `#`, listes `-` et
 * `1.`, gras `**…**`, tableaux `| … |`. Le reste passe en texte. Le document
 * s'ouvre sur sa date et la demande d'origine : un chiffre cité plus tard dit
 * ainsi de quand il date.
 *
 * Module PUR (aucun accès réseau ni base) : testé tel quel.
 */

const echapper = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Les morceaux d'une ligne, gras ou non. Les autres marques sont retirées. */
function segments(ligne: string): { texte: string; gras: boolean }[] {
  const propre = ligne
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // liens : le texte seul
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2"); // italique : retiré
  const sortie: { texte: string; gras: boolean }[] = [];
  const morceaux = propre.split(/\*\*/);
  morceaux.forEach((m, i) => {
    if (m) sortie.push({ texte: m, gras: i % 2 === 1 });
  });
  return sortie.length ? sortie : [{ texte: "", gras: false }];
}

function run(texte: string, opts: { gras?: boolean; taille?: number; couleur?: string } = {}): string {
  const rpr = [
    opts.gras ? "<w:b/>" : "",
    opts.couleur ? `<w:color w:val="${opts.couleur}"/>` : "",
    opts.taille ? `<w:sz w:val="${opts.taille}"/><w:szCs w:val="${opts.taille}"/>` : "",
  ].join("");
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}<w:t xml:space="preserve">${echapper(texte)}</w:t></w:r>`;
}

function paragraphe(contenu: string, style?: string, extra = ""): string {
  const ppr = style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>` : "";
  return `<w:p>${ppr}${contenu}</w:p>`;
}

function ligneRiche(ligne: string, opts: { taille?: number } = {}): string {
  return segments(ligne).map((s) => run(s.texte, { gras: s.gras, taille: opts.taille })).join("");
}

function tableau(lignes: string[]): string {
  const cellules = lignes
    .filter((l) => !/^[\s|:-]+$/.test(l))
    .map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()));
  if (cellules.length === 0) return "";
  const bord = '<w:top w:val="single" w:sz="4" w:color="D4D4D8"/><w:left w:val="single" w:sz="4" w:color="D4D4D8"/><w:bottom w:val="single" w:sz="4" w:color="D4D4D8"/><w:right w:val="single" w:sz="4" w:color="D4D4D8"/><w:insideH w:val="single" w:sz="4" w:color="D4D4D8"/><w:insideV w:val="single" w:sz="4" w:color="D4D4D8"/>';
  const rangees = cellules
    .map((r, i) =>
      `<w:tr>${r
        .map((c) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${paragraphe(i === 0 ? run(c.replace(/\*\*/g, ""), { gras: true }) : ligneRiche(c))}</w:tc>`)
        .join("")}</w:tr>`,
    )
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${bord}</w:tblBorders></w:tblPr>${rangees}</w:tbl>${paragraphe("")}`;
}

/** Le corps du document, à partir du Markdown de l'atelier. */
export function corpsDuDocument(texte: string): string {
  const lignes = texte.replace(/\r\n/g, "\n").split("\n");
  const sortie: string[] = [];
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const bloc: string[] = [];
      while (i < lignes.length && /^\s*\|.*\|\s*$/.test(lignes[i])) bloc.push(lignes[i++]);
      i--;
      sortie.push(tableau(bloc));
      continue;
    }
    const titre = /^(#{1,4})\s+(.*)$/.exec(l);
    if (titre) {
      const niveau = Math.min(titre[1].length, 3);
      sortie.push(paragraphe(run(titre[2].replace(/\*\*/g, ""), { gras: true }), `Titre${niveau}`));
      continue;
    }
    const puce = /^\s*[-*•]\s+(.*)$/.exec(l);
    if (puce) {
      sortie.push(paragraphe(run("•  ") + ligneRiche(puce[1]), undefined, '<w:ind w:left="360" w:hanging="240"/>'));
      continue;
    }
    const numero = /^\s*(\d+)[.)]\s+(.*)$/.exec(l);
    if (numero) {
      sortie.push(paragraphe(run(`${numero[1]}.  `) + ligneRiche(numero[2]), undefined, '<w:ind w:left="360" w:hanging="300"/>'));
      continue;
    }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) continue;
    sortie.push(paragraphe(l.trim() ? ligneRiche(l) : ""));
  }
  return sortie.join("");
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/><w:color w:val="18181B"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/><w:color w:val="18181B"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Titre2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="220" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="27272A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Titre3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:szCs w:val="23"/><w:color w:val="3F3F46"/></w:rPr></w:style>
</w:styles>`;

const TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

const RELS_DOC = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

export const TYPE_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** La date en toutes lettres, à Paris : « 26 octobre 2026 ». */
export function dateFr(d: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }).format(d);
}

/** Un titre court, tiré de la demande : la première phrase, 70 caractères au plus. */
export function titreDeConsigne(consigne: string): string {
  const net = consigne.replace(/\s+/g, " ").trim().replace(/[?!.…]+$/, "");
  const phrase = net.split(/(?<=[.?!])\s/)[0] ?? net;
  const court = phrase.length > 70 ? `${phrase.slice(0, 67).replace(/\s+\S*$/, "")}…` : phrase;
  return court.charAt(0).toUpperCase() + court.slice(1);
}

/**
 * Le nom du fichier : la date d'abord, pour qu'une citation par un assistant
 * (« nom, p. n ») dise toujours de quand datent les chiffres.
 */
export function nomDuDocument(consigne: string, d: Date, genre = "Analyse"): string {
  const jour = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris" })
    .format(d)
    .replace(/\//g, "-");
  const titre = titreDeConsigne(consigne).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${genre} du ${jour} — ${titre}.docx`;
}

export async function analyseEnDocx(p: {
  consigne: string;
  texte: string;
  entreprise: string;
  date: Date;
  /** « Analyse » (l'atelier) ou « Étude » (MarketSeek). */
  genre?: string;
  auteur?: string;
}): Promise<Buffer> {
  const genre = p.genre ?? "Analyse";
  const auteur = p.auteur ?? "NØDE Autopilot";
  const entete = [
    paragraphe(run(titreDeConsigne(p.consigne)), "Titre"),
    paragraphe(run(`${genre} préparée par ${auteur} pour ${p.entreprise}, le ${dateFr(p.date)}.`, { couleur: "52525B", taille: 20 })),
    paragraphe(run("La demande : ", { gras: true, couleur: "52525B", taille: 20 }) + run(p.consigne.trim(), { couleur: "52525B", taille: 20 })),
    paragraphe(
      run("Les chiffres de ce document sont ceux de vos données à cette date. Refaites l'analyse pour les mettre à jour.", { couleur: "71717A", taille: 18 }),
      undefined,
      '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="8" w:color="E4E4E7"/></w:pBdr>',
    ),
  ].join("");

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${entete}${corpsDuDocument(p.texte)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${echapper(titreDeConsigne(p.consigne))}</dc:title><dc:creator>${echapper(auteur)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${p.date.toISOString()}</dcterms:created></cp:coreProperties>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", TYPES);
  zip.file("_rels/.rels", RELS);
  zip.file("word/document.xml", document);
  zip.file("word/styles.xml", STYLES);
  zip.file("word/_rels/document.xml.rels", RELS_DOC);
  zip.file("docProps/core.xml", core);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
