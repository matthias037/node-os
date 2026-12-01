/**
 * Séries par jour, pour les écrans d'exploitation — hors de tout composant,
 * pour être testé sans navigateur ni base.
 *
 * ── La règle qui compte ─────────────────────────────────────────────────────
 *
 * Un jour sans ligne en base est un jour à ZÉRO, pas un jour absent. Une
 * courbe qui saute les jours vides fait paraître continue une fréquentation
 * qui ne l'est pas — et « 12 visites par jour en moyenne » calculé sur les
 * seuls jours où quelqu'un est venu est un mensonge par omission. Toutes les
 * séries passent donc par `completerJours` avant d'être lues.
 */

export interface PointSerie {
  /** Jour ISO `AAAA-MM-JJ`. */
  jour: string;
  valeur: number;
  /** Une seconde mesure, quand la série en porte deux (vues et visites). */
  secondaire?: number;
}

export function jourISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function decaler(jour: string, n: number): string {
  return jourISO(new Date(Date.parse(`${jour}T00:00:00Z`) + n * 86_400_000));
}

/** Les `jours` derniers jours jusqu'à `fin` inclus, dans l'ordre. */
export function listeJours(jours: number, fin: string): string[] {
  const liste: string[] = [];
  for (let i = jours - 1; i >= 0; i -= 1) liste.push(decaler(fin, -i));
  return liste;
}

/** Une valeur pour CHAQUE jour de la fenêtre, zéro là où rien n'a été compté. */
export function completerJours(
  points: readonly PointSerie[],
  jours: number,
  fin: string,
): PointSerie[] {
  const par = new Map(points.map((p) => [p.jour, p]));
  return listeJours(jours, fin).map((jour) => {
    const p = par.get(jour);
    return { jour, valeur: p?.valeur ?? 0, secondaire: p?.secondaire ?? 0 };
  });
}

/** Le lundi de la semaine d'un jour — la semaine se lit du lundi au dimanche. */
export function lundiDe(jour: string): string {
  const d = new Date(`${jour}T00:00:00Z`);
  const decalage = (d.getUTCDay() + 6) % 7;
  return decaler(jour, -decalage);
}

/** Somme par semaine (clé : le lundi). */
export function grouperParSemaine(points: readonly PointSerie[]): PointSerie[] {
  return grouper(points, lundiDe);
}

/** Somme par mois (clé : `AAAA-MM-01`). */
export function grouperParMois(points: readonly PointSerie[]): PointSerie[] {
  return grouper(points, (jour) => `${jour.slice(0, 7)}-01`);
}

function grouper(points: readonly PointSerie[], cle: (jour: string) => string): PointSerie[] {
  const groupes = new Map<string, PointSerie>();
  for (const p of points) {
    const k = cle(p.jour);
    const g = groupes.get(k) ?? { jour: k, valeur: 0, secondaire: 0 };
    g.valeur += p.valeur;
    g.secondaire = (g.secondaire ?? 0) + (p.secondaire ?? 0);
    groupes.set(k, g);
  }
  return [...groupes.values()].sort((a, b) => (a.jour < b.jour ? -1 : 1));
}

/**
 * La variation d'une période sur la précédente, en pour cent arrondi.
 * `null` quand la précédente est vide : « +∞ % » ne dit rien à personne.
 */
export function variationPct(actuel: number, precedent: number): number | null {
  if (precedent <= 0) return null;
  return Math.round(((actuel - precedent) / precedent) * 100);
}

export const JOURS_SEMAINE = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."] as const;

/** La moyenne de la valeur pour chaque jour de la semaine, lundi en premier. */
export function moyennesParJourDeSemaine(points: readonly PointSerie[]): number[] {
  const sommes = [0, 0, 0, 0, 0, 0, 0];
  const comptes = [0, 0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const i = (new Date(`${p.jour}T00:00:00Z`).getUTCDay() + 6) % 7;
    sommes[i] += p.valeur;
    comptes[i] += 1;
  }
  return sommes.map((s, i) => (comptes[i] > 0 ? Math.round((s / comptes[i]) * 10) / 10 : 0));
}

/** « lun. 16 sept. » — court, pour un axe ou une ligne de tableau. */
export function libelleJour(jour: string, avecAnnee = false): string {
  const d = new Date(`${jour}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return jour;
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(avecAnnee ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(d);
}

/** « sem. du 14 sept. », « sept. 2026 » — le libellé d'un point regroupé. */
export function libelleGroupe(jour: string, groupe: "jour" | "semaine" | "mois"): string {
  const d = new Date(`${jour}T00:00:00Z`);
  if (groupe === "mois") {
    return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  }
  if (groupe === "semaine") {
    return `sem. du ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(d)}`;
  }
  return libelleJour(jour);
}
