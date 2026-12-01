/**
 * Les heures de marche des postes — le temps pointé sur leurs fiches de
 * travail, jour par jour (`gpao-api.marcheDesPostes`). Pur, pour être lu par
 * le calcul de l'atelier, la maintenance et les essais sans navigateur.
 */

/** Les heures pointées sur chaque poste, jour par jour (fiches de travail). */
export type MarcheDesPostes = Map<string, { jour: string; heures: number }[]>;

/** Heures de marche d'un poste depuis un jour (exclu : la tâche faite ce jour-là a remis le compteur). */
export function heuresDepuisMarche(marche: MarcheDesPostes, poste: string, depuis: string | null): number {
  return (marche.get(poste) ?? []).filter((m) => !depuis || m.jour > depuis).reduce((s, m) => s + m.heures, 0);
}
