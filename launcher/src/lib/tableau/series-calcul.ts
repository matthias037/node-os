import type { CleSerie } from "@/lib/tableau/disposition";

/**
 * Les séries des graphiques du tableau de bord — ce qu'elles mesurent, et le
 * calcul qui range des lignes en points (26/10/2026). Module PUR : testé tel
 * quel ; la lecture vit dans `series.ts`.
 */

export interface Point {
  libelle: string;
  valeur: number;
}

export interface Serie {
  cle: CleSerie;
  titre: string;
  unite: "euros" | "nombre" | "credits";
  points: Point[];
  /** Ce que la série ne montre pas : dit sous le graphique. */
  note?: string;
}

export interface DefinitionSerie {
  cle: CleSerie;
  titre: string;
  /** Le logiciel du forfait dont elle lit les données. */
  feature: "erp" | "crm" | null;
  formes: Array<"barres" | "courbe" | "anneau">;
}

export const DEFINITIONS_SERIES: DefinitionSerie[] = [
  { cle: "ca_mois", titre: "Chiffre d'affaires par mois", feature: "erp", formes: ["barres", "courbe"] },
  { cle: "devis_mois", titre: "Devis envoyés par mois", feature: "erp", formes: ["barres", "courbe"] },
  { cle: "pistes_mois", titre: "Nouvelles pistes par mois", feature: "crm", formes: ["barres", "courbe"] },
  { cle: "pipeline_etat", titre: "Affaires en cours, par étape", feature: "crm", formes: ["anneau", "barres"] },
  { cle: "credits_logiciel", titre: "Crédits IA par logiciel (30 jours)", feature: null, formes: ["anneau", "barres"] },
];

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Les `n` derniers mois, du plus ancien au plus récent : « 2026-10 ». */
export function derniersMois(n: number, maintenant = new Date()): string[] {
  const iso = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).format(maintenant);
  let [a, m] = iso.split("-").map(Number);
  const sortie: string[] = [];
  for (let i = 0; i < n; i++) {
    sortie.unshift(`${a}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      a -= 1;
    }
  }
  return sortie;
}

export function libelleMois(cle: string): string {
  const [a, m] = cle.split("-");
  return `${MOIS[Number(m) - 1] ?? m} ${a.slice(2)}`;
}

/**
 * Range des lignes datées par mois : un mois sans ligne vaut ZÉRO, et il est
 * montré — un trou dans une courbe ferait croire à un mois manquant.
 */
export function parMois<T>(lignes: readonly T[], date: (x: T) => unknown, valeur: (x: T) => number, mois: string[]): Point[] {
  const totaux = new Map(mois.map((m) => [m, 0]));
  for (const x of lignes) {
    const cle = String(date(x) ?? "").slice(0, 7);
    if (totaux.has(cle)) totaux.set(cle, totaux.get(cle)! + (Number.isFinite(valeur(x)) ? valeur(x) : 0));
  }
  return mois.map((m) => ({ libelle: libelleMois(m), valeur: Math.round((totaux.get(m) ?? 0) * 100) / 100 }));
}

/** Range des lignes par catégorie, la plus grosse d'abord. */
export function parCategorie<T>(lignes: readonly T[], categorie: (x: T) => string, valeur: (x: T) => number): Point[] {
  const totaux = new Map<string, number>();
  for (const x of lignes) {
    const c = categorie(x) || "Sans étape";
    totaux.set(c, (totaux.get(c) ?? 0) + (Number.isFinite(valeur(x)) ? valeur(x) : 0));
  }
  return [...totaux.entries()].map(([libelle, v]) => ({ libelle, valeur: Math.round(v * 100) / 100 })).sort((a, b) => b.valeur - a.valeur);
}

/** Un nombre lisible d'une valeur de tableur : « 1 234,50 € » → 1234.5. */
export function nombreDeTexte(v: string): number | null {
  const net = v.replace(/[\s  €$%]/g, "").replace(/,(\d{1,2})$/, ".$1").replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(net)) return null;
  return Number(net);
}
