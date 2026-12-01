/**
 * Placer les rendez-vous d'une journée dans la grille de l'emploi du temps.
 *
 * PUR : partagé par la vue Semaine (`components/gantt/agenda.tsx`) et ses tests.
 */

export interface Bloc<G extends string = string> {
  cle: string;
  genre: G;
  titre: string;
  debut: number; // minutes depuis minuit
  fin: number;
  sousTitre?: string;
  onClick: () => void;
}

/**
 * Deux rendez-vous qui se chevauchent se mettent CÔTE À CÔTE, pas l'un sur
 * l'autre : un bloc caché sous un autre est un rendez-vous manqué.
 *
 * Les blocs d'un même groupe de chevauchements se partagent la largeur ; chacun
 * prend la première colonne libre.
 */
export function disposer<B extends Bloc>(blocs: B[]): Array<B & { colonne: number; colonnes: number }> {
  const tries = [...blocs].sort((a, b) => a.debut - b.debut || b.fin - a.fin);
  const sortie: Array<B & { colonne: number; colonnes: number }> = [];
  let groupe: Array<B & { colonne: number; colonnes: number }> = [];
  let finDuGroupe = -1;
  const clore = () => {
    const n = Math.max(1, ...groupe.map((b) => b.colonne + 1));
    for (const b of groupe) b.colonnes = n;
    sortie.push(...groupe);
    groupe = [];
  };
  for (const b of tries) {
    if (groupe.length > 0 && b.debut >= finDuGroupe) clore();
    const occupees = new Set(groupe.filter((g) => g.fin > b.debut).map((g) => g.colonne));
    let colonne = 0;
    while (occupees.has(colonne)) colonne += 1;
    groupe.push({ ...b, colonne, colonnes: 1 });
    finDuGroupe = Math.max(finDuGroupe, b.fin);
  }
  if (groupe.length > 0) clore();
  return sortie;
}

