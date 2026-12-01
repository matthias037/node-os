import { COLONNES_IMPORT_MAX, LIGNES_IMPORT_MAX } from "@/lib/tableau/disposition";

/**
 * Un tableau importé dans le tableau de bord : un CSV lu dans le navigateur,
 * ou le premier onglet d'un classeur Excel lu par le serveur (26/10/2026).
 * Module PUR : testé tel quel.
 */

export interface TableauImporte {
  colonnes: string[];
  lignes: string[][];
  /** Ce qui a été coupé, dit à la personne. */
  coupe: boolean;
}

/** Le séparateur d'un CSV français ou anglais : celui qui revient le plus sur la première ligne. */
function separateur(premiere: string): string {
  const compte = (c: string) => premiere.split(c).length - 1;
  return [";", ",", "\t"].sort((a, b) => compte(b) - compte(a))[0];
}

/** Lit un CSV (guillemets, séparateur `;` `,` ou tabulation, retours Windows). */
export function lireCsv(contenu: string): string[][] {
  const texte = contenu.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const sep = separateur(texte.split("\n")[0] ?? "");
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let champ = "";
  let entre = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (entre) {
      if (c === '"' && texte[i + 1] === '"') {
        champ += '"';
        i++;
      } else if (c === '"') entre = false;
      else champ += c;
    } else if (c === '"') entre = true;
    else if (c === sep) {
      ligne.push(champ);
      champ = "";
    } else if (c === "\n") {
      ligne.push(champ);
      lignes.push(ligne);
      ligne = [];
      champ = "";
    } else champ += c;
  }
  if (champ || ligne.length) {
    ligne.push(champ);
    lignes.push(ligne);
  }
  return lignes.filter((l) => l.some((c) => c.trim()));
}

/** La première ligne devient les colonnes ; le reste est borné. */
export function enTableau(lignesBrutes: string[][]): TableauImporte | null {
  if (lignesBrutes.length === 0) return null;
  const [entete, ...corps] = lignesBrutes;
  const largeur = Math.min(COLONNES_IMPORT_MAX, Math.max(...lignesBrutes.map((l) => l.length)));
  const colonnes = Array.from({ length: largeur }, (_, i) => (entete[i] ?? "").trim().slice(0, 80) || `Colonne ${i + 1}`);
  const coupe = corps.length > LIGNES_IMPORT_MAX || lignesBrutes.some((l) => l.length > COLONNES_IMPORT_MAX);
  const lignes = corps
    .slice(0, LIGNES_IMPORT_MAX)
    .map((l) => Array.from({ length: largeur }, (_, i) => String(l[i] ?? "").trim().slice(0, 200)));
  return { colonnes, lignes, coupe };
}
