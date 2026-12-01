import { texteDeNote } from "@/lib/texte-note";

/**
 * « Que fait cette entreprise ? » — lu dans ce que ses fiches en disent déjà.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT QUE CE MODULE FERME
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 12/10/2026, à « liste-moi toutes les entreprises qui font de l'usinage »,
 * l'assistant du CRM a dépensé quatre crédits — un champ deviné, la structure
 * relue, un filtre sur le secteur des entreprises du carnet — pour répondre
 * « aucune ». Sept pistes en faisaient : leur métier était écrit dans leur NOTE
 * (« Usinage, mécanique »), là où tous nos imports le rangent faute de champ.
 * Aucun outil n'y cherchait.
 *
 * Le métier d'une entreprise est écrit à trois endroits, jamais au même :
 *
 *   • son SECTEUR, quand quelqu'un l'a choisi sur la fiche ;
 *   • son NOM (« Atelier mécanique d'usinage ») ;
 *   • ses NOTES — une ligne « Secteur : … » ou « Métier : … » posée par
 *     l'import, ou une phrase écrite par un commercial.
 *
 * Ce module dit, pour un texte et un mot, si le texte PARLE de ce mot — et, pour
 * une ligne de note, si elle parle de l'activité ou d'autre chose. C'est la
 * seconde question qui compte : « Dirigeant : Paul CHARPENTIER » contient
 * « charpentier », « 12 rue du Bois » contient « bois », et aucune des deux
 * lignes ne dit ce que fait l'entreprise.
 *
 * ⚠️  PUR : partagé par l'outil, par ses tests et par le banc d'essai, qui
 *     rejoue ainsi le même tri.
 */

// Les signes d'accent, une fois la lettre décomposée. Écrits par leurs codes :
// collés tels quels dans une classe de caractères, ils sont invisibles.
const ACCENTS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");

