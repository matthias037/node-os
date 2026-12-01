import { ACTIVITES, TRANCHES_D_EFFECTIF } from "@/lib/registre/nomenclatures";
import { nomDiffusible } from "@/lib/registre/siren";

/**
 * Les entreprises du registre autour d'un point — lues, triées, et reconnues
 * quand le CRM les a déjà. PUR, sans réseau : `registre.ts` interroge, l'outil
 * de l'assistant (`outils/registre-autour.ts`) assemble.
 *
 * ── Pourquoi ───────────────────────────────────────────────────────────────
 *
 * Sa demande du 14/10/2026 : « cherche les mails de toutes les entreprises
 * autour de Bayeux qui ne sont pas encore rentrées dans le CRM ». L'assistant ne
 * savait lire que les pistes DÉJÀ là ; le web, lui, se fermait. Le registre de
 * l'État (`recherche-entreprises.api.gouv.fr/near_point`) rend, par position,
 * toutes les entreprises d'un rayon — 8 864 à moins de 5 km de Bayeux, 412 du
 * bâtiment — sans moteur de recherche, sans clé, sans blocage.
 *
 * ⚠️  Ni e-mail ni téléphone : le registre n'en a pas. Ni dirigeants : on ne
 *     les demande pas (`minimal=true`), ce qu'on n'a pas reçu ne peut pas fuir.
 */

/** Les bornes, en salariés, de chaque tranche d'effectif de l'Insee. */
const BORNES: Readonly<Record<string, readonly [number, number]>> = {
  "00": [0, 0],
  "01": [1, 2],
  "02": [3, 5],
  "03": [6, 9],
  "11": [10, 19],
  "12": [20, 49],
  "21": [50, 99],
  "22": [100, 199],
  "31": [200, 249],
  "32": [250, 499],
  "41": [500, 999],
  "42": [1000, 1999],
  "51": [2000, 4999],
  "52": [5000, 9999],
  "53": [10000, Number.POSITIVE_INFINITY],
};

/**
 * La tranche d'effectif croise-t-elle [min, max] salariés ? PUR.
 *
 * ⚠️  Le registre IGNORE ce filtre quand on cherche par position (essayé le
 *     14/10/2026 : 412 entreprises avec ou sans lui) : il se fait ici. « NN »
 *     (non employeuse) et une tranche inconnue ne comptent que sans minimum.
 */
export function dansLEffectif(tranche: string, min = 0, max = Number.POSITIVE_INFINITY): boolean {
  const bornes = BORNES[tranche];
  if (!bornes) return min <= 0;
  return bornes[1] >= min && bornes[0] <= max;
}

/** Les sections de la nomenclature d'activités (NAF), dites comme la personne les dit. */
export const SECTIONS_NAF: Readonly<Record<string, string>> = {
  A: "agriculture, sylviculture, pêche",
  B: "industries extractives",
  C: "industrie manufacturière (ateliers, usinage, fabrication, menuiserie industrielle, agroalimentaire)",
  D: "énergie",
  E: "eau, assainissement, déchets",
  F: "construction (bâtiment, travaux publics, artisans du bâtiment)",
  G: "commerce, réparation automobile",
  H: "transports, entreposage",
  I: "hébergement, restauration",
  J: "information, communication",
  K: "finance, assurance",
  L: "immobilier",
  M: "activités spécialisées, scientifiques et techniques (conseil, architecture, ingénierie, comptabilité)",
  N: "services administratifs et de soutien (nettoyage, location, intérim)",
  O: "administration publique",
  P: "enseignement",
  Q: "santé, action sociale",
  R: "arts, spectacles, loisirs",
  S: "autres services (réparation, coiffure, associations)",
};

export interface EntrepriseDuRegistre {
  nom: string;
  siren: string;
  sigle: string;
  /** Les noms sous lesquels son établissement est connu (enseigne, nom commercial). */
  enseignes: string[];
  code_activite: string;
  activite: string;
  effectif: string;
  tranche: string;
  /** La rue de l'établissement trouvé dans le rayon — sans le code postal ni la commune. */
  adresse: string;
  code_postal: string;
  ville: string;
  latitude: number | null;
  longitude: number | null;
}

