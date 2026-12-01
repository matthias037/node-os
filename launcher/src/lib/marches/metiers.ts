import { DESCRIPTEURS } from "@/lib/marches/referentiel";

/**
 * Du métier d'une entreprise aux descripteurs du BOAMP.
 *
 * ── Ce que ce fichier décide ────────────────────────────────────────────────
 *
 * Une annonce porte des descripteurs (« Menuiserie », « Charpente »…). Pour
 * trier les annonces « en fonction de ce que fait l'entreprise », il faut dire
 * lesquels sont les siens. Deux indices, du plus sûr au moins sûr :
 *
 *   • son code d'activité (NAF), lu au registre des entreprises d'après son
 *     SIREN : `descripteursDuNaf` ;
 *   • les mots de son nom ou du secteur donné à l'inscription :
 *     `descripteursDuTexte` — « Menuiserie des Deux Marées » dit son métier.
 *
 * ── Ce qu'il ne prétend pas ─────────────────────────────────────────────────
 *
 * ⚠️  C'est une PROPOSITION. Le code NAF dit l'activité principale déclarée à
 *     l'INSEE, pas ce que l'entreprise sait faire : un menuisier qui pose aussi
 *     des cuisines et des parquets a le code du menuisier. D'où la règle de
 *     l'écran : déduit, PUIS réglable. Le Dirigeant corrige en deux clics, et
 *     c'est sa liste qui trie — jamais celle-ci une fois qu'il a enregistré.
 *
 * ⚠️  La table ne couvre pas toute la nomenclature (732 codes) : elle couvre
 *     les métiers qui répondent à des marchés publics — le bâtiment d'abord,
 *     puis les services et les fournitures courants. Un code absent ne donne
 *     RIEN, et l'écran demande alors le métier au lieu d'en inventer un.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

/**
 * Préfixe de code NAF → codes de descripteurs. Le préfixe le plus LONG qui
 * correspond l'emporte (« 43.32A » avant « 43.3 » avant « 43 ») : une ligne
 * générale ne noie jamais une ligne précise.
 */