/** Sans accents ni casse : « Mécanique » et « MECANIQUE » sont le même mot. */
export function plat(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(ACCENTS, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[’ʼ`]/g, "'");
}

/* ─────────────────────────── Les mots cherchés ─────────────────────────── */

export interface MotCherche {
  /** Tel que le modèle l'a donné : « mécanique de précision ». */
  texte: string;
  /** Ses mots utiles, à plat et au singulier : ["mecanique", "precision"]. */
  jetons: string[];
  /**
   * Les motifs de recherche du site : « %mécanique%précision% », et le même
   * dans l'autre sens — voir `motifsDe`.
   */
  motifs: string[];
}

const MOTS_VIDES = new Set([
  "de", "du", "des", "d", "la", "le", "les", "l", "un", "une", "et", "ou", "en", "au", "aux", "a",
  "sur", "pour", "par", "dans", "avec", "qui", "que", "font", "fait", "faire",
]);

/**
 * Les mots qui ne désignent aucun métier.
 *
 * ⚠️  Seuls, ils ramèneraient tout le fichier : « entreprise » est dans une
 *     fiche sur deux. Dans une expression (« travaux publics »), ils restent.
 */
const TROP_VAGUES = new Set([
  "entreprise", "societe", "activite", "secteur", "metier", "domaine", "artisan", "client", "piste",
  "prospect", "fournisseur", "fiche", "professionnel", "specialiste", "travaux", "service", "prestation",
]);

/** Le nombre de façons de dire un métier qu'on accepte dans un appel. */
export const MOTS_MAX = 8;

/**
 * Les motifs d'une expression, dans tous les ordres de ses mots.
 *
 * ⚠️  Un motif du site est ORDONNÉ : « %mécanique%précision% » ne lit pas
 *     « Précision Mécanique du Bessin ». Avec les deux ordres, la fiche est
 *     trouvée (rejoué sur un vrai Frappe, celui du poste, le 12/10/2026).
 *     Deux mots donnent deux motifs, trois en donnent six ; au-delà,
 *     l'ordre donné seul — une expression de quatre mots se dit rarement à
 *     l'envers. Le tri, lui, ne regarde jamais l'ordre (`ditLeMot`).
 */
function motifsDe(mots: readonly string[]): string[] {
  if (mots.length < 2 || mots.length > 3) return [`%${mots.join("%")}%`];
  const ordres = (reste: readonly string[]): string[][] =>
    reste.length <= 1 ? [[...reste]] : reste.flatMap((m, i) => ordres([...reste.slice(0, i), ...reste.slice(i + 1)]).map((s) => [m, ...s]));
  return [...new Set(ordres(mots).map((o) => `%${o.join("%")}%`))];
}

/**
 * « menuisiers » → « menuisier » : le singulier est contenu dans le pluriel,
 * jamais l'inverse. Les mots courts gardent leur fin (« bois », « gros »).
 */
function singulier(mot: string): string {
  return mot.length >= 5 && /[sx]$/.test(mot) ? mot.slice(0, -1) : mot;
}

/**
 * Les mots à chercher, tels que le site et le tri les attendent.
 *
 * `ecartes` rend ce qui n'a pas été cherché, pour que le modèle le sache : un
 * mot retiré sans rien dire ferait croire qu'il n'a rien donné.
 */
export function motsCherches(brut: unknown): { mots: MotCherche[]; ecartes: string[] } {
  const donnes = (Array.isArray(brut) ? brut : typeof brut === "string" ? brut.split(/[,;\n]/) : [])
    .map((m) => String(m ?? "").trim().slice(0, 60))
    .filter(Boolean);

  const mots: MotCherche[] = [];
  const ecartes: string[] = [];
  const vus = new Set<string>();

  for (const texte of donnes) {
    // Deux découpes du même texte : à plat pour comparer, avec ses accents pour
    // le site — sa comparaison les ignore, mais on ne lui retire rien.
    const morceaux = texte.toLowerCase().replace(/[’ʼ`]/g, "'").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const gardes = morceaux.filter((m) => !MOTS_VIDES.has(plat(m)));
    const utiles = gardes.map(singulier);
    const jetons = utiles.map(plat);
    const seul = jetons.length === 1 ? jetons[0] : null;
    // Vague au singulier comme au pluriel : « travaux » devient « travau ».
    const vague = seul !== null && (TROP_VAGUES.has(seul) || TROP_VAGUES.has(plat(gardes[0])));
    if (jetons.length === 0 || (seul !== null && seul.length < 3) || vague) {
      ecartes.push(texte);
      continue;
    }
    const cle = jetons.join(" ");
    if (vus.has(cle)) continue;
    vus.add(cle);
    if (mots.length >= MOTS_MAX) {
      ecartes.push(texte);
      continue;
    }
    mots.push({ texte, jetons, motifs: motifsDe(utiles) });
  }
  return { mots, ecartes };
}

/**
 * Ce jeton est-il DIT dans ce texte (déjà à plat) ?
 *
 * ── Trois règles, selon la longueur ────────────────────────────────────────
 *
 * Le site cherche une suite de lettres, où qu'elle soit. C'est juste pour un
 * mot long (« usinage » dans « Normandusinage ») et faux pour un mot court :
 *
 *   • « pose » est dans « proposer » et « composer » — donc dans une note de
 *     commercial sur deux ;
 *   • « bois » est dans « boisson », « porte » dans « transporteur ».
 *
 * Six lettres et plus : n'importe où. Cinq : au début d'un mot (« porte » lit
 * « portes », pas « transporteur »). Quatre et moins : le mot entier, pluriel
 * admis (« bois », pas « boisson »).
 */
function ditLeJeton(texteAPlat: string, jeton: string): boolean {
  if (jeton.length >= 6) return texteAPlat.includes(jeton);
  const fin = jeton.length <= 4 ? "s?(?![a-z0-9])" : "";
  // Un jeton ne porte que des lettres et des chiffres : rien à échapper.
  return new RegExp(`(?<![a-z0-9])${jeton}${fin}`).test(texteAPlat);
}

/** Ce texte dit-il ce mot — tous ses jetons, dans la même phrase ? */
export function ditLeMot(texte: string, mot: MotCherche): boolean {
  const t = plat(texte);
  return mot.jetons.every((j) => ditLeJeton(t, j));
}

/* ─────────────────────── Ce que dit une ligne de note ─────────────────────── */

