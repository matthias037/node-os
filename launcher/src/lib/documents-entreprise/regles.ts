/**
 * Les règles des Documents d'entreprise : ce qui se dépose, combien, et
 * comment un texte devient des passages.
 *
 * Pur : ni réseau, ni base, ni disque — éprouvé tel quel par
 * `tests/documents-entreprise.test.mts`. Le pourquoi de chaque chiffre est
 * dans `docs/documents-entreprise.md` (décisions du 20/10/2026).
 */

/** Documents par entreprise. */
export const DOCUMENTS_MAX = 1000;
/** Par fichier. */
export const TAILLE_MAX = 20 * 1024 * 1024;
/** Pages d'un PDF. Au-delà, c'est un ouvrage à découper. */
export const PAGES_PAR_FICHIER_MAX = 400;
/** Pages lues par le service de lecture, par entreprise et par mois : 20 $ au pire. */
export const PAGES_OCR_PAR_MOIS = 5000;
/** Pages envoyées au service de lecture par appel. */
export const PAGES_PAR_APPEL = 25;
/** Taille visée d'un passage, en caractères. */
export const PASSAGE_CIBLE = 1500;
/** Ce qu'un passage reprend du précédent, pour qu'une phrase coupée se lise des deux côtés. */
export const RECOUVREMENT = 150;
/** Au-delà, la lecture est réputée interrompue (redémarrage du serveur). */
export const LECTURE_INTERROMPUE_MS = 30 * 60 * 1000;

export type NatureDeDocument = "pdf" | "word" | "tableur" | "csv" | "texte" | "image";

/** Les formats lus, dits à la personne quand un fichier n'en est pas. */
export const FORMATS_DEPOSABLES = "PDF, Word (.docx), Excel (.xlsx), CSV, texte (.txt, .md), images PNG, JPEG ou WebP";

const PAR_EXTENSION: Readonly<Record<string, NatureDeDocument>> = {
  ".pdf": "pdf",
  ".docx": "word",
  ".xlsx": "tableur",
  ".csv": "csv",
  ".tsv": "csv",
  ".txt": "texte",
  ".md": "texte",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
};

/** Des formats courants qu'on ne lit pas, mais qu'on sait nommer : la personne sait quoi faire. */
const CONSEILS: Readonly<Record<string, string>> = {
  ".doc": "enregistrez-le en .docx ou en PDF",
  ".xls": "enregistrez-le en .xlsx ou en CSV",
  ".ppt": "enregistrez-le en PDF",
  ".pptx": "enregistrez-le en PDF",
  ".odt": "enregistrez-le en .docx ou en PDF",
  ".ods": "enregistrez-le en .xlsx ou en CSV",
  ".pages": "exportez-le en PDF",
  ".numbers": "exportez-le en .xlsx",
  ".heic": "enregistrez-la en JPEG ou en PNG",
  ".gif": "enregistrez-la en PNG",
  ".tif": "enregistrez-la en PNG",
  ".tiff": "enregistrez-la en PNG",
};

export function extension(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i <= 0 ? "" : nom.slice(i).toLowerCase();
}

/** Ce qu'est ce fichier, d'après son nom — ou `null`. */
export function natureDuDocument(nom: string): NatureDeDocument | null {
  return PAR_EXTENSION[extension(nom)] ?? null;
}

/**
 * Coché par défaut au dépôt pour une image ou un PDF (§ 3.4) : un catalogue
 * fournisseur, une offre reçue, une photo de fiche technique — souvent écrits
 * par d'autres. Un Word, un tableur, un texte sont plus souvent les siens. La
 * personne décoche ou coche : ce n'est qu'un point de départ.
 */
export function tiersParDefaut(nature: NatureDeDocument): boolean {
  return nature === "pdf" || nature === "image";
}

/** La phrase qui dit pourquoi ce format est refusé, et quoi faire. */
export function refusDeFormat(nom: string): string {
  const conseil = CONSEILS[extension(nom)];
  return conseil
    ? `« ${nom} » n'est pas lu : ${conseil}.`
    : `« ${nom} » : ce format n'est pas lu. Formats acceptés : ${FORMATS_DEPOSABLES}.`;
}

