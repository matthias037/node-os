/**
 * Lire un tableur PAR COLONNES : le modèle reconnaît les colonnes, le code
 * recopie les lignes.
 *
 * ── Pourquoi (essai du 11/10/2026, sur un classeur de cinq feuilles) ─────────
 *
 * L'assistant faisait RÉÉCRIRE chaque ligne par le modèle. Sur un fichier de
 * quarante clients : 79 secondes (le premier modèle dépassait son délai), et
 * les trois autres feuilles — articles, fournisseurs, salariés — ignorées sans
 * un mot, la réponse s'arrêtant quand elle devenait longue. Le même défaut
 * avait été corrigé de la même façon dans le copilote du CRM (28 s → 5 s).
 *
 * Ici le modèle ne voit que les premières lignes de chaque feuille et ne rend
 * qu'une association : « cette feuille décrit des clients ; les titres sont à
 * la ligne 4 ; le nom est en colonne 1, le téléphone en colonne 3 ». Sa réponse
 * tient en quelques lignes, quelle que soit la taille du fichier — et ce qui
 * est recopié l'est sans une faute de frappe, puisque aucun modèle ne l'a
 * retapé.
 *
 * ── Ce module ne devine RIEN de plus que ce qui est écrit ───────────────────
 *
 * Une adresse illisible reste vide (« pas de mail », une virgule à la place du
 * point) ; un prix « sur devis » aussi. Deux réparations seulement, parce
 * qu'elles ne changent pas la donnée : le zéro qu'Excel retire d'un numéro de
 * téléphone saisi comme un nombre, et la mise en forme d'un numéro français.
 * Chacune est écrite dans `source`, que l'écran de relecture affiche.
 *
 * ⚠️  Module PUR : ni réseau, ni base, ni `server-only`. C'est ce qui permet
 *     de l'éprouver ligne à ligne, et à l'écran de s'en servir s'il le faut.
 */

import { CHAMPS_PAR_NATURE, type FicheProposee, type NatureFiche } from "@/config/onboarding-fiches";

export interface TableauLu {
  feuille: string;
  lignes: string[][];
  /** Le numéro de chaque ligne dans le fichier. Absent : le rang, à partir de 1. */
  numeros?: number[];
  lignesNonLues?: number;
}

export type NatureDeFeuille = NatureFiche | "aucune";

export interface Association {
  feuille: string;
  nature: NatureDeFeuille;
  /** Rang, dans `lignes`, de la ligne des titres ; -1 s'il n'y en a pas. */
  ligneTitres: number;
  /** Champ → rang de la colonne (à partir de 0). Un champ absent n'a pas de colonne. */
  colonnes: Record<string, number>;
}

/** Fiches proposées au plus : au-delà, l'écran de relecture ne se relit plus. */
export const FICHES_MAX = 100;

/** Lignes de chaque feuille montrées au modèle. */
const LIGNES_APERCU = 14;
const COLONNES_APERCU = 24;
const CARACTERES_CELLULE = 40;

/** Un second numéro (« portable », « tél 2 ») : il sert quand le premier manque. */
const SECOURS = "telephone2";

const NATURES: readonly NatureFiche[] = ["client", "fournisseur", "article", "salarie"];

function champsAdmis(nature: NatureFiche): string[] {
  const cles = CHAMPS_PAR_NATURE[nature].map((c) => c.cle);
  return cles.includes("telephone") ? [...cles, SECOURS] : cles;
}

// ── Ce que le modèle voit ───────────────────────────────────────────────────

/**
 * Les premières lignes de chaque feuille, cellules numérotées.
 *
 * Chaque cellule porte son rang (« 3=02 31… ») : le modèle n'a pas à compter
 * des séparateurs, ce qu'il fait mal dès qu'une ligne a des cases vides.
 */
