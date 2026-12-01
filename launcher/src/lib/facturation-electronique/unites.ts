/**
 * Unités de mesure : du nom d'ERPNext au code de la norme.
 *
 * ── Pourquoi cette table existe ─────────────────────────────────────────────
 *
 * Le profil EN 16931, le seul que la réforme accepte, exige sur CHAQUE ligne un
 * code d'unité pris dans la recommandation n° 20 de l'UN/ECE (BT-130). ERPNext,
 * lui, nomme ses unités en anglais courant — « Unit », « Nos », « Hour »,
 * « Square Meter » — et livre plus de deux cents entrées dont l'archine et la
 * vara. C'est exactement ce qui nous avait fait rester au profil BASIC WL, sans
 * lignes, que la réforme refuse (cf. `lib/erp/facturx.ts`).
 *
 * On ne traduit que ce qu'une TPE française facture réellement. Tout le reste
 * retombe sur `C62` (« unité »), qui est TOUJOURS valide : la quantité et le
 * prix restent exacts, seule la nature de l'unité devient générique — et le
 * contrôle avant envoi le signale pour qu'on complète la table plutôt que de
 * laisser un « 3 C62 de gravier » partir en silence.
 */

/** Code retenu quand l'unité est inconnue : « one », une unité indivise. */
export const UNITE_PAR_DEFAUT = "C62";

const TABLE: Record<string, string> = {
  // Pièces
  unit: "C62",
  unite: "C62",
  nos: "C62",
  piece: "C62",
  each: "C62",
  pair: "PR",
  paire: "PR",
  set: "SET",
  lot: "SET",
  box: "BX",
  boite: "BX",
  carton: "CT",
  pack: "PK",
  palette: "PF",
  pallet: "PF",
  // Temps — le quotidien d'un prestataire de services
  minute: "MIN",
  hour: "HUR",
  heure: "HUR",
  hours: "HUR",
  day: "DAY",
  jour: "DAY",
  days: "DAY",
  week: "WEE",
  semaine: "WEE",
  month: "MON",
  mois: "MON",
  year: "ANN",
  an: "ANN",
  annee: "ANN",
  // Masse
  gram: "GRM",
  gramme: "GRM",
  kg: "KGM",
  kilogram: "KGM",
  kilogramme: "KGM",
  tonne: "TNE",
  ton: "TNE",
  // Longueur
  millimeter: "MMT",
  millimetre: "MMT",
  centimeter: "CMT",
  centimetre: "CMT",
  meter: "MTR",
  metre: "MTR",
  kilometer: "KMT",
  kilometre: "KMT",
  // Surface et volume — le bâtiment
  "square meter": "MTK",
  "metre carre": "MTK",
  m2: "MTK",
  "cubic meter": "MTQ",
  "metre cube": "MTQ",
  m3: "MTQ",
  litre: "LTR",
  liter: "LTR",
  millilitre: "MLT",
  milliliter: "MLT",
  // Énergie
  kwh: "KWH",
  "kilowatt hour": "KWH",
  // Forfait
  forfait: "LS",
  "lump sum": "LS",
  percent: "P1",
};

function cle(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface UniteNormee {
  code: string;
  /** Faux quand on est retombé sur l'unité par défaut faute de traduction. */
  connue: boolean;
}

/** Le code UN/ECE d'une unité d'ERPNext. Une unité absente vaut « unité ». */
export function codeUnite(nom: string | null | undefined): UniteNormee {
  if (!nom || !nom.trim()) return { code: UNITE_PAR_DEFAUT, connue: true };
  // Un code déjà normé (saisi tel quel dans ERPNext) est respecté.
  if (/^[A-Z0-9]{2,3}$/.test(nom.trim()) && Object.values(TABLE).includes(nom.trim())) {
    return { code: nom.trim(), connue: true };
  }
  const code = TABLE[cle(nom)];
  return code ? { code, connue: true } : { code: UNITE_PAR_DEFAUT, connue: false };
}