const NAF_VERS_DESCRIPTEURS: ReadonlyArray<readonly [string, readonly number[]]> = [
  // ── Agriculture, forêt ────────────────────────────────────────────────────
  ["01.3", [358]],
  ["01", [276]],
  ["02", [350]],
  // ── Industrie, ateliers ───────────────────────────────────────────────────
  ["10", [88]],
  ["13", [343]],
  ["14", [150]],
  ["16.1", [38]],
  ["16.23", [222, 57, 38]],
  ["16", [38, 222]],
  ["18.1", [160, 161, 305]],
  ["23", [198]],
  ["25.11", [254, 223]],
  ["25.12", [223, 222, 321]],
  ["25.2", [58, 307]],
  ["25.3", [58]],
  ["25.6", [221, 266]],
  ["25.7", [251, 291]],
  ["25", [223, 221]],
  ["26", [204]],
  ["27", [203]],
  ["28", [112, 194]],
  ["31", [230]],
  ["32.5", [212]],
  ["33.1", [196, 112]],
  ["33.2", [112, 196]],
  // ── Énergie, eau, déchets ─────────────────────────────────────────────────
  ["35", [443, 476]],
  ["36", [6]],
  ["37", [18, 78]],
  ["38", [249, 404, 82, 405]],
  ["39", [442]],
  // ── Bâtiment et travaux publics ───────────────────────────────────────────
  ["41.1", [33, 345, 433]],
  ["41.2", [33, 144, 345, 195]],
  ["42.11", [365, 366, 199, 253, 322]],
  ["42.12", [364, 253]],
  ["42.13", [252, 141]],
  ["42.21", [48, 18, 6, 306, 366]],
  ["42.22", [102, 306, 133, 106]],
  ["42.91", [349, 91, 165, 93]],
  ["42.99", [141, 253, 342]],
  ["42", [141, 253]],
  ["43.11", [87, 479]],
  ["43.12", [341, 366, 353]],
  ["43.13", [132, 478]],
  ["43.21", [105, 102, 5, 90, 415, 81, 47, 476]],
  ["43.22A", [270, 319]],
  ["43.22B", [61, 62, 360, 59]],
  ["43.22", [270, 61]],
  ["43.29A", [169, 63]],
  ["43.29B", [17, 412, 11]],
  ["43.31", [269, 63, 169]],
  ["43.32A", [222, 414, 363]],
  ["43.32B", [222, 223, 321, 126, 412]],
  ["43.32C", [222, 230, 63]],
  ["43.32", [222]],
  ["43.33", [308, 53, 309]],
  ["43.34", [264, 363, 309, 299]],
  ["43.39", [85, 299]],
  ["43.91A", [57, 30]],
  ["43.91B", [74, 372, 117]],
  ["43.91", [57, 74]],
  ["43.99A", [117]],
  ["43.99B", [254, 223]],
  ["43.99C", [195, 144, 299]],
  ["43.99D", [101, 129]],
  ["43.99E", [185, 220]],
  ["43", [33, 345]],
  // ── Commerce ──────────────────────────────────────────────────────────────
  ["45", [475, 359, 266, 271]],
  ["46.3", [88]],
  ["46.49", [16, 262]],
  ["46.51", [162]],
  ["46.73", [198]],
  ["46.74", [291]],
  // ── Transport ─────────────────────────────────────────────────────────────
  ["49.42", [86, 347]],
  ["49", [347]],
  ["52", [347]],
  ["53", [65, 312]],
  // ── Hébergement, restauration ─────────────────────────────────────────────
  ["55", [466]],
  ["56.2", [66, 304]],
  ["56", [304]],
  // ── Information, communication ────────────────────────────────────────────
  ["58.2", [186, 283]],
  ["58", [104, 184]],
  ["59", [362]],
  ["61", [338, 133]],
  ["62", [163, 186, 171, 453, 454]],
  ["63", [163, 171, 97]],
  // ── Assurance ─────────────────────────────────────────────────────────────
  ["65", [20]],
  ["66.2", [20]],
  // ── Conseil, études, ingénierie ───────────────────────────────────────────
  ["69.1", [434]],
  ["69.2", [446, 21]],
  ["70.2", [118, 433, 21, 19]],
  ["71.11", [197, 118, 234]],
  ["71.12", [455, 197, 118, 344, 433]],
  ["71.2", [72, 431]],
  ["72", [118]],
  ["73.1", [285, 464, 333]],
  ["73.2", [471, 118]],
  ["74.1", [285, 171]],
  ["74.2", [362]],
  // ── Services aux entreprises ──────────────────────────────────────────────
  ["77.1", [474]],
  ["77.3", [185]],
  ["78", [461]],
  ["79", [367]],
  ["80", [138, 331, 415, 5]],
  ["81.1", [196, 239]],
  ["81.21", [239]],
  ["81.22", [239]],
  ["81.29", [89, 240, 413]],
  ["81.3", [116, 358, 13, 64, 400]],
  ["82.3", [445, 325]],
  // ── Enseignement, culture, autres services ────────────────────────────────
  ["85", [410]],
  ["90", [472, 445]],
  ["95.1", [453, 454, 162]],
  ["96.01", [36]],
  ["96.03", [401]],
];