export function apercu(tableaux: readonly TableauLu[]): string {
  return tableaux
    .map((t) => {
      const lignes = t.lignes.slice(0, LIGNES_APERCU).map((ligne, rang) => {
        const cellules = ligne
          .slice(0, COLONNES_APERCU)
          // Une cellule à adresse n'est pas coupée : une adresse tronquée ne serait
          // plus reconnue par le bouclier, et son début partirait en clair.
          .map((v, col) => (v === "" ? "" : `${col}=${v.includes("@") ? v.slice(0, 160) : v.slice(0, CARACTERES_CELLULE)}`))
          .filter((v) => v !== "");
        return `L${rang}: ${cellules.join(" ¦ ")}`;
      });
      const reste = t.lignes.length - lignes.length;
      return [
        `### Feuille « ${t.feuille} » — ${t.lignes.length} ligne(s)`,
        ...lignes,
        ...(reste > 0 ? [`… et ${reste} autre(s) ligne(s) de la même forme.`] : []),
      ].join("\n");
    })
    .join("\n\n");
}

/** La consigne donnée au modèle : une association par feuille, rien d'autre. */
export function consigneAssociation(): string {
  const formes = NATURES.map((n) => `  "${n}" → ${champsAdmis(n).map((c) => `"${c}"`).join(", ")}`).join("\n");
  return `Tu reçois l'aperçu d'un classeur déposé par le dirigeant d'une PME : pour
chaque feuille, ses premières lignes. Chaque ligne commence par son rang (L0,
L1…) et chaque cellule par le rang de sa colonne (0=…, 1=…).

Pour CHAQUE feuille, dis trois choses :
- "nature" : ce que ses lignes décrivent — "client", "fournisseur", "article",
  "salarie" — ou "aucune" si ce n'est pas une de ces listes (notes, planning
  seul, calculs). Un tarif est une liste d'articles. Une liste ancienne, ou
  marquée « pas à jour », reste une liste : c'est le dirigeant qui triera ;
- "ligneTitres" : le rang de la ligne qui porte les titres des colonnes, -1 s'il
  n'y en a pas ;
- "colonnes" : pour chaque champ, le rang de la colonne qui le contient. N'y mets
  QUE les champs qui ont une colonne.

Champs possibles selon la nature — n'en invente aucun autre :
${formes}

"nom" est la raison sociale, le nom de la personne ou la désignation de
l'article — jamais un interlocuteur ni un commentaire. "telephone2" est un
second numéro (portable). Une liste de salariés a un prénom ou un poste.
Certaines valeurs sont remplacées par des jetons (__PII_EMAIL_1__,
__PII_PHONE_2__…) : ce sont des e-mails et des téléphones protégés pendant le
transport, lis-les comme tels.

Tu ne recopies AUCUNE ligne. Réponds UNIQUEMENT par un objet JSON :
{ "feuilles": [ { "feuille": "nom exact de la feuille", "nature": "client", "ligneTitres": 0, "colonnes": { "nom": 1, "telephone": 3 } } ] }`;
}

// ── Ce que le modèle répond, vérifié ────────────────────────────────────────

const entier = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/**
 * L'association rendue par le modèle pour une feuille, ou `null` si elle est
 * inutilisable — l'appelant retombe alors sur les titres (`associerParTitres`).
 *
 * Rien n'est cru sur parole : une nature inconnue, un rang hors de la feuille,
 * un champ qui n'existe pas pour cette nature sont écartés. Une feuille dite
 * « client » sans colonne de nom ne vaut rien : c'est le nom qui fait la fiche.
 */
