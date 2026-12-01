/**
 * Les jours fériés français d'une année, et les week-ends — pour le calendrier
 * que HRMS exige avant d'approuver le moindre congé.
 *
 * ── Pourquoi c'est ici et pas dans un fichier de données ────────────────────
 *
 * Pâques bouge chaque année, et quatre fériés en dépendent (lundi de Pâques,
 * Ascension, lundi de Pentecôte). Un fichier figé serait faux dès l'an
 * prochain ; la formule de Meeus/Jones/Butcher, elle, ne l'est jamais.
 *
 * ⚠️  Métropole seulement : ni le Vendredi saint ni la Saint-Étienne
 *     (Alsace-Moselle), ni les fériés d'outre-mer. Le client ajoute les siens
 *     dans « Jours fériés » ; ce calendrier est un point de départ, pas une
 *     autorité.
 */

export interface JourFerie {
  date: string;
  libelle: string;
}

function iso(annee: number, mois: number, jour: number): string {
  return `${annee}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}

function decaler(date: string, jours: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);
}

/** Le dimanche de Pâques (calendrier grégorien), algorithme de Meeus/Jones/Butcher. */
export function paques(annee: number): string {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(annee, mois, jour);
}

/** Les onze fériés de métropole, dans l'ordre de l'année. */
export function joursFeriesFrance(annee: number): JourFerie[] {
  const p = paques(annee);
  return [
    { date: iso(annee, 1, 1), libelle: "Jour de l'an" },
    { date: decaler(p, 1), libelle: "Lundi de Pâques" },
    { date: iso(annee, 5, 1), libelle: "Fête du Travail" },
    { date: iso(annee, 5, 8), libelle: "Victoire 1945" },
    { date: decaler(p, 39), libelle: "Ascension" },
    { date: decaler(p, 50), libelle: "Lundi de Pentecôte" },
    { date: iso(annee, 7, 14), libelle: "Fête nationale" },
    { date: iso(annee, 8, 15), libelle: "Assomption" },
    { date: iso(annee, 11, 1), libelle: "Toussaint" },
    { date: iso(annee, 11, 11), libelle: "Armistice 1918" },
    { date: iso(annee, 12, 25), libelle: "Noël" },
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Tous les samedis et dimanches de l'année. */
export function weekEnds(annee: number): JourFerie[] {
  const jours: JourFerie[] = [];
  for (let d = new Date(Date.UTC(annee, 0, 1)); d.getUTCFullYear() === annee; d.setUTCDate(d.getUTCDate() + 1)) {
    const js = d.getUTCDay();
    if (js === 0 || js === 6) {
      jours.push({ date: d.toISOString().slice(0, 10), libelle: js === 0 ? "Dimanche" : "Samedi" });
    }
  }
  return jours;
}

/** Fériés et week-ends réunis, sans doublon (un 1er mai un samedi ne compte qu'une fois). */
export function calendrierFerme(annee: number): JourFerie[] {
  const vus = new Map<string, JourFerie>();
  for (const j of [...joursFeriesFrance(annee), ...weekEnds(annee)]) if (!vus.has(j.date)) vus.set(j.date, j);
  return [...vus.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function nomCalendrier(annee: number): string {
  return `Jours fériés ${annee}`;
}