/** Le nom d'un fichier, débarrassé de ce qui n'a rien à faire dans un écran ou un prompt. */
export function nomPropre(valeur: unknown): string {
  const brut = typeof valeur === "string" ? valeur : "";
  const nom = brut
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[\\/«»<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (nom.length <= 200) return nom || "document";
  // Trop long : on coupe le nom, pas l'extension.
  const ext = extension(nom);
  return nom.slice(0, 200 - ext.length).trimEnd() + ext;
}

/**
 * Un texte sans accents, en minuscules — ce sur quoi l'index de recherche est
 * calculé, et la question aussi : « délai » trouve « delai », et l'inverse.
 */
export function sansAccents(texte: string): string {
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Le premier jour du mois de cette date, en UTC : la clé du compteur de pages. */
export function moisDe(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export interface Passage {
  rang: number;
  /** La page d'un PDF, à partir de 1 — `null` pour un autre format. */
  page: number | null;
  texte: string;
}

/**
 * Où couper un texte trop long, au plus près de `cible` et jamais au-delà :
 * une fin de paragraphe, à défaut une fin de phrase, à défaut un espace.
 */
function pointDeCoupe(texte: string, cible: number): number {
  const fenetre = texte.slice(0, cible);
  for (const motif of ["\n\n", "\n", ". ", " "]) {
    const i = fenetre.lastIndexOf(motif);
    // Pas trop tôt : un passage de trois mots ne sert à rien.
    if (i > cible * 0.5) return i + motif.length;
  }
  return cible;
}

/**
 * Découpe un document en passages d'environ `PASSAGE_CIBLE` caractères.
 *
 * Page par page pour un PDF : un passage ne chevauche jamais deux pages, et
 * c'est ce qui permet de citer « p. 3 ». Un passage reprend la fin du
 * précédent (`RECOUVREMENT`), pour qu'une phrase coupée se retrouve entière
 * dans l'un ou l'autre.
 */
export function decouperEnPassages(pages: readonly { page: number | null; texte: string }[]): Passage[] {
  const passages: Passage[] = [];
  for (const { page, texte: brut } of pages) {
    let reste = brut.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    while (reste) {
      if (reste.length <= PASSAGE_CIBLE) {
        passages.push({ rang: passages.length, page, texte: reste });
        break;
      }
      const coupe = pointDeCoupe(reste, PASSAGE_CIBLE);
      passages.push({ rang: passages.length, page, texte: reste.slice(0, coupe).trim() });
      // On repart un peu avant la coupe — sur un début de mot.
      let reprise = Math.max(coupe - RECOUVREMENT, 1);
      const espace = reste.indexOf(" ", reprise);
      if (espace !== -1 && espace < coupe) reprise = espace + 1;
      reste = reste.slice(reprise).trim();
    }
  }
  return passages.filter((p) => p.texte.length > 0);
}

export type EtatDeDocument = "en_lecture" | "lu" | "illisible";

/**
 * L'état à MONTRER : une lecture commencée il y a plus de trente minutes ne
 * finira plus (le serveur a redémarré pendant). La dire « en lecture » pour
 * toujours serait mentir.
 */
export function etatAffiche(
  etat: EtatDeDocument,
  motif: string | null,
  majLe: Date,
  maintenant: Date,
): { etat: EtatDeDocument; motif: string | null } {
  if (etat === "en_lecture" && maintenant.getTime() - majLe.getTime() > LECTURE_INTERROMPUE_MS) {
    return { etat: "illisible", motif: "La lecture a été interrompue. Retirez ce document et déposez-le à nouveau." };
  }
  return { etat, motif };
}

// ── La recherche (lot 2) ─────────────────────────────────────────────────────

/** Passages ajoutés à une question de la Conversation IA, au plus. */
export const PASSAGES_PAR_QUESTION = 4;
/** D'un même document, au plus : une question n'a pas à être noyée sous un seul catalogue. */
export const PASSAGES_PAR_DOCUMENT = 3;
/** Ce qu'un assistant reçoit au plus d'une recherche. */
export const PASSAGES_PAR_RECHERCHE = 8;
/** Mots gardés d'une question ou d'une liste de mots-clés. */
export const MOTS_CHERCHES_MAX = 16;

/**
 * Des mots qui disent COMMENT on demande, pas CE QU'on cherche. Le français de
 * PostgreSQL retire déjà « le », « quel », « notre »… mais pas « combien » ni
 * « faut » : les garder, c'est exiger qu'un passage les contienne pour être
 * jugé pertinent — et « Combien faut-il pour annuler ? » ne trouverait rien.
 *
 * « Prix », « tarif », « coût » en sont aussi : une grille tarifaire écrit
 * « Anodisation : 3,20 € HT », pas « le prix de l'anodisation est… ». Les
 * exiger faisait manquer la grille à « Quel est le prix de l'anodisation ? »
 * (`scripts/essai-recherche-documents.mts`). De même « à partir de ».
 */
const MOTS_DE_LA_QUESTION = new Set([
  "combien", "comment", "pourquoi", "quand", "quoi", "ou", "est", "ce", "cest", "estce", "il", "elle", "y", "a", "t",
  "faut", "falloir", "peut", "peux", "peuvent", "pouvons", "pouvez", "dois", "doit", "doivent", "devons", "devez",
  "fait", "faire", "fais", "font", "avoir", "etre", "sont", "suis", "va", "vais", "vont",
  "dire", "dis", "dit", "donne", "donner", "donnez", "rappelle", "rappeler", "explique", "expliquer", "trouve", "trouver",
  "sais", "savoir", "sait", "voudrais", "veux", "veut", "merci", "bonjour", "stp", "svp", "please",
  "on", "nous", "notre", "nos", "vous", "votre", "vos", "je", "moi", "mon", "ma", "mes", "tu", "ton", "ta", "tes",
  "quel", "quelle", "quels", "quelles", "lequel", "laquelle", "lesquels", "lesquelles", "qui", "que", "qu",
  "chez", "dans", "pour", "par", "avec", "sans", "sur", "sous", "entre", "selon", "apres", "avant",
  "le", "la", "les", "l", "un", "une", "des", "de", "du", "d", "au", "aux", "et", "ou", "en", "se", "s", "ne", "pas", "plus",
  "document", "documents", "fichier", "fichiers",
  "prix", "tarif", "tarifs", "cout", "couts", "coute", "coutent", "partir",
]);

/**
 * Les mots qu'on cherche, d'une question écrite par une personne : sans
 * accents (comme l'index, `sansAccents`), sans ponctuation, sans les mots de
 * la question elle-même, sans doublon.
 *
 * Le texte rendu ne contient que des lettres, des chiffres et des espaces :
 * c'est ce qui permet à la requête d'en faire une recherche PostgreSQL sans
 * qu'un caractère de la question en change la syntaxe.
 */
export function motsDeRecherche(question: string): string {
  const vus = new Set<string>();
  for (const mot of sansAccents(question).split(/[^a-z0-9]+/)) {
    if (mot.length < 2 && !/^\d$/.test(mot)) continue;
    if (MOTS_DE_LA_QUESTION.has(mot) || vus.has(mot)) continue;
    vus.add(mot);
    if (vus.size >= MOTS_CHERCHES_MAX) break;
  }
  return [...vus].join(" ");
}

/**
 * Combien des mots cherchés un passage doit contenir pour être retenu.
 *
 *   • une QUESTION : tous jusqu'à deux mots (« délai de rétractation » ne
 *     ramène pas les délais de livraison), la moitié au-delà ;
 *   • des MOTS-CLÉS proposés par le modèle : deux suffisent — il en donne
 *     plusieurs, synonymes compris, que nul passage ne porte tous.
 */
export type ModeDeRecherche = "question" | "mots_cles";

export function motsExiges(cherches: number, mode: ModeDeRecherche): number {
  if (cherches <= 0) return 0;
  if (mode === "mots_cles") return Math.min(cherches, 2);
  return cherches <= 2 ? cherches : Math.ceil(cherches / 2);
}

/** Un passage trouvé, avec ce qu'il faut pour le citer. */
export interface PassageTrouve {
  documentId: string;
  nom: string;
  /** La page d'un PDF — `null` pour un autre format. */
  page: number | null;
  texte: string;
  /** Écrit par un tiers (un catalogue fournisseur…) : à lire avec la prudence d'un texte extérieur. */
  tiers: boolean;
  /** Son dossier, « Commercial / Tarifs » (migration 095) ; absent à la racine. */
  dossier?: string;
}

/** « CGV 2026.pdf, p. 3 » — comment un passage est cité, à l'écran comme au modèle. */
export function citation(p: Pick<PassageTrouve, "nom" | "page">): string {
  return p.page ? `${p.nom}, p. ${p.page}` : p.nom;
}