export function associationDuModele(brut: unknown, tableau: TableauLu, rang: number): Association | null {
  const feuilles = (brut as { feuilles?: unknown } | null)?.feuilles;
  if (!Array.isArray(feuilles)) return null;
  const candidates = feuilles.filter((f): f is Record<string, unknown> => !!f && typeof f === "object");
  // Par son nom d'abord ; à défaut par sa place, si le modèle a rendu autant de
  // feuilles qu'il en a reçu (un nom recopié avec une faute ne doit pas tout perdre).
  const o = candidates.find((f) => f.feuille === tableau.feuille) ?? (candidates.length === feuilles.length ? candidates[rang] : undefined);
  if (!o) return null;

  if (o.nature === "aucune") return { feuille: tableau.feuille, nature: "aucune", ligneTitres: -1, colonnes: {} };
  const nature = NATURES.find((n) => n === o.nature);
  if (!nature) return null;

  const largeur = Math.max(0, ...tableau.lignes.map((l) => l.length));
  const titres = entier(o.ligneTitres);
  const ligneTitres = titres !== null && titres >= 0 && titres < tableau.lignes.length ? titres : -1;

  const colonnes: Record<string, number> = {};
  const recues = o.colonnes && typeof o.colonnes === "object" ? (o.colonnes as Record<string, unknown>) : {};
  for (const champ of champsAdmis(nature)) {
    const col = entier(recues[champ]);
    if (col !== null && col >= 0 && col < largeur) colonnes[champ] = col;
  }
  if (colonnes.nom === undefined && !(nature === "salarie" && colonnes.prenom !== undefined)) return null;
  return { feuille: tableau.feuille, nature, ligneTitres, colonnes };
}

// ── Sans le modèle : reconnaître les colonnes à leurs titres ────────────────

const TITRES: readonly (readonly [string, RegExp])[] = [
  ["prenom", /pr[ée]nom/i],
  ["email", /mail|courriel/i],
  ["telephone", /t[ée]l|\bport\b|portable|mobile|gsm/i],
  ["siret", /siret|siren|\btva\b/i],
  ["ville", /ville|commune|\bcp\b|code postal/i],
  ["reference", /\br[ée]f|\bcode\b/i],
  ["prix", /prix|\bpu\b|p\.u|tarif/i],
  ["unite", /unit[ée]/i],
  ["poste", /poste|fonction|emploi|m[ée]tier/i],
  ["nom", /\bnom\b|raison|soci[ée]t[ée]|client|d[ée]signation|d[ée]nomination|libell[ée]|article|produit|prestation|fournisseur|entreprise/i],
];
const TITRE_D_ARTICLE = /d[ée]signation|libell[ée]|article|produit|prestation/i;

/** Les champs que les cellules d'une ligne nomment : champ → colonne(s), dans l'ordre. */
function champsNommes(ligne: readonly string[]): Map<string, number[]> {
  const trouves = new Map<string, number[]>();
  ligne.forEach((cellule, col) => {
    // Un titre est court : une phrase qui contient « client » n'en est pas un.
    if (cellule === "" || cellule.length > 30) return;
    const champ = TITRES.find(([, motif]) => motif.test(cellule))?.[0];
    if (champ) trouves.set(champ, [...(trouves.get(champ) ?? []), col]);
  });
  return trouves;
}

/**
 * L'association déduite des seuls titres de colonnes.
 *
 * Elle sert de FILET : quand le modèle ne répond pas, ou rend une association
 * inutilisable, un classeur aux titres ordinaires (« Nom », « Tél », « Mail »)
 * est lu quand même — sans attendre et sans rien coûter.
 */
