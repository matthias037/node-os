import "server-only";

/**
 * Lecture des fichiers déposés pendant le paramétrage assisté.
 *
 * ── Un seul objectif : produire du TEXTE ────────────────────────────────────
 *
 * Le modèle ne lit ni tableur ni base de données. Chaque format est donc ramené
 * à du texte tabulé, et c'est tout ce que ce module fait. L'interprétation —
 * « ceci est un client, cela un article » — appartient à l'étape suivante.
 *
 * ── Pourquoi on tronque, et pourquoi on le DIT ──────────────────────────────
 *
 * Un export comptable fait couramment des dizaines de milliers de lignes. Les
 * envoyer entières dépasserait la fenêtre du modèle et coûterait une fortune
 * pour un résultat qui se dégrade. On prend donc un échantillon, et on le
 * signale à l'utilisateur : croire qu'on a tout importé alors qu'on a lu les
 * deux cents premières lignes serait le pire des malentendus.
 */

/** Lignes retenues par feuille ou par fichier texte. */
const LIGNES_MAX = 200;

/** Caractères retenus après extraction, toutes sources confondues. */
const CARACTERES_MAX = 60_000;

/**
 * Lignes retenues par feuille dans les TABLEAUX (`Extraction.tableaux`).
 *
 * Bien plus que `LIGNES_MAX`, et ce n'est pas une incohérence : le texte part
 * au modèle, ligne après ligne ; un tableau, lui, est recopié par le code — le
 * modèle n'en voit que les premières lignes. Le plafond ne borne ici que la
 * mémoire et l'écran de relecture.
 */
const LIGNES_TABLEAU_MAX = 5_000;

export const FORMATS_ACCEPTES = [
  ".xlsx",
  ".xls",
  ".csv",
  ".sql",
  ".pdf",
  ".txt",
] as const;

/** 15 Mo — au-delà, c'est un export à découper. */
export const TAILLE_MAX = 15 * 1024 * 1024;

export interface Extraction {
  /** Texte prêt pour le modèle. */
  texte: string;
  /** Ce qu'on a reconnu : `tableur`, `sql`, `pdf`, `texte`. */
  nature: "tableur" | "sql" | "pdf" | "texte";
  /** Lignes lues et lignes totales, pour dire honnêtement ce qui a été vu. */
  lignesLues: number;
  lignesTotales: number;
  tronque: boolean;
  /** Feuilles d'un tableur, si applicable. */
  feuilles?: string[];
  /**
   * Le même contenu, mais RANGÉ : une grille par feuille visible, colonnes
   * alignées. Présent pour un classeur ou un CSV — c'est ce qui permet de
   * recopier les lignes par le code au lieu de les faire réécrire au modèle.
   */
  tableaux?: Tableau[];
  /** Feuilles masquées du classeur : nommées, jamais lues dans `tableaux`. */
  feuillesMasquees?: string[];
  /**
   * Pages lues par le service de lecture de documents, quand c'est un PDF :
   * c'est l'unité à laquelle il se paie (`coutPages`).
   */
  pagesLues?: number;
}

/** Une feuille de classeur, ou un fichier CSV, lu comme une grille. */
export interface Tableau {
  feuille: string;
  /** Les lignes non vides. Chaque cellule est du texte ; une cellule vide vaut "". */
  lignes: string[][];
  /** Le numéro de chaque ligne DANS LE FICHIER, tel que la personne le voit. */
  numeros: number[];
  /** Lignes au-delà du plafond, donc non lues. */
  lignesNonLues: number;
}

/** Le modèle qui lit les PDF — exporté : c'est sous ce nom que son coût est compté. */
export const MODELE_LECTURE_PDF = "mistral-ocr-latest";

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

function extension(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i === -1 ? "" : nom.slice(i).toLowerCase();
}

export function formatAccepte(nom: string): boolean {
  return (FORMATS_ACCEPTES as readonly string[]).includes(extension(nom));
}