function texte(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

function nombre(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

/** Une réponse du registre « près d'un point », lue. Les noms non diffusibles sont écartés. PUR. */
export function entreprisesDeLaReponse(resultats: unknown): EntrepriseDuRegistre[] {
  if (!Array.isArray(resultats)) return [];
  const sortie: EntrepriseDuRegistre[] = [];
  for (const brut of resultats) {
    if (!brut || typeof brut !== "object") continue;
    const r = brut as Record<string, unknown>;
    // Le nom sans le sigle entre parenthèses que le registre y colle.
    const nom = nomDiffusible(texte(r.nom_complet).replace(/\s*\([^)]*\)\s*$/, "") || texte(r.nom_raison_sociale));
    const siren = /^\d{9}$/.test(texte(r.siren)) ? texte(r.siren) : "";
    if (!nom || !siren) continue;
    // L'établissement trouvé DANS le rayon, sinon le siège.
    const etablissements = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
    const e = ((etablissements[0] ?? r.siege ?? {}) as Record<string, unknown>) || {};
    const codePostal = texte(e.code_postal);
    const complete = texte(e.adresse);
    const rue = complete.replace(/\s*\b\d{5}\b.*$/, "").trim();
    const code = texte(r.activite_principale);
    const tranche = texte(r.tranche_effectif_salarie);
    const enseignes = [
      ...(Array.isArray(e.liste_enseignes) ? e.liste_enseignes.map(texte) : []),
      texte(e.nom_commercial),
    ].filter((n, i, tous) => n && tous.indexOf(n) === i && n !== nom);
    sortie.push({
      nom,
      siren,
      sigle: texte(r.sigle),
      enseignes,
      code_activite: code,
      activite: ACTIVITES[code] ?? code,
      effectif: BORNES[tranche] ? (TRANCHES_D_EFFECTIF[tranche] ?? "") : "",
      tranche,
      adresse: rue,
      code_postal: codePostal,
      ville: texte(e.libelle_commune),
      latitude: nombre(e.latitude),
      longitude: nombre(e.longitude),
    });
  }
  return sortie;
}

/** Les formes juridiques et les mots de politesse qui ne distinguent pas une entreprise d'une autre. */
const MOTS_SANS_NOM = /\b(?:sarl|sas|sasu|eurl|sa|sci|snc|selarl|scop|scea|ets|etablissements|societe|ste|monsieur|madame|mme)\b/g;

/** La clé d'un nom d'entreprise : sans casse, accents, ponctuation, sigle entre parenthèses, forme juridique. PUR. */
export function cleDEntreprise(nom: string): string {
  return nom
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(MOTS_SANS_NOM, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Le CRM connaît-il déjà cette entreprise ? Par son SIREN (relevé dans les
 * notes des pistes), ou par l'un de ses noms. PUR.
 */
export function dejaDansLeCrm(e: EntrepriseDuRegistre, cles: ReadonlySet<string>, sirens: ReadonlySet<string>): boolean {
  if (sirens.has(e.siren)) return true;
  return [e.nom, e.sigle, ...e.enseignes].map(cleDEntreprise).some((k) => k.length >= 3 && cles.has(k));
}

/**
 * Les SIREN cités dans des notes : « SIREN : 301 234 567 », ou le lien de la
 * fiche officielle (annuaire-entreprises.data.gouv.fr/entreprise/301234567) —
 * la forme des notes de ses pistes importées. PUR.
 */
export function sirensDesNotes(contenus: readonly string[]): Set<string> {
  const sirens = new Set<string>();
  for (const contenu of contenus) {
    for (const m of contenu.matchAll(/siren\s*:?\s*(\d{3})\s?(\d{3})\s?(\d{3})(?!\d)/gi)) sirens.add(`${m[1]}${m[2]}${m[3]}`);
    for (const m of contenu.matchAll(/annuaire-entreprises\.data\.gouv\.fr\/entreprise\/(\d{9})(?!\d)/gi)) sirens.add(m[1]);
  }
  return sirens;
}