export function associerParTitres(tableau: TableauLu): Association {
  const aucune: Association = { feuille: tableau.feuille, nature: "aucune", ligneTitres: -1, colonnes: {} };

  let ligneTitres = -1;
  let meilleurs = new Map<string, number[]>();
  tableau.lignes.slice(0, 20).forEach((ligne, rang) => {
    const trouves = champsNommes(ligne);
    // Deux titres au moins, dont celui du nom : une ligne de données qui
    // contient par hasard le mot « mail » n'est pas une ligne de titres.
    if (trouves.size >= 2 && (trouves.has("nom") || trouves.has("prenom")) && trouves.size > meilleurs.size) {
      ligneTitres = rang;
      meilleurs = trouves;
    }
  });
  if (ligneTitres === -1) return aucune;

  const col = (champ: string) => meilleurs.get(champ)?.[0];
  const titreDuNom = col("nom") === undefined ? "" : tableau.lignes[ligneTitres][col("nom")!];
  let nature: NatureDeFeuille;
  if (col("prenom") !== undefined) nature = "salarie";
  else if (col("prix") !== undefined || TITRE_D_ARTICLE.test(titreDuNom)) nature = "article";
  else if (/fourn/i.test(titreDuNom) || /fourn/i.test(tableau.feuille)) nature = "fournisseur";
  else nature = "client";

  const colonnes: Record<string, number> = {};
  for (const champ of champsAdmis(nature)) {
    const c = champ === SECOURS ? meilleurs.get("telephone")?.[1] : col(champ);
    if (c !== undefined) colonnes[champ] = c;
  }
  if (colonnes.nom === undefined && colonnes.prenom === undefined) return aucune;
  return { feuille: tableau.feuille, nature, ligneTitres, colonnes };
}

/**
 * L'association retenue : celle du modèle, complétée par les titres.
 *
 * Le modèle a le dernier mot là où il s'est prononcé — il a vu les données, pas
 * seulement les titres. Les titres ne font que combler un champ qu'il a laissé
 * de côté, et encore : sur la même ligne de titres, pour ne pas mélanger deux
 * lectures de la feuille.
 *
 * ⚠️  Une exception, et elle penche du côté de la PROPOSITION : quand le modèle
 *     dit « aucune liste » d'une feuille dont les titres en désignent une. À
 *     l'essai du 11/10/2026 il a écarté le tarif entier — dix articles — parce
 *     que son bandeau disait « PAS À JOUR ». Ce n'est pas à lui d'en juger : la
 *     personne décochera ce qu'elle ne veut pas, alors qu'une feuille tue ne
 *     lui laisse rien à décider.
 */
export function associer(tableau: TableauLu, duModele: Association | null): Association {
  const parTitres = associerParTitres(tableau);
  if (!duModele) return parTitres;
  if (duModele.nature === "aucune") return parTitres;
  if (duModele.nature !== parTitres.nature || duModele.ligneTitres !== parTitres.ligneTitres) {
    return duModele;
  }
  const prises = new Set(Object.values(duModele.colonnes));
  const colonnes = { ...duModele.colonnes };
  for (const [champ, col] of Object.entries(parTitres.colonnes)) {
    if (colonnes[champ] === undefined && !prises.has(col)) colonnes[champ] = col;
  }
  return { ...duModele, colonnes };
}

// ── Les valeurs, nettoyées sans rien inventer ───────────────────────────────

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

/** La première adresse valable de la cellule, ou vide. */
export function emailLisible(cellule: string): string {
  return cellule.match(EMAIL)?.[0].toLowerCase() ?? "";
}

export interface Telephone {
  valeur: string;
  /** Vrai quand le zéro de tête, retiré par Excel, a été remis. */
  zeroRetabli: boolean;
}

/**
 * Un numéro français, où qu'il soit dans la cellule : dix chiffres commençant
 * par 0, ou l'indicatif +33 / 0033 suivi de neuf. Ni chiffre collé avant, ni
 * paire de chiffres en trop après — « 02 61 91 10 03 04 » n'est pas un numéro,
 * et l'on ne recolle pas des chiffres épars (« devis 0125 du 12/03/19 »).
 */
const FRANCAIS = /(?<![\d+])(?:(?:\+|00)33[\s.\-]*(?:\(0\)[\s.\-]*)?|0)([1-9](?:[\s.\-]*\d{2}){4})(?![\s.\-]*\d)/;

const enPaires = (chiffres: string) => chiffres.replace(/(\d{2})(?=\d)/g, "$1 ");

