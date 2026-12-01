/**
 * Lire une liste EN ENTIER, puis l'afficher par pages — hors de tout composant,
 * pour être essayé sans navigateur ni Frappe.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT QUE CE MODULE FERME (12/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Les listes rapatriaient cent documents et s'arrêtaient là. Un espace de 458
 * pistes n'en voyait que 100 ; le message disait « utilisez la recherche pour
 * trouver ce qui manque » — et la recherche, faite en mémoire, ne cherchait que
 * dans les cent déjà affichées. Ce qui manquait était donc introuvable.
 *
 * ── Ce qui a été choisi, et pourquoi ────────────────────────────────────────
 *
 * On lit TOUT, par tranches, et on affiche par pages de cent. La recherche et
 * le tri restent en mémoire : ils portent désormais sur la liste entière, avec
 * les libellés français affichés (chercher « charges » trouve « Expense »),
 * ce qu'une recherche faite par le serveur ne saurait pas.
 *
 * Une liste a un PLAFOND. Au-delà, on le DIT, avec le nombre total : une liste
 * tronquée qui a l'air complète est le défaut d'origine.
 *
 * ⚠️  L'ORDRE DOIT ÊTRE TOTAL. Deux documents de même date n'ont pas d'ordre
 *     garanti entre deux requêtes : lus par tranches, l'un serait vu deux fois
 *     et l'autre jamais. `ordreStable` ajoute le nom en second critère ; et un
 *     document revu (il a été modifié pendant la lecture) n'est compté qu'une
 *     fois.
 */

/** Documents demandés à Frappe par aller-retour. */
export const TRANCHE = 500;
/** Au-delà, la liste n'est plus chargée en entier — et l'écran le dit. */
export const PLAFOND = 5_000;
/** Lignes affichées par page. */
export const PAR_PAGE = 100;

export interface Lecture<T> {
  documents: T[];
  /** Faux quand la liste dépasse le plafond : la suite n'est PAS chargée. */
  complet: boolean;
}

/**
 * Lit une liste tranche après tranche, jusqu'à son bout ou jusqu'au plafond.
 *
 * `surTranche` reçoit, après chaque tranche qui n'est pas la dernière, tout ce
 * qui est lu : l'écran peut montrer la première page sans attendre la fin.
 * S'il rend `false`, la lecture s'arrête et la fonction rend `null` — la liste
 * a changé d'onglet, ce qu'on lisait n'intéresse plus personne.
 */
export async function lireParTranches<T extends { name: string }>(
  lire: (depart: number, limite: number) => Promise<T[]>,
  options: {
    tranche?: number;
    plafond?: number;
    surTranche?: (documents: T[]) => boolean | void;
  } = {},
): Promise<Lecture<T> | null> {
  const tranche = Math.max(1, Math.trunc(options.tranche ?? TRANCHE));
  const plafond = Math.max(tranche, Math.trunc(options.plafond ?? PLAFOND));
  const vus = new Set<string>();
  const documents: T[] = [];

  for (let depart = 0; depart < plafond; depart += tranche) {
    const demande = Math.min(tranche, plafond - depart);
    const recu = await lire(depart, demande);
    for (const d of recu) {
      if (vus.has(d.name)) continue;
      vus.add(d.name);
      documents.push(d);
    }
    // Moins que demandé : c'était la dernière tranche.
    if (recu.length < demande) return { documents, complet: true };
    if (depart + demande < plafond && options.surTranche?.(documents.slice()) === false) return null;
  }

  // Le plafond est atteint. Reste-t-il un document derrière ? Une liste de
  // 5 000 lignes exactement est complète, et ne doit pas s'annoncer tronquée.
  const suite = await lire(plafond, 1);
  return { documents, complet: suite.length === 0 };
}

/**
 * L'ordre demandé à Frappe, rendu TOTAL par le nom.
 *
 * Sans tri déclaré, c'est la date de modification — l'ordre que Frappe sert de
 * lui-même, mais écrit, puisqu'on lit par tranches.
 */
export function ordreStable(triPar: string | undefined, sens: "asc" | "desc" = "desc"): string {
  const champ = triPar?.trim() || "modified";
  return champ === "name" ? `name ${sens}` : `${champ} ${sens}, name ${sens}`;
}

// ── Les pages ───────────────────────────────────────────────────────────────

export function nombreDePages(total: number, parPage = PAR_PAGE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / parPage));
}

/** Une page qui existe : après une recherche, la page 4 peut ne plus exister. */
export function bornerPage(page: number, total: number, parPage = PAR_PAGE): number {
  const voulue = Number.isFinite(page) ? Math.trunc(page) : 0;
  return Math.min(Math.max(0, voulue), nombreDePages(total, parPage) - 1);
}

export function pageDe<T>(lignes: readonly T[], page: number, parPage = PAR_PAGE): T[] {
  const p = bornerPage(page, lignes.length, parPage);
  return lignes.slice(p * parPage, (p + 1) * parPage);
}

/** « 101–200 sur 458 » : la première et la dernière ligne de la page, à partir de 1. */
export function etendueDePage(
  page: number,
  total: number,
  parPage = PAR_PAGE,
): { de: number; a: number } {
  if (total <= 0) return { de: 0, a: 0 };
  const p = bornerPage(page, total, parPage);
  return { de: p * parPage + 1, a: Math.min(total, (p + 1) * parPage) };
}

/**
 * Les numéros proposés sous la liste : la première, la dernière, la page
 * courante et ses deux voisines. `null` tient la place d'une coupure (« … »).
 *
 * Jusqu'à sept pages, toutes sont proposées : une coupure qui ne cache qu'une
 * page ne fait gagner aucune place.
 */
export function pagesProposees(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: Math.max(1, pages) }, (_, i) => i);
  const courante = Math.min(Math.max(0, page), pages - 1);
  const gardees = new Set([0, pages - 1, courante - 1, courante, courante + 1]);
  const sortie: (number | null)[] = [];
  let precedente = -1;
  for (let i = 0; i < pages; i += 1) {
    if (!gardees.has(i)) continue;
    // Une seule page cachée entre deux numéros : on l'écrit plutôt que « … ».
    if (i - precedente === 2) sortie.push(i - 1);
    else if (i - precedente > 2) sortie.push(null);
    sortie.push(i);
    precedente = i;
  }
  return sortie;
}

const NOMBRE = new Intl.NumberFormat("fr-FR");

/** Un nombre comme on l'écrit en France : « 12 340 ». */
export function enNombre(n: number): string {
  return NOMBRE.format(n);
}

/**
 * Ce que l'écran dit d'une liste qui dépasse le plafond. Le total vient d'un
 * compteur à part, qui peut manquer : la phrase tient debout sans lui.
 */
export function avisDePlafond(charges: number, total: number | null): string {
  const surCombien = total !== null && total > charges ? `, sur ${enNombre(total)}` : "";
  return `Liste trop longue pour être chargée en entier : les ${enNombre(charges)} premiers documents sont affichés${surCombien}. La recherche ne porte que sur eux.`;
}