/** « 4332a », « 43.32 A », « 43.32A » → « 43.32A ». Vide si ce n'est pas un code NAF. */
export function nafPropre(code: string): string {
  const c = code.replace(/[\s.]/g, "").toUpperCase();
  return /^\d{4}[A-Z]$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2)}` : "";
}

/** Les descripteurs que propose un code d'activité. Vide si la table ne le couvre pas. */
export function descripteursDuNaf(code: string): number[] {
  const naf = nafPropre(code);
  if (!naf) return [];
  let meilleur: readonly number[] = [];
  let longueur = 0;
  for (const [prefixe, codes] of NAF_VERS_DESCRIPTEURS) {
    if (naf.startsWith(prefixe) && prefixe.length > longueur) {
      meilleur = codes;
      longueur = prefixe.length;
    }
  }
  return [...meilleur];
}

// Les signes d'accent, une fois la lettre décomposée. Écrits par leurs codes :
// collés tels quels dans une classe de caractères, ils sont invisibles.
const ACCENTS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");

/** Sans accents ni casse, les ligatures défaites : « Gros œuvre » et « GROS OEUVRE » sont les mêmes mots. */
export function plat(texte: string): string {
  return texte.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(ACCENTS, "");
}

/** Les mots d'un texte, au singulier approché (« services » → « service », « travaux » → « travau »). */
function mots(texte: string): string[] {
  return plat(texte)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m));
}

// Les mots qui ne disent aucun métier : un libellé qui n'aurait qu'eux ne se reconnaît pas.
const MOTS_CREUX = new Set(["de", "du", "des", "la", "le", "les", "et", "ou", "en", "a", "au", "aux", "d", "l", "pour", "divers", "diverse", "article", "materiel", "produit", "travau", "prestation", "service", "equipement", "fourniture", "exploitation", "entretien"]);

/**
 * Ce qu'il faut lire dans un texte pour y reconnaître chaque descripteur : les
 * mots PORTEURS de son libellé, parenthèse comprise quand elle précise le
 * métier (« Peinture (travaux) » → « peinture »).
 */
const SIGNATURES: ReadonlyArray<readonly [number, readonly string[]]> = DESCRIPTEURS.map(([code, libelle]) => {
  const porteurs = mots(libelle).filter((m) => m.length >= 4 && !MOTS_CREUX.has(m));
  return [code, [...new Set(porteurs)]] as const;
}).filter(([, porteurs]) => porteurs.length > 0);

/**
 * Les descripteurs dont TOUS les mots porteurs figurent dans le texte.
 *
 * « Menuiserie des Deux Marées » → Menuiserie. « Électricité générale » →
 * Electricité (travaux). Tous les mots, et non un seul : « Alimentation en eau
 * potable » ne doit pas sortir d'un commerce d'alimentation.
 */
export function descripteursDuTexte(texte: string): number[] {
  const presents = new Set(mots(texte));
  if (presents.size === 0) return [];
  const reconnus = SIGNATURES.filter(([, porteurs]) => porteurs.every((m) => presents.has(m)));

  // Plusieurs descripteurs se lisent du même mot — « Peinture (travaux) » et
  // « Peinture (fourniture) ». Le nom d'une entreprise ne dit pas lequel ; une
  // entreprise qui s'appelle « Peinture Dupont » peint, elle ne vend pas de la
  // peinture. On garde donc celui des travaux, à défaut celui des prestations,
  // et tous quand rien ne les départage.
  const parMots = new Map<string, number[]>();
  for (const [code, porteurs] of reconnus) {
    const cle = [...porteurs].sort().join(" ");
    parMots.set(cle, [...(parMots.get(cle) ?? []), code]);
  }
  const LIBELLES = new Map(DESCRIPTEURS);
  const preferer = (codes: number[], marque: string) => codes.filter((c) => plat(LIBELLES.get(c) ?? "").includes(marque));
  return [...parMots.values()]
    .flatMap((codes) => {
      if (codes.length === 1) return codes;
      const travaux = preferer(codes, "(travaux)");
      if (travaux.length > 0) return travaux;
      const prestations = preferer(codes, "(prestations de services)");
      return prestations.length > 0 ? prestations : codes;
    })
    .sort((x, y) => x - y);
}

/** Tous les codes que la table du NAF peut proposer — pour l'essai qui vérifie qu'ils existent. */
export const CODES_DE_LA_TABLE: readonly number[] = [...new Set(NAF_VERS_DESCRIPTEURS.flatMap(([, codes]) => codes))];