/**
 * Point d'entrée : aiguille selon l'extension.
 *
 * @param o.pages Pour un PDF seulement : les pages à lire, comptées à partir de
 *                ZÉRO. Absent : tout le document — et chaque page se paie.
 */
export async function extraire(
  contenu: Buffer,
  nomFichier: string,
  o: { pages?: readonly number[] } = {},
): Promise<Extraction> {
  const ext = extension(nomFichier);

  if (ext === ".xlsx" || ext === ".xls") return extraireTableur(contenu);
  if (ext === ".pdf") return extrairePdf(contenu, nomFichier, o.pages);
  if (ext === ".sql") return extraireTexte(contenu, "sql");
  return extraireTexte(contenu, ext === ".csv" ? "tableur" : "texte", ext === ".csv");
}

/**
 * Tableur → texte tabulé.
 *
 * Les colonnes sont séparées par des tabulations et non des virgules : un nom
 * d'entreprise contient souvent une virgule (« Dupont, Fils & Cie »), et le
 * modèle confondrait alors deux colonnes.
 */
async function extraireTableur(contenu: Buffer): Promise<Extraction> {
  const ExcelJS = (await import("exceljs")).default;
  const classeur = new ExcelJS.Workbook();

  try {
    await classeur.xlsx.load(contenu as unknown as ArrayBuffer);
  } catch {
    // Deux causes connues, et le même geste répare les deux : un ancien .xls,
    // que la bibliothèque ne lit pas ; un .xlsx écrit par un autre logiciel
    // qu'Excel, dont les commentaires de cellule sont rangés autrement
    // (constaté le 11/10/2026). Réenregistré par Excel, le fichier se lit.
    throw new ExtractionError(
      "Ce classeur n'a pas pu être lu. Ouvrez-le dans Excel, faites « Enregistrer sous » " +
        "au format .xlsx, puis déposez cette copie.",
    );
  }

  const morceaux: string[] = [];
  const feuilles: string[] = [];
  let lues = 0;
  let totales = 0;

  classeur.eachSheet((feuille) => {
    feuilles.push(feuille.name);
    const lignesFeuille: string[] = [];
    let n = 0;

    feuille.eachRow({ includeEmpty: false }, (ligne) => {
      totales += 1;
      if (n >= LIGNES_MAX) return;
      const valeurs = Array.isArray(ligne.values)
        ? ligne.values.slice(1) // exceljs indexe à partir de 1
        : [];
      const cellules = valeurs.map((v) => cellule(v));
      // Une ligne entièrement vide n'apprend rien au modèle et consomme des
      // jetons : on l'écarte.
      if (cellules.some((c) => c !== "")) {
        lignesFeuille.push(cellules.join("\t"));
        n += 1;
        lues += 1;
      }
    });

    if (lignesFeuille.length > 0) {
      morceaux.push(`### Feuille « ${feuille.name} »\n${lignesFeuille.join("\n")}`);
    }
  });

  if (morceaux.length === 0) {
    throw new ExtractionError("Ce tableur ne contient aucune donnée lisible.");
  }

  // ── Les mêmes feuilles, en grilles ────────────────────────────────────────
  //
  // Deux différences avec le texte ci-dessus, et les deux sont voulues :
  //
  //   • une feuille MASQUÉE n'est pas lue. C'est presque toujours une copie de
  //     secours ou un calcul intermédiaire : la proposer ferait remonter les
  //     numéros de 2017 à côté de ceux d'aujourd'hui (constaté le 11/10/2026).
  //     Elle est nommée, pour que l'écran puisse le dire ;
  //   • une cellule FUSIONNÉE n'est lue qu'une fois. La bibliothèque rend la
  //     valeur dans chaque case de la fusion : un bandeau « CLIENTS PROS » sur
  //     treize colonnes devenait treize fois le même texte, dont un dans la
  //     colonne des noms.
  const tableaux: Tableau[] = [];
  const feuillesMasquees: string[] = [];

  classeur.eachSheet((feuille) => {
    if (feuille.state !== "visible") {
      feuillesMasquees.push(feuille.name);
      return;
    }
    const lignes: string[][] = [];
    const numeros: number[] = [];
    let lignesNonLues = 0;

    feuille.eachRow({ includeEmpty: false }, (ligne, numero) => {
      const cellules: string[] = [];
      ligne.eachCell({ includeEmpty: true }, (c, colonne) => {
        cellules[colonne - 1] = valeurHorsFusion(c);
      });
      const pleine = Array.from(cellules, (v) => v ?? "");
      if (!pleine.some((v) => v !== "")) return;
      if (lignes.length >= LIGNES_TABLEAU_MAX) {
        lignesNonLues += 1;
        return;
      }
      lignes.push(pleine);
      numeros.push(numero);
    });

    if (lignes.length > 0) tableaux.push({ feuille: feuille.name, lignes, numeros, lignesNonLues });
  });

  return {
    ...borner({
      texte: morceaux.join("\n\n"),
      nature: "tableur",
      lignesLues: lues,
      lignesTotales: totales,
      tronque: totales > lues,
      feuilles,
    }),
    tableaux,
    feuillesMasquees,
  };
}