/**
 * De quoi parle la ligne où le mot a été lu.
 *
 *   « activite »  elle dit le métier (« Secteur : Usinage, mécanique ») ;
 *   « texte »     une phrase libre — plausible, à lire ;
 *   « hors »      une adresse, un nom de personne, un lien : pas l'activité.
 */
export type Poids = "activite" | "texte" | "hors";

/** Les libellés sous lesquels un import ou une personne range le métier. */
const LIBELLES_ACTIVITE = [
  "metier", "secteur", "activite", "domaine", "specialite", "famille", "categorie", "branche",
  "naf", "code naf", "ape", "code ape", "libelle naf", "libelle ape", "corps de metier", "corps d'etat",
  "savoir-faire", "savoir faire", "prestations", "prestation", "produits", "produit", "services",
];

/** Ceux qui rangent une personne, une adresse ou un identifiant. */
const LIBELLES_HORS = [
  "adresse", "dirigeant", "dirigeants", "gerant", "gerante", "president", "presidente", "contact",
  "interlocuteur", "prenom", "nom du", "nom de famille", "telephone", "tel", "mobile", "portable", "fax",
  "e-mail", "email", "mail", "courriel", "site", "web", "url", "siren", "siret", "tva", "ville", "commune",
  "code postal", "cp", "departement", "region", "pays", "fiche", "carte", "google maps", "linkedin",
  "source", "origine", "commercial", "distance",
];

const LIGNE_A_LIBELLE = /^([^:]{2,40}?)\s*:\s*(.*)$/;

function commencePar(libelle: string, liste: readonly string[]): boolean {
  return liste.some((l) => libelle === l || libelle.startsWith(`${l} `));
}