/**
 * Le numéro de téléphone d'une cellule, mis en forme s'il est français, ou vide.
 *
 * « 261911006 » est ce qu'Excel garde de « 02 61 91 10 06 » quand la cellule
 * est un nombre : neuf chiffres, dont le premier n'est pas zéro. Le zéro est
 * remis — c'est le même numéro — et la réparation est signalée.
 *
 * Un commentaire autour du numéro ne le perd pas (« 02 61 91 10 03 (le
 * matin) ») ; de deux numéros dans la même case, c'est le premier.
 */
export function telephoneLisible(cellule: string): Telephone {
  const brut = cellule.trim();
  if (/^[1-9]\d{8}$/.test(brut)) return { valeur: enPaires(`0${brut}`), zeroRetabli: true };

  const national = brut.match(FRANCAIS)?.[1];
  if (national) return { valeur: enPaires(`0${national.replace(/\D/g, "")}`), zeroRetabli: false };

  // Hors de France : laissé tel qu'il est écrit, si la case n'est que cela.
  if (/^(?:\+|00)(?!33)[0-9 ().\-]{7,20}$/.test(brut)) return { valeur: brut.replace(/\s+/g, " "), zeroRetabli: false };
  return { valeur: "", zeroRetabli: false };
}

/** SIREN (9 chiffres), SIRET (14) ou numéro de TVA intracommunautaire ; sinon vide. */
export function siretLisible(cellule: string): string {
  const compact = cellule.replace(/[\s.\-]/g, "").toUpperCase();
  return /^(\d{9}|\d{14}|[A-Z]{2}[0-9A-Z]{2}\d{9})$/.test(compact) ? compact : "";
}

/** « 14400 BAYEUX » → « Bayeux ». Le code postal et le département sont retirés. */
export function villeLisible(cellule: string): string {
  const sans = cellule
    .replace(/\b\d{5}\b/g, " ")
    .replace(/\(\s*\d{2,3}\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[,;\-–]\s*/, "");
  if (!/[A-Za-zÀ-ÿ]/.test(sans)) return "";
  // Tout en capitales ou tout en minuscules : c'est la saisie, pas le nom.
  const uniforme = sans === sans.toUpperCase() || sans === sans.toLowerCase();
  return uniforme ? sans.toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toUpperCase()) : sans;
}

/** « 1 890,00 € » → « 1890 » ; « 42,50 » → « 42.5 » ; « sur devis » → vide. */
export function prixLisible(cellule: string): string {
  const m = cellule.replace(/[\s\u00a0\u202f]/g, "").match(/^(?:env\.?|~|≈)?(\d+(?:[.,]\d+)?)(?:€|eur|euros?)?(?:ht)?(?:\/.*)?$/i);
  if (!m) return "";
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) ? String(n) : "";
}

const texte = (cellule: string) => cellule.replace(/\s+/g, " ").trim();

// ── Les lignes qui ne sont pas des fiches ───────────────────────────────────

/** Formes juridiques et civilités : elles ne distinguent pas deux fiches. */
const MOTS_VIDES = new Set(["sarl", "sas", "sasu", "sa", "eurl", "sci", "earl", "gaec", "scop", "ets", "etablissements", "ste", "societe", "m", "mr", "mme", "mlle", "dr", "vve", "famille", "et", "de", "du", "des", "la", "le", "les", "l", "d"]);

/** Les mots qui font l'identité d'un nom : sans accents, sans casse, sans parenthèses. */
export function motsDuNom(nom: string): string[] {
  const plat = nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ");
  return [...new Set(plat.match(/[a-z0-9]+/g) ?? [])].filter((m) => !MOTS_VIDES.has(m)).sort();
}

export type MotifEcart = "titre" | "total" | "note" | "sans_nom";