/**
 * La valeur d'une cellule, en tenant compte des fusions.
 *
 * Dans une fusion, seule la première case porte la valeur. Une exception : la
 * fusion VERTICALE (« Bayeux » sur quatre lignes de clients de la même ville),
 * où la valeur vaut réellement pour chaque ligne — on la redescend donc dans
 * sa colonne, et dans sa colonne seulement.
 */
function valeurHorsFusion(c: {
  value: unknown;
  isMerged: boolean;
  address: string;
  col: number | string;
  master: { address: string; col: number | string; value: unknown };
}): string {
  if (!c.isMerged || c.master.address === c.address) return cellule(c.value);
  return String(c.master.col) === String(c.col) ? cellule(c.master.value) : "";
}

/** Valeur de cellule → texte, quelle que soit sa forme exceljs. */
function cellule(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    // Formule : on garde le RÉSULTAT, pas l'expression — « =B2*1.2 » n'apprend
    // rien, « 240 » si.
    if (o.result !== undefined) return String(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("");
    if (o.text !== undefined) return String(o.text);
    return "";
  }
  return String(v).replace(/[\t\n\r]+/g, " ").trim();
}

/** Texte brut : CSV, SQL, TXT. */
function extraireTexte(contenu: Buffer, nature: Extraction["nature"], csv = false): Extraction {
  const brut = decoder(contenu);
  const lignes = brut.split(/\r?\n/).filter((l) => l.trim() !== "");
  const retenues = lignes.slice(0, LIGNES_MAX);

  if (retenues.length === 0) {
    throw new ExtractionError("Ce fichier est vide.");
  }

  const extraction = borner({
    texte: retenues.join("\n"),
    nature,
    lignesLues: retenues.length,
    lignesTotales: lignes.length,
    tronque: lignes.length > retenues.length,
  });
  if (!csv) return extraction;

  const grille = lireCsv(brut);
  const lues = grille.slice(0, LIGNES_TABLEAU_MAX);
  return {
    ...extraction,
    tableaux:
      lues.length > 0
        ? [
            {
              feuille: "",
              lignes: lues.map((l) => l.cellules),
              numeros: lues.map((l) => l.numero),
              lignesNonLues: grille.length - lues.length,
            },
          ]
        : [],
    feuillesMasquees: [],
  };
}

/**
 * Octets → texte.
 *
 * Un CSV enregistré par Excel en France est le plus souvent en Windows-1252,
 * pas en UTF-8 : lu en UTF-8, « Société Générale » devient « Soci�t� G�n�rale »
 * et part ainsi dans la fiche du client. On essaie donc l'UTF-8 STRICT, et l'on
 * ne retombe sur Windows-1252 que s'il est invalide — un fichier UTF-8 correct
 * n'est jamais relu autrement.
 */
function decoder(contenu: Buffer): string {
  try {
    // La marque d'ordre des octets, s'il y en a une, est retirée par le décodeur.
    return new TextDecoder("utf-8", { fatal: true }).decode(contenu);
  } catch {
    return new TextDecoder("windows-1252").decode(contenu);
  }
}

