/**
 * Le comparateur de la page des tarifs : ce que coûtent les outils dédiés
 * réunis, face au forfait NØDE OS qui couvre les mêmes besoins.
 *
 * Demandé le 20/10/2026 : « un comparateur simple de l'argent économisé si on
 * prend un outil dédié connu comme Pennylane ou autre ».
 *
 * ── Ce que ce module ne décide pas ──────────────────────────────────────────
 *
 *   • Les prix de NØDE OS : LUS dans `config/plans` (`prixMensuelCents`), les
 *     mêmes fonctions que la caisse. Aucun montant NØDE n'est écrit ici.
 *   • Les prix des autres : LUS dans `config/outils-dedies`, un seul fichier,
 *     daté, chaque prix avec l'adresse de la page où il a été relevé.
 *
 * ── Les trois choix qui empêchent de gonfler l'économie ─────────────────────
 *
 *   1. Le prix LE PLUS BAS de chaque outil (souvent : payé à l'année), face au
 *      prix MENSUEL sans engagement de NØDE OS ;
 *   2. les prix HORS TAXES des autres (un prix dont la page ne dit pas les
 *      taxes est compté TTC, puis ramené au hors-taxes), face au prix de NØDE OS, qui n'a pas de
 *      TVA (franchise en base). Une entreprise qui récupère la TVA paie
 *      réellement le hors-taxes : la comparaison est juste pour elle, et en
 *      défaveur de NØDE OS pour une entreprise qui ne la récupère pas ;
 *   3. le prix normal d'Essentiel, jamais celui du premier mois à 1 €.
 *
 * Une économie négative se DIT (« un outil dédié coûte moins cher ») : un
 * comparateur qui ne sait pas perdre n'est pas une comparaison objective
 * (art. L122-1 du code de la consommation).
 *
 * Module PUR (ni réseau ni base) : utilisable côté client, et testé.
 */
import { apps } from "@/config/apps.config";
import {
  FEATURE_BY_APP_ID,
  ORDRE_FORFAITS,
  PLANS,
  planAllows,
  prixMensuelCents,
  type FeatureId,
  type PlanId,
} from "@/config/plans";
import {
  BESOINS_COMPARES,
  OUTILS_DEDIES,
  type BesoinId,
  type Offre,
  type OutilDedie,
} from "@/config/outils-dedies";

/** L'offre retenue pour une équipe de `n` personnes. */
export function offrePour(outil: OutilDedie, n: number): Offre {
  return outil.offres.find((o) => o.jusqua === null || n <= o.jusqua) ?? outil.offres[outil.offres.length - 1];
}

/**
 * Un prix affiché, ramené au hors-taxes. Sans mention sur la page, il est
 * compté comme TTC : c'est l'hypothèse qui rend l'outil le moins cher.
 */
export function horsTaxesCents(cents: number, taxes: Offre["taxes"]): number {
  return taxes === "HT" ? cents : Math.round(cents / 1.2);
}

/** Le nombre de places que l'offre fait payer (minimum compris) ; `null` pour un prix d'entreprise. */
export function placesPayees(offre: Offre, n: number): number | null {
  return offre.unite === "personne" ? Math.max(n, offre.minimum ?? 1) : null;
}

/** Ce que coûte un outil, par mois, pour `n` personnes, en centimes hors taxes. */
export function coutOutilCents(outil: OutilDedie, n: number): number {
  const o = offrePour(outil, n);
  const base = o.cents * (placesPayees(o, n) ?? 1);
  return horsTaxesCents(base + (o.plusParPersonneCents ?? 0) * n, o.taxes);
}

/** L'outil retenu pour un besoin. */
export function outilDe(besoin: BesoinId): OutilDedie {
  const o = OUTILS_DEDIES.find((x) => x.besoin === besoin);
  if (!o) throw new Error(`aucun outil dédié pour ${besoin}`);
  return o;
}

/**
 * Le plus petit forfait qui couvre tous les besoins ET l'équipe entière.
 * `null` au-delà du plus grand forfait vendu en ligne (Enterprise, sur devis).
 */
export function forfaitPour(besoins: readonly BesoinId[], n: number): PlanId | null {
  const features: FeatureId[] = besoins.map((b) => BESOINS_COMPARES.find((x) => x.id === b)!.feature);
  for (const id of ORDRE_FORFAITS) {
    const plan = PLANS[id];
    if (plan.tranches === null) return null;
    if (n <= plan.maxSeats && features.every((f) => planAllows(id, f))) return id;
  }
  return null;
}

export interface LigneComparee {
  besoin: BesoinId;
  outil: OutilDedie;
  cents: number;
}

export interface Comparaison {
  lignes: LigneComparee[];
  /** Total mensuel des outils dédiés, hors taxes. */
  autresCents: number;
  /** `null` : sur devis (Enterprise), rien à comparer. */
  forfait: PlanId | null;
  nodeCents: number | null;
  /** Positive : NØDE OS coûte moins. Négative : un outil dédié coûte moins. */
  economieMoisCents: number | null;
  economieAnCents: number | null;
}

export function comparer(besoins: readonly BesoinId[], n: number): Comparaison {
  // L'ordre de la liste des besoins, quel que soit l'ordre des clics.
  const choisis = BESOINS_COMPARES.filter((b) => besoins.includes(b.id)).map((b) => b.id);
  const lignes = choisis.map((b) => {
    const outil = outilDe(b);
    return { besoin: b, outil, cents: coutOutilCents(outil, n) };
  });
  const autresCents = lignes.reduce((s, l) => s + l.cents, 0);
  const forfait = choisis.length > 0 ? forfaitPour(choisis, n) : null;
  const nodeCents = forfait ? prixMensuelCents(forfait, n) : null;
  const economieMoisCents = nodeCents === null ? null : autresCents - nodeCents;
  return {
    lignes,
    autresCents,
    forfait,
    nodeCents,
    economieMoisCents,
    economieAnCents: economieMoisCents === null ? null : economieMoisCents * 12,
  };
}

/**
 * Les logiciels que le forfait retenu contient EN PLUS des besoins cochés, et
 * que le calcul ne compte pas : « compris aussi » sous le résultat. Lus dans
 * le catalogue (ouverts seulement) et dans les droits du forfait.
 */
export function comprisEnPlus(forfait: PlanId, besoins: readonly BesoinId[]): string[] {
  const coches = new Set(besoins.map((b) => BESOINS_COMPARES.find((x) => x.id === b)!.feature));
  return apps
    .filter((a) => a.status === "active")
    .filter((a) => {
      const f = FEATURE_BY_APP_ID[a.id];
      return f !== undefined && !coches.has(f) && planAllows(forfait, f);
    })
    .map((a) => a.name.replace(/\s*\(.*\)$/, ""));
}