/** Le libellé d'une ligne « Libellé : valeur », à plat — ou `null` si elle n'en a pas. */
function libelleDe(ligne: string): { libelle: string; valeur: string } | null {
  const m = LIGNE_A_LIBELLE.exec(ligne.trim());
  if (!m) return null;
  return { libelle: plat(m[1]).replace(/[^a-z0-9' -]+/g, " ").replace(/\s+/g, " ").trim(), valeur: m[2].trim() };
}

/**
 * Un code d'activité cité dans la ligne : « NAF 43.32A », « APE 2562B ».
 *
 * ── Pourquoi la forme, et pas seulement le libellé ─────────────────────────
 *
 * Relevé sur le vrai CRM le jour de la livraison (12/10/2026) : les 439 notes
 * de la liste importée disent le métier sur leur PREMIÈRE ligne, sans libellé —
 * « Menuiserie bois et PVC (NAF 43.32A) · 6 à 9 salariés (INSEE 2023) · RGE ».
 * Lue comme une phrase libre, cette ligne faisait bien trouver l'entreprise ;
 * mais les activités « déclarées » du fichier — ce qu'on rend au modèle quand
 * ses mots n'ont rien donné — ne comptaient que les lignes à libellé : seize
 * notes sur 455. Une ligne qui cite un code d'activité dit le métier.
 */
const CODE_D_ACTIVITE = /(?<![a-z])(?:naf|ape)\s*:?\s*\d{2}\.?\d{2}\s?[a-z](?![a-z])/;

/** La mention du code, parenthèses comprises, à retirer d'une activité rendue. */
const MENTION_DU_CODE = /\s*\(?\s*(?:NAF|APE)\s*:?\s*\d{2}\.?\d{2}\s?[A-Za-z]\s*\)?/i;

const VOIES = /(?<![a-z])(rue|avenue|av|bd|boulevard|chemin|route|rte|impasse|allee|place|quai|zi|za|zac|zae|lieu-dit|bp|cedex)(?![a-z])/;
const ROLES = /\((gerant|gerante|president|presidente|directeur|directrice|pdg|dg|associe|associee|cogerant|cogerante)/;

/**
 * De quoi parle cette ligne.
 *
 * Deux façons de le savoir : son libellé (nos imports écrivent « Adresse : … »,
 * « Secteur : … »), sinon sa forme — un code postal à côté d'un nom de voie, un
 * rôle entre parenthèses derrière un nom, une adresse web.
 */
export function poidsDeLigne(ligne: string): Poids {
  const a = libelleDe(ligne);
  if (a) {
    if (commencePar(a.libelle, LIBELLES_ACTIVITE)) return "activite";
    if (commencePar(a.libelle, LIBELLES_HORS)) return "hors";
  }
  const t = plat(ligne);
  if (CODE_D_ACTIVITE.test(t)) return "activite";
  if (/https?:\/\//.test(t)) return "hors";
  if (/(?<!\d)\d{5}(?!\d)/.test(t) && VOIES.test(t)) return "hors";
  if (ROLES.test(t)) return "hors";
  return "texte";
}

export interface Indice {
  poids: Poids;
  /** La phrase rendue au modèle : « note : Secteur : Usinage, mécanique ». */
  texte: string;
}

function court(texte: string, max: number): string {
  const t = texte.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

/**
 * Les lignes d'une note qui disent un des mots cherchés, chacune avec son poids.
 *
 * ⚠️  Le TITRE d'une note n'est pas lu. Celui d'une note d'import porte le nom
 *     du fichier (« Fiche importée — prospects-menuiserie.xlsx ») : chercher
 *     « menuiserie » ramènerait tout le fichier, plombiers compris.
 */
export function indicesDeNote(contenu: string, mots: readonly MotCherche[]): Indice[] {
  const indices: Indice[] = [];
  for (const brute of texteDeNote(contenu).split("\n")) {
    const ligne = brute.trim();
    if (!ligne || !mots.some((m) => ditLeMot(ligne, m))) continue;
    indices.push({ poids: poidsDeLigne(ligne), texte: `note : ${court(ligne, 160)}` });
  }
  return indices;
}

/**
 * Les activités qu'une note DÉCLARE — la valeur de ses lignes « Secteur : … »,
 * « Métier : … ». Sert à dire au modèle quels mots le fichier emploie, quand
 * ceux de la personne n'ont rien donné.
 *
 * « Métier : Usinage, mécanique — 6 à 9 salariés » → « Usinage, mécanique » :
 * la valeur s'arrête au premier séparateur de champ, pas à une virgule. Et
 * « Plomberie (NAF 43.22A) · 6 à 9 salariés » → « Plomberie » : le code n'est
 * pas le métier.
 */
export function activitesDeNote(contenu: string): string[] {
  const activites: string[] = [];
  for (const brute of texteDeNote(contenu).split("\n")) {
    const a = libelleDe(brute);
    // Sous un libellé de métier — ou, sans libellé, sur une ligne qui cite un code d'activité.
    const declaree =
      a && commencePar(a.libelle, LIBELLES_ACTIVITE) ? a.valeur : !a && CODE_D_ACTIVITE.test(plat(brute)) ? brute : null;
    if (declaree === null) continue;
    const valeur = declaree.replace(MENTION_DU_CODE, " ").split(/\s[—–|•·]\s|\s-\s|;/)[0].trim();
    // Un code seul (« 25.62B ») ne dit rien à personne.
    if ((valeur.match(/\p{L}/gu) ?? []).length < 3) continue;
    activites.push(court(valeur, 80));
  }
  return activites;
}

/** Les mots que le site doit chercher pour ramener les notes qui déclarent une activité. */
export const MOTS_DES_LIBELLES = ["secteur", "métier", "activité", "domaine", "spécialité", "naf"] as const;

/* ──────────────────────────── Les entreprises ──────────────────────────── */

/** Ce qui fait que deux fiches parlent de la même entreprise : son nom, à plat. */
export function cleDEntreprise(nom: string): string {
  return plat(nom).replace(/[^a-z0-9]+/g, " ").trim();
}

/** Les indices d'une entreprise, du plus sûr au moins sûr, sans redite. */
export function trierIndices(indices: readonly Indice[]): Indice[] {
  const rang: Record<Poids, number> = { activite: 0, texte: 1, hors: 2 };
  const vus = new Set<string>();
  return [...indices]
    .sort((a, b) => rang[a.poids] - rang[b.poids])
    .filter((i) => (vus.has(i.texte) ? false : (vus.add(i.texte), true)));
}