/**
 * CSV → grille. Le séparateur est celui qui revient le plus dans les premières
 * lignes (« ; » pour un Excel français, « , » ailleurs, parfois la tabulation).
 * Les guillemets sont respectés : « "Dupont, Fils & Cie";Caen » fait deux
 * cellules, et un retour à la ligne entre guillemets reste dans sa cellule.
 */
function lireCsv(texte: string): { cellules: string[]; numero: number }[] {
  const entete = texte.split(/\r?\n/, 6).join("\n");
  const compte = (s: string) => entete.split(s).length - 1;
  const separateur = [";", "\t", ","].reduce((a, b) => (compte(b) > compte(a) ? b : a));

  const lignes: { cellules: string[]; numero: number }[] = [];
  let cellules: string[] = [];
  let courante = "";
  let entreGuillemets = false;
  let numero = 1;
  let debut = 1;

  const finDeCellule = () => {
    cellules.push(courante.replace(/[\t\n\r]+/g, " ").trim());
    courante = "";
  };
  const finDeLigne = () => {
    finDeCellule();
    if (cellules.some((c) => c !== "")) lignes.push({ cellules, numero: debut });
    cellules = [];
  };

  for (let i = 0; i < texte.length; i += 1) {
    const c = texte[i];
    if (entreGuillemets) {
      if (c === '"' && texte[i + 1] === '"') {
        courante += '"';
        i += 1;
      } else if (c === '"') {
        entreGuillemets = false;
      } else {
        if (c === "\n") numero += 1;
        courante += c;
      }
    } else if (c === '"' && courante === "") {
      entreGuillemets = true;
    } else if (c === separateur) {
      finDeCellule();
    } else if (c === "\n") {
      finDeLigne();
      numero += 1;
      debut = numero;
    } else if (c !== "\r") {
      courante += c;
    }
  }
  if (courante !== "" || cellules.length > 0) finDeLigne();
  return lignes;
}

/**
 * PDF → texte, par l'OCR de Mistral.
 *
 * Un extracteur local ne verrait rien d'un PDF scanné, qui est le cas le plus
 * fréquent d'un catalogue ou d'un bon de commande transmis par un fournisseur.
 * L'OCR lit les deux.
 *
 * ⚠️  Le PDF part chez Mistral tel quel, sans masquage : on ne masque pas une
 *     image. Même limite que la transcription audio des Sessions IA.
 *
 * `pagesVoulues` : seules ces pages sont lues — donc payées. Le service les compte à
 * partir de zéro (relevé dans sa documentation le 10/10/2026). Le document
 * part quand même en entier : c'est la lecture qui est bornée, pas l'envoi.
 */
async function extrairePdf(contenu: Buffer, nomFichier: string, pagesVoulues?: readonly number[]): Promise<Extraction> {
  const lu = await lirePagesPdf(contenu, nomFichier, pagesVoulues);
  const pages = lu.pages.map((p) => p.texte).filter((t) => t.trim() !== "");

  if (pages.length === 0) {
    throw new ExtractionError("Aucun texte n'a été trouvé dans ce PDF.");
  }

  const texte = pages.join("\n\n");
  return borner({
    texte,
    nature: "pdf",
    lignesLues: texte.split("\n").length,
    lignesTotales: texte.split("\n").length,
    tronque: false,
    pagesLues: lu.pagesTraitees,
  });
}

/**
 * Les pages d'un PDF, lues par l'OCR, CHACUNE À PART et sans plafond.
 *
 * C'est ce qui permet de dire d'où vient un passage (« p. 3 ») : `extrairePdf`
 * recolle les pages et coupe à `CARACTERES_MAX`. Les Documents d'entreprise
 * lisent ici un document entier, tranche par tranche.
 *
 * @param pagesVoulues Comptées à partir de ZÉRO ; absentes : tout le document.
 * @returns chaque page avec son numéro (à partir de 1), et les pages payées.
 */
