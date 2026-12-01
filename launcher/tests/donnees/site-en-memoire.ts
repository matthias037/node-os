import { plat } from "@/lib/atelier/activite";
import type { Lire } from "@/lib/atelier/outils/activite";
import { FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";

/**
 * Un site en mémoire, interrogé comme la recherche par activité interroge le
 * vrai : des filtres en ET, des filtres en OU, une limite.
 *
 * Partagé par `tests/atelier-activite.test.mts` et par le banc d'essai de
 * l'agent (`scripts/banc-agent.mts`) : la lecture que le banc simule est ainsi
 * celle que les tests éprouvent, et non une seconde écriture qui dériverait.
 */

export type Ligne = Record<string, unknown>;

/**
 * « LIKE » à la manière de la base du site : ni casse, ni accents.
 *
 * Relevé sur un vrai Frappe (celui du poste) le 12/10/2026 : les colonnes sont
 * classées `utf8mb4_unicode_ci`, et « %mecanique% » y lit « Mécanique ». Un
 * motif reste ORDONNÉ : « %a%b% » ne lit pas « b a ».
 */
export function comme(valeur: unknown, motif: unknown): boolean {
  const expression = plat(String(motif ?? ""))
    .split("%")
    .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s\\S]*");
  return new RegExp(`^${expression}$`).test(plat(String(valeur ?? "")));
}

function verifie(ligne: Ligne, condition: unknown): boolean {
  const [champ, op, v] = condition as [string, string, unknown];
  const x = ligne[champ];
  switch (op) {
    case "like": return comme(x, v);
    case "=": return String(x ?? "") === String(v ?? "");
    case "in": return Array.isArray(v) && v.map(String).includes(String(x ?? ""));
    case "is": return v === "set" ? x !== undefined && x !== null && x !== "" : x === undefined || x === null || x === "";
    default: throw new Error(`opérateur inattendu : ${op}`);
  }
}

export interface SiteEnMemoire {
  lire: Lire;
  /** Chaque lecture demandée, dans l'ordre. */
  appels: { doctype: string; fields: string[]; filters?: unknown[]; orFilters?: unknown[]; limit: number }[];
}

/**
 * @param donnees  Les fiches, par type. Lues À CHAQUE appel : une fiche ajoutée
 *                 en cours de route est vue.
 * @param options  `refuse` : les types que cette personne n'a pas le droit de
 *                 lire (403) ; `panne` : ceux que le site ne rend pas.
 */
export function siteEnMemoire(
  donnees: Record<string, Ligne[]>,
  options: { refuse?: string[]; panne?: string[] } = {},
): SiteEnMemoire {
  const appels: SiteEnMemoire["appels"] = [];
  return {
    appels,
    lire: async (doctype, d) => {
      appels.push({ doctype, ...d });
      if (options.refuse?.includes(doctype)) throw new FrappeWriteError("Frappe a répondu 403", 403, false);
      if (options.panne?.includes(doctype)) throw new FrappeWriteError("Frappe n'a pas répondu en 15 s.", 0, true);
      return (donnees[doctype] ?? [])
        .filter((l) => (d.filters ?? []).every((c) => verifie(l, c)))
        .filter((l) => !d.orFilters?.length || d.orFilters.some((c) => verifie(l, c)))
        .slice(0, d.limit)
        .map((l) => Object.fromEntries(d.fields.map((c) => [c, l[c] ?? null])));
    },
  };
}