/**
 * Pourquoi une ligne n'est pas une fiche — ou `null` si elle en est une.
 *
 * `seule` : le nom est la SEULE cellule remplie de la ligne. C'est le cas d'un
 * client dont on ne sait que le nom, mais aussi de toutes les phrases laissées
 * sous un tableau (« TVA 10 % si rénovation !! »). Une phrase se reconnaît à sa
 * ponctuation ou à sa longueur ; un nom seul, lui, reste proposé.
 */
export function motifEcart(nom: string, titre: string, seule: boolean): MotifEcart | null {
  if (!/\p{L}/u.test(nom)) return "sans_nom";
  if (titre !== "" && nom.toLowerCase() === titre.toLowerCase()) return "titre";
  if (/^(sous[\s-]*)?tota(l|ux)\b/i.test(nom)) return "total";
  if (seule && (nom.length > 60 || /[:!?]|^\(|-{3,}|={3,}|\*{3,}/.test(nom))) return "note";
  return null;
}

// ── Les fiches d'une feuille ────────────────────────────────────────────────

export interface FichesDeFeuille {
  feuille: string;
  nature: NatureDeFeuille;
  fiches: FicheProposee[];
  /** Lignes fusionnées dans une autre : même nom, ou même téléphone / e-mail et un mot du nom en commun. */
  doublons: number;
  /** Lignes écartées, par motif (titres répétés, totaux, notes, lignes sans nom). */
  ecartees: number;
}

function cleDeTelephone(valeur: string): string {
  return valeur.replace(/\D/g, "");
}

/** Un nom à plat : sans accents ni casse, espaces réduits — mais TOUT le reste gardé. */
function nomAPlat(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

interface Reperee {
  /** Les mots du nom, formes juridiques et parenthèses retirées. */
  mots: string[];
  /** Le nom entier, à plat. */
  exact: string;
  /** Ce qui désigne la fiche sans la nommer : e-mail et téléphone, ou référence d'un article. */
  reperes: string[];
}

/**
 * Deux lignes désignent-elles la même fiche ?
 *
 * Une personne ou une société : même nom, aux formes juridiques, aux accents et
 * aux parenthèses près (« lemoine sarl (charpente) »). Ou bien : même téléphone
 * ou même e-mail, ET au moins un mot du nom en commun — un numéro partagé seul
 * ne suffit pas (un gérant a souvent deux sociétés).
 *
 * ⚠️  Un ARTICLE, non : ce qui est entre parenthèses le distingue justement
 *     (« Déplacement (- de 20 km) » et « Déplacement (+ de 20 km) » sont deux
 *     lignes du tarif — elles étaient fusionnées à l'essai du 11/10/2026). Deux
 *     articles ne sont les mêmes qu'à désignation IDENTIQUE ou même référence.
 */
function memeFiche(nature: NatureFiche, a: Reperee, b: Reperee): boolean {
  if (nature === "article") return a.exact === b.exact || a.reperes.some((r) => b.reperes.includes(r));
  if (a.mots.length > 0 && a.mots.join(" ") === b.mots.join(" ")) return true;
  return a.reperes.some((r) => b.reperes.includes(r)) && a.mots.some((m) => b.mots.includes(m));
}

/** Les fiches qu'une feuille contient, d'après son association. */
export function fichesDeFeuille(tableau: TableauLu, association: Association): FichesDeFeuille {
  const vide: FichesDeFeuille = { feuille: tableau.feuille, nature: association.nature, fiches: [], doublons: 0, ecartees: 0 };
  if (association.nature === "aucune") return vide;
  const nature = association.nature;
  const c = association.colonnes;
  const lire = (ligne: readonly string[], champ: string) => (c[champ] === undefined ? "" : texte(ligne[c[champ]] ?? ""));
  const titres = association.ligneTitres >= 0 ? tableau.lignes[association.ligneTitres] : [];
  const colonneDuNom = c.nom ?? c.prenom;
  const titreDuNom = texte(titres[colonneDuNom] ?? "");
  const ou = tableau.feuille ? `« ${tableau.feuille} », ` : "";

  const retenues: (Reperee & { fiche: FicheProposee })[] = [];
  let doublons = 0;
  let ecartees = 0;

  tableau.lignes.forEach((ligne, rang) => {
    if (rang <= association.ligneTitres) return;
    const nomBrut = nature === "salarie" && c.nom === undefined ? lire(ligne, "prenom") : lire(ligne, "nom");
    if (nomBrut === "") {
      // Une ligne sans nom n'est comptée que si elle porte autre chose à
      // l'endroit des données : un bandeau ou un reste d'essai, pas du vide.
      if (ligne.some((v) => v !== "")) ecartees += 1;
      return;
    }
    const seule = ligne.filter((v) => v !== "").length === 1;
    if (motifEcart(nomBrut, titreDuNom, seule) !== null) {
      ecartees += 1;
      return;
    }

    const champs: Record<string, string> = {};
    const remarques: string[] = [];
    for (const { cle } of CHAMPS_PAR_NATURE[nature]) {
      const brut = lire(ligne, cle);
      if (cle === "email") {
        champs[cle] = emailLisible(brut);
        if (brut !== "" && champs[cle] === "" && brut.includes("@")) remarques.push("e-mail illisible, laissé vide");
      } else if (cle === "telephone") {
        let t = telephoneLisible(brut);
        if (t.valeur === "") t = telephoneLisible(lire(ligne, SECOURS));
        champs[cle] = t.valeur;
        if (t.zeroRetabli) remarques.push("zéro du téléphone rétabli");
      } else if (cle === "siret") champs[cle] = siretLisible(brut);
      else if (cle === "ville") champs[cle] = villeLisible(brut);
      else if (cle === "prix") champs[cle] = prixLisible(brut);
      else champs[cle] = brut;
    }

    const identite = nature === "salarie" ? `${champs.prenom ?? ""} ${champs.nom ?? ""}` : champs.nom;
    const candidate = {
      fiche: {
        nature,
        champs,
        source: `${ou}ligne ${tableau.numeros?.[rang] ?? rang + 1}${remarques.length > 0 ? ` — ${remarques.join(", ")}` : ""}`,
      },
      mots: motsDuNom(identite),
      exact: nomAPlat(identite),
      reperes: (nature === "article"
        ? [nomAPlat(champs.reference ?? "")]
        : [champs.email ?? "", cleDeTelephone(champs.telephone ?? "")]
      ).filter((r) => r !== ""),
    };

    const jumelle = retenues.find((r) => memeFiche(nature, r, candidate));
    if (!jumelle) {
      retenues.push(candidate);
      return;
    }
    // La première ligne reste ; la suivante ne fait que combler ses vides.
    doublons += 1;
    for (const [cle, valeur] of Object.entries(champs)) {
      if (!jumelle.fiche.champs[cle] && valeur) jumelle.fiche.champs[cle] = valeur;
    }
  });

  return { ...vide, fiches: retenues.map((r) => r.fiche), doublons, ecartees };
}

// ── Le classeur entier, et ce qu'on en dit ──────────────────────────────────

/** Ce qui a été lu, pour l'écran : toutes les lignes des feuilles visibles, sauf au-delà du plafond. */
export function etendueLue(tableaux: readonly TableauLu[]): { lignesLues: number; lignesTotales: number; tronque: boolean } {
  const lignesLues = tableaux.reduce((s, t) => s + t.lignes.length, 0);
  const nonLues = tableaux.reduce((s, t) => s + (t.lignesNonLues ?? 0), 0);
  return { lignesLues, lignesTotales: lignesLues + nonLues, tronque: nonLues > 0 };
}

export interface LectureParColonnes {
  fiches: FicheProposee[];
  /** Fiches trouvées avant le plafond de l'écran. */
  total: number;
  message: string;
}

const PLURIELS: Record<NatureFiche, readonly [string, string]> = {
  client: ["client", "clients"],
  fournisseur: ["fournisseur", "fournisseurs"],
  article: ["article", "articles"],
  salarie: ["salarié", "salariés"],
};

const compter = (n: number, [un, plusieurs]: readonly [string, string]) => `${n} ${n > 1 ? plusieurs : un}`;

/**
 * Toutes les fiches d'un classeur, et la phrase qui en rend compte.
 *
 * Le message est ÉCRIT ICI, pas par le modèle : il donne des comptes exacts, et
 * il dit ce qui n'a pas été repris — les feuilles sans liste, la feuille
 * masquée, les fiches au-delà du plafond. L'essai du 11/10/2026 avait rendu
 * 28 clients et tu trois feuilles entières.
 */
export function lireParColonnes(
  tableaux: readonly TableauLu[],
  associations: readonly Association[],
  o: { feuillesMasquees?: readonly string[] } = {},
): LectureParColonnes {
  const parFeuille = tableaux.map((t, i) => fichesDeFeuille(t, associations[i]));
  const toutes = parFeuille.flatMap((f) => f.fiches);
  const fiches = toutes.slice(0, FICHES_MAX);

  if (toutes.length === 0) {
    return {
      fiches: [],
      total: 0,
      message:
        "Je n'ai reconnu dans ce fichier ni clients, ni fournisseurs, ni articles, ni salariés. " +
        "Il me faut un tableau avec une ligne de titres (Nom, Téléphone, E-mail…) et une fiche par ligne.",
    };
  }

  const comptes = NATURES.map((n) => [n, toutes.filter((f) => f.nature === n).length] as const)
    .filter(([, n]) => n > 0)
    .map(([n, combien]) => compter(combien, PLURIELS[n]));
  const phrases = [`J'ai trouvé ${comptes.length > 1 ? `${comptes.slice(0, -1).join(", ")} et ${comptes.at(-1)}` : comptes[0]}.`];

  const doublons = parFeuille.reduce((s, f) => s + f.doublons, 0);
  const ecartees = parFeuille.reduce((s, f) => s + f.ecartees, 0);
  const tri = [
    doublons > 0 ? `${compter(doublons, ["doublon fusionné", "doublons fusionnés"])}` : "",
    ecartees > 0 ? `${compter(ecartees, ["ligne écartée", "lignes écartées"])} (titres, totaux, notes)` : "",
  ].filter((p) => p !== "");
  if (tri.length > 0) phrases.push(`${tri.join(", ")}.`.replace(/^./, (l) => l.toUpperCase()));

  const sansListe = parFeuille.filter((f) => f.nature === "aucune" && f.feuille !== "").map((f) => `« ${f.feuille} »`);
  if (sansListe.length > 0) phrases.push(`Sans liste à reprendre : ${sansListe.join(", ")}.`);
  const masquees = (o.feuillesMasquees ?? []).map((f) => `« ${f} »`);
  if (masquees.length > 0) phrases.push(`${masquees.length > 1 ? "Feuilles masquées, non lues" : "Feuille masquée, non lue"} : ${masquees.join(", ")}.`);
  const nonLues = tableaux.reduce((s, t) => s + (t.lignesNonLues ?? 0), 0);
  if (nonLues > 0) phrases.push(`${compter(nonLues, ["ligne n'a pas été lue", "lignes n'ont pas été lues"])} : le fichier est trop long, découpez-le.`);
  if (toutes.length > fiches.length) {
    phrases.push(`Je vous en montre ${fiches.length} sur ${toutes.length} : créez celles-ci, puis déposez le reste dans un second fichier.`);
  }
  phrases.push("Relisez, décochez ce qui ne convient pas : rien n'est enregistré avant.");

  return { fiches, total: toutes.length, message: phrases.join(" ") };
}