export async function lirePagesPdf(
  contenu: Buffer,
  nomFichier: string,
  pagesVoulues?: readonly number[],
): Promise<{ pages: { numero: number; texte: string }[]; pagesTraitees: number }> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new ExtractionError("Lecture de PDF indisponible.");

  const reponse = await fetch("https://api.mistral.ai/v1/ocr", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODELE_LECTURE_PDF,
      document: {
        type: "document_url",
        document_url: `data:application/pdf;base64,${contenu.toString("base64")}`,
        document_name: nomFichier,
      },
      ...(pagesVoulues && pagesVoulues.length > 0 ? { pages: [...pagesVoulues] } : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!reponse.ok) {
    const corps = await reponse.text().catch(() => "");
    throw new ExtractionError(
      reponse.status === 429
        ? "Le service de lecture est saturé. Réessayez dans quelques minutes."
        : `Lecture du PDF impossible${corps ? ` : ${corps.slice(0, 120)}` : "."}`,
    );
  }

  const corps = (await reponse.json()) as {
    pages?: { index?: number; markdown?: string }[];
  };
  const recues = corps.pages ?? [];
  return {
    // Le fournisseur facture chaque page TRAITÉE, vide ou non.
    pagesTraitees: recues.length,
    // `index` est compté à partir de zéro ; à défaut, l'ordre des pages demandées.
    pages: recues.map((p, i) => ({
      numero: (typeof p.index === "number" ? p.index : (pagesVoulues?.[i] ?? i)) + 1,
      texte: p.markdown ?? "",
    })),
  };
}

/** Les images que le service de lecture accepte, par leur type. */
export const IMAGES_LUES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Image → texte, par le même OCR que les PDF : une capture d'écran, une
 * facture photographiée, un tableau pris au téléphone.
 *
 * ⚠️  C'est le TEXTE de l'image qui est lu, pas l'image décrite : une photo
 *     sans écriture ne rend rien, et le dit.
 *
 * ⚠️  L'image part chez Mistral telle quelle, sans masquage — même limite que
 *     le PDF. Elle se paie comme une page.
 */
export async function extraireImage(contenu: Buffer, nomFichier: string): Promise<Extraction> {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new ExtractionError("Lecture d'image indisponible.");
  const type = IMAGES_LUES[extension(nomFichier)];
  if (!type) throw new ExtractionError("Ce format d'image n'est pas lu. Enregistrez-la en PNG ou en JPEG.");

  const reponse = await fetch("https://api.mistral.ai/v1/ocr", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODELE_LECTURE_PDF,
      document: { type: "image_url", image_url: `data:${type};base64,${contenu.toString("base64")}` },
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!reponse.ok) {
    throw new ExtractionError(
      reponse.status === 429
        ? "Le service de lecture est saturé. Réessayez dans quelques minutes."
        : "Lecture de l'image impossible.",
    );
  }

  const corps = (await reponse.json()) as { pages?: { markdown?: string }[] };
  const texte = (corps.pages ?? [])
    .map((p) => p.markdown ?? "")
    // Le service rend l'image elle-même sous forme de lien `![img-0.jpeg](img-0.jpeg)` : ce n'est pas du texte.
    .map((t) => t.replace(/!\[[^\]]*\]\([^)]*\)/g, ""))
    .join("\n\n")
    .trim();
  if (!texte) throw new ExtractionError("Aucun texte n'a été trouvé dans cette image.");

  return borner({
    texte,
    nature: "texte",
    lignesLues: texte.split("\n").length,
    lignesTotales: texte.split("\n").length,
    tronque: false,
    pagesLues: Math.max(1, (corps.pages ?? []).length),
  });
}

/** Coupe au plafond global, en préservant des lignes entières. */
function borner(e: Extraction): Extraction {
  if (e.texte.length <= CARACTERES_MAX) return e;
  const coupe = e.texte.slice(0, CARACTERES_MAX);
  return {
    ...e,
    texte: coupe.slice(0, coupe.lastIndexOf("\n")),
    tronque: true,
  };
}
