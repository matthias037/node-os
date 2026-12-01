import type { DocumentFrappe } from "@/lib/erp/api";
import { joursEntre, minutesDeLaNomenclature, type NomenclatureCbn, type PropositionDeFabrication } from "@/lib/erp/gpao";

/**
 * Les trois leviers d'un atelier d'usinage (17/10/2026) — ce qui fait gagner
 * de l'argent sans acheter de machine :
 *
 *   1. REGROUPER les séries : une même pièce demandée trois fois en huit jours,
 *      c'est trois réglages ; une seule série, c'est un seul ;
 *   2. CHIFFRER par quantité : le réglage s'amortit, le prix d'une pièce n'est
 *      pas le même à 10 et à 200 ;
 *   3. CONSTATER le temps réel : une gamme jamais confrontée au pointage
 *      chiffre faux pour toujours, sans que personne ne le voie.
 *
 * Tout est calculé ici, sans réseau ni modèle de langage : un écart d'heures
 * ou d'euros se COMPTE, il ne se devine pas.
 */

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim();
}

function nombre(v: unknown): number {
  const n = typeof v === "number" ? v : Number(texte(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function lignes(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((l) => l && typeof l === "object") as Record<string, unknown>[]) : [];
}

// ════════════════════════════════════════════════════════════════════════════
// 1. REGROUPER LES SÉRIES
// ════════════════════════════════════════════════════════════════════════════

/** Deux lancements de la même pièce à moins de 10 jours d'écart : un seul réglage suffit. */
export const FENETRE_DE_REGROUPEMENT_JOURS = 10;

export interface Regroupement {
  article: string;
  designation: string;
  /** Les clés des propositions regroupées (`cleDeProposition`). */
  cles: string[];
  quantite: number;
  /** La première date de lancement : la série doit servir la commande la plus pressée. */
  lancerLe: string;
  pour: string | null;
  reglagesEconomises: number;
  minutesEconomisees: number;
  proposition: PropositionDeFabrication;
}

export function cleDeProposition(p: PropositionDeFabrication): string {
  return `f:${p.article}:${p.pour ?? ""}`;
}

/**
 * Les propositions de la même pièce qui gagneraient à n'être qu'une série.
 *
 * ⚠️  Seulement quand la gamme a un RÉGLAGE : sans temps fixe, regrouper ne
 *     fait rien gagner et immobilise des pièces plus tôt — on ne le propose pas.
 * ⚠️  La série regroupée part à la date la plus PRESSÉE et sert les commandes
 *     de toutes : elle ne se rattache plus à une seule commande (comme dans
 *     `saisieDeLancement`, qui ne relie que les lancements à une ligne).
 */
export function regroupements(
  propositions: readonly PropositionDeFabrication[],
  nomenclatures: ReadonlyMap<string, NomenclatureCbn>,
  fenetre = FENETRE_DE_REGROUPEMENT_JOURS,
): Regroupement[] {
  const parArticle = new Map<string, PropositionDeFabrication[]>();
  for (const p of propositions) parArticle.set(p.article, [...(parArticle.get(p.article) ?? []), p]);
  const resultat: Regroupement[] = [];
  for (const liste of parArticle.values()) {
    if (liste.length < 2) continue;
    const triees = [...liste].sort((a, b) => a.lancerLe.localeCompare(b.lancerLe));
    const n = nomenclatures.get(triees[0].nomenclature);
    const reglage = n?.minutesReglage ?? 0;
    if (!(reglage > 0)) continue;
    // Des paquets : chaque lancement rejoint le paquet si son lancement tombe
    // dans la fenêtre du PREMIER du paquet.
    let paquet: PropositionDeFabrication[] = [];
    const fermer = () => {
      if (paquet.length >= 2) {
        const premiere = paquet[0];
        const pour = paquet.map((p) => p.pour).filter((x): x is string => Boolean(x)).sort()[0] ?? null;
        const quantite = paquet.reduce((s, p) => s + p.quantite, 0);
        resultat.push({
          article: premiere.article,
          designation: premiere.designation,
          cles: paquet.map(cleDeProposition),
          quantite,
          lancerLe: premiere.lancerLe,
          pour,
          reglagesEconomises: paquet.length - 1,
          minutesEconomisees: reglage * (paquet.length - 1),
          proposition: {
            ...premiere,
            quantite,
            pour,
            enRetard: paquet.some((p) => p.enRetard),
            niveau: Math.max(...paquet.map((p) => p.niveau)),
            pourLesCommandes: paquet.flatMap((p) => p.pourLesCommandes),
          },
        });
      }
    };
    for (const p of triees) {
      if (paquet.length > 0 && joursEntre(paquet[0].lancerLe, p.lancerLe) > fenetre) {
        fermer();
        paquet = [];
      }
      paquet.push(p);
    }
    fermer();
  }
  return resultat.sort((a, b) => b.minutesEconomisees - a.minutesEconomisees);
}

// ════════════════════════════════════════════════════════════════════════════
// 2. LE PRIX PAR QUANTITÉ
// ════════════════════════════════════════════════════════════════════════════

export const QUANTITES_DE_DEVIS = [1, 10, 25, 50, 100, 250] as const;

export interface LigneDePrix {
  quantite: number;
  matiere: number;
  /** Le réglage, réparti sur les pièces. */
  reglage: number;
  usinage: number;
  /** Coût de revient d'une pièce. */
  revient: number;
  /** Prix de vente conseillé d'une pièce, marge comprise. */
  prix: number;
  /** Prix de la quantité entière. */
  total: number;
}

export interface Chiffrage {
  /** Ce que coûte UNE fois le réglage, quelle que soit la quantité. */
  coutReglage: number;
  /** Matière et usinage d'une pièce, hors réglage. */
  matiereParPiece: number;
  usinageParPiece: number;
  lignes: LigneDePrix[];
  /** Vrai si une opération n'a pas de coût (poste sans coût horaire) : le prix serait trop bas. */
  incomplet: boolean;
}

/**
 * Le coût d'une pièce selon la quantité, depuis une nomenclature d'ERPNext.
 *
 * Mesuré sur ERPNext 15 : `operating_cost` d'une opération vaut le coût
 * horaire du poste × son temps pour la quantité de la nomenclature ; une
 * opération « réglage » (`fixed_time`) ne dépend pas de la quantité.
 *
 * `marge` est la part du PRIX (0,30 = 30 % du prix de vente), comme la
 * comptent les ateliers — pas un coefficient sur le coût.
 */
export function chiffrage(bom: DocumentFrappe, marge: number, quantites: readonly number[] = QUANTITES_DE_DEVIS): Chiffrage {
  const qBom = nombre(bom.quantity) || 1;
  const ops = lignes(bom.operations);
  const coutReglage = ops.filter((o) => nombre(o.fixed_time) === 1).reduce((s, o) => s + nombre(o.operating_cost), 0);
  // ÷ le lot : `operating_cost` est le coût des minutes de la ligne, qui sont
  // celles d'un LOT entier (voir `minutesDeLaNomenclature`).
  const usinageParPiece =
    ops.filter((o) => nombre(o.fixed_time) !== 1).reduce((s, o) => s + nombre(o.operating_cost) / Math.max(1, nombre(o.batch_size) || 1), 0) / qBom;
  const matiereParPiece = nombre(bom.raw_material_cost) / qBom;
  const m = Math.min(0.95, Math.max(0, marge));
  return {
    coutReglage,
    matiereParPiece,
    usinageParPiece,
    incomplet: ops.some((o) => nombre(o.time_in_mins) > 0 && !(nombre(o.operating_cost) > 0)),
    lignes: quantites.map((q) => {
      const reglage = coutReglage / q;
      const revient = matiereParPiece + usinageParPiece + reglage;
      const prix = revient / (1 - m);
      return { quantite: q, matiere: matiereParPiece, reglage, usinage: usinageParPiece, revient, prix, total: prix * q };
    }),
  };
}

// ════════════════════════════════════════════════════════════════════════════
// 3. LE TEMPS CONSTATÉ
// ════════════════════════════════════════════════════════════════════════════

export interface TempsConstate {
  operation: string;
  /** Minutes par pièce selon la gamme (le réglage : minutes par ordre). */
  prevu: number;
  /** Moyenne constatée, pondérée par les pièces ; `null` sans fiche terminée. */
  constate: number | null;
  fixe: boolean;
  /** Combien de fiches terminées ont servi. */
  fiches: number;
  derive: number | null;
}

/**
 * Le temps réellement passé sur chaque opération d'une gamme, d'après les
 * fiches de travail TERMINÉES (validées) de ses ordres.
 *
 * ⚠️  Pondéré par les pièces : une fiche de 2 pièces ne pèse pas autant
 *     qu'une de 200. Un réglage, lui, se compare par fiche (une fois par
 *     ordre).
 */
export function tempsConstates(bom: DocumentFrappe, fiches: readonly DocumentFrappe[]): TempsConstate[] {
  const qBom = nombre(bom.quantity) || 1;
  return lignes(bom.operations).map((o) => {
    const operation = texte(o.operation);
    const fixe = nombre(o.fixed_time) === 1;
    const prevu = fixe ? nombre(o.time_in_mins) : minutesDeLaNomenclature(o) / qBom;
    const siennes = fiches.filter((f) => texte(f.operation) === operation && f.docstatus === 1 && nombre(f.total_time_in_mins) > 0);
    let constate: number | null = null;
    if (fixe && siennes.length > 0) {
      constate = siennes.reduce((s, f) => s + nombre(f.total_time_in_mins), 0) / siennes.length;
    } else if (!fixe) {
      const pieces = siennes.reduce((s, f) => s + nombre(f.total_completed_qty), 0);
      if (pieces > 0) constate = siennes.reduce((s, f) => s + nombre(f.total_time_in_mins), 0) / pieces;
    }
    return {
      operation,
      prevu,
      constate,
      fixe,
      fiches: siennes.length,
      derive: constate !== null && prevu > 0 ? constate / prevu - 1 : null,
    };
  });
}
