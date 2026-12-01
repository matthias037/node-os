import type { ElementAgenda } from "@/lib/agenda/ics";
import type { Contexte } from "@/lib/agenda/lecture";
import { instantFrappe } from "@/lib/pointage/horloge";

/**
 * Le planning d'équipe : qui travaille où, et quand.
 *
 * « Les emplois du temps sont en lien avec les employés ? … fais ce qui manque,
 *  il doit être le plus performant possible » — le propriétaire, 18/10/2026.
 *
 * ── Ce que fait ce module ───────────────────────────────────────────────────
 *
 *   • relire un créneau saisi dans le navigateur, champ par champ ;
 *   • déplier une répétition (« chaque jour ouvré jusqu'au 30 », « chaque
 *     lundi pendant six semaines ») en créneaux, bornée ;
 *   • dire ce qui ne va pas AVANT qu'on le découvre sur le chantier : deux
 *     créneaux qui se chevauchent, un salarié planifié pendant son congé, une
 *     semaine au-delà de la durée légale ;
 *   • additionner ce qui est prévu et ce qui a été pointé à la borne ;
 *   • donner à chaque salarié son créneau dans SON agenda (Google, Outlook).
 *
 * ⚠️  Toutes les heures sont celles de PARIS, en heure murale « HH:MM ».
 *
 * PUR : rien ici ne lit la base ni Frappe.
 */

export const GENRES_CRENEAU = ["chantier", "atelier", "bureau", "deplacement", "formation", "astreinte", "autre"] as const;
export type GenreCreneau = (typeof GENRES_CRENEAU)[number];

export const LIBELLES_GENRE: Record<GenreCreneau, string> = {
  chantier: "Chantier",
  atelier: "Atelier",
  bureau: "Bureau",
  deplacement: "Déplacement",
  formation: "Formation",
  astreinte: "Astreinte",
  autre: "Autre",
};

export const TYPES_LIEN = ["affaire", "projet", "ordre"] as const;
export type TypeLien = (typeof TYPES_LIEN)[number];

/** L'écran où l'on retrouve le document lié. */
export function cheminDuLien(type: TypeLien, ref: string): string {
  const r = encodeURIComponent(ref);
  if (type === "affaire") return `/crm/affaires/${r}`;
  if (type === "projet") return `/gantt/projets/${r}`;
  return `/erp/ordres-fabrication/${r}`;
}

/** Les horaires qu'on pose le plus — un clic au lieu de quatre champs. */
export const HORAIRES_TYPES: ReadonlyArray<{ id: string; libelle: string; debut: string; fin: string; pause: number }> = [
  { id: "journee", libelle: "Journée 8 h – 17 h", debut: "08:00", fin: "17:00", pause: 60 },
  { id: "matin", libelle: "Matin 8 h – 12 h", debut: "08:00", fin: "12:00", pause: 0 },
  { id: "apres-midi", libelle: "Après-midi 13 h 30 – 17 h 30", debut: "13:30", fin: "17:30", pause: 0 },
  { id: "equipe-matin", libelle: "Équipe du matin 6 h – 14 h", debut: "06:00", fin: "14:00", pause: 20 },
  { id: "equipe-soir", libelle: "Équipe d'après-midi 14 h – 22 h", debut: "14:00", fin: "22:00", pause: 20 },
];

export interface SaisieCreneau {
  salarie: string;
  salarieNom: string;
  /** « AAAA-MM-JJ », à Paris. */
  jour: string;
  /** « HH:MM ». */
  debut: string;
  fin: string;
  pauseMinutes: number;
  genre: GenreCreneau;
  titre: string;
  lieu: string;
  note: string;
  lienType: TypeLien | null;
  lienRef: string | null;
  lienLibelle: string;
}

export interface Creneau extends SaisieCreneau {
  id: string;
  serie: string | null;
  modifieLe: string;
}

const estJour = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const estHeure = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const texte = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

export const minutesDe = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** La durée travaillée d'un créneau, pause déduite, en minutes (jamais négative). */
export const dureeTravaillee = (c: Pick<SaisieCreneau, "debut" | "fin" | "pauseMinutes">) =>
  Math.max(0, minutesDe(c.fin) - minutesDe(c.debut) - c.pauseMinutes);

/**
 * Le créneau relu, ou `null` s'il ne tient pas.
 *
 * ⚠️  STRICT : il arrive du navigateur. Un champ faux fait tout refuser. Le
 *     salarié n'est qu'un NOM de fiche : la route vérifie ensuite qu'il existe
 *     bien dans l'entreprise, chez Frappe.
 */
export function saisieCreneau(brut: unknown): SaisieCreneau | null {
  if (!brut || typeof brut !== "object") return null;
  const x = brut as Record<string, unknown>;
  const salarie = texte(x.salarie);
  const jour = texte(x.jour);
  const debut = texte(x.debut);
  const fin = texte(x.fin);
  if (!salarie || salarie.length > 140 || !estJour(jour) || !estHeure(debut) || !estHeure(fin) || fin <= debut) return null;
  const pause = x.pauseMinutes === undefined || x.pauseMinutes === null || x.pauseMinutes === "" ? 0 : Number(x.pauseMinutes);
  if (!Number.isInteger(pause) || pause < 0 || pause > 240 || pause >= minutesDe(fin) - minutesDe(debut)) return null;
  const genre = (texte(x.genre) || "chantier") as GenreCreneau;
  if (!GENRES_CRENEAU.includes(genre)) return null;
  const titre = texte(x.titre);
  const lieu = texte(x.lieu);
  const note = texte(x.note);
  const salarieNom = texte(x.salarieNom);
  if (titre.length > 200 || lieu.length > 200 || note.length > 600 || salarieNom.length > 140) return null;
  const lienType = texte(x.lienType) || null;
  const lienRef = texte(x.lienRef) || null;
  if ((lienType === null) !== (lienRef === null)) return null;
  if (lienType && !TYPES_LIEN.includes(lienType as TypeLien)) return null;
  if (lienRef && lienRef.length > 140) return null;
  const lienLibelle = texte(x.lienLibelle);
  if (lienLibelle.length > 200) return null;
  return {
    salarie,
    salarieNom,
    jour,
    debut,
    fin,
    pauseMinutes: pause,
    genre,
    titre,
    lieu,
    note,
    lienType: lienType as TypeLien | null,
    lienRef,
    lienLibelle: lienType ? lienLibelle : "",
  };
}

/* ─────────────────────────────── Répéter ─────────────────────────────────── */

export interface Repetition {
  /** Les jours de la semaine (1 = lundi … 7 = dimanche) où le créneau revient. */
  jours: number[];
  /** Le dernier jour inclus, « AAAA-MM-JJ ». */
  jusqua: string;
}

/** Au-delà, ce n'est plus un planning mais un calendrier perpétuel : on refuse. */
export const MAX_OCCURRENCES = 120;
/** Trois mois : au-delà, personne ne sait encore qui sera où. */
export const MAX_JOURS_REPETITION = 92;

const numero = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const isoDe = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
/** 1 = lundi … 7 = dimanche. */
export const jourDeSemaine = (iso: string) => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

export function repetitionValide(brut: unknown): Repetition | null {
  if (!brut || typeof brut !== "object") return null;
  const x = brut as Record<string, unknown>;
  const jusqua = texte(x.jusqua);
  const jours = Array.isArray(x.jours) ? [...new Set(x.jours.map(Number))].filter((j) => Number.isInteger(j) && j >= 1 && j <= 7).sort() : [];
  if (!estJour(jusqua) || jours.length === 0) return null;
  return { jours, jusqua };
}

/**
 * Les jours où le créneau tombe, du premier jour au `jusqua` inclus.
 *
 * Le premier jour est TOUJOURS dedans, même s'il n'est pas coché : c'est celui
 * qu'on a cliqué. `null` si la répétition dépasse trois mois ou cent vingt
 * créneaux — l'écran le dit au lieu d'en poser une partie.
 */
export function joursDeLaRepetition(premier: string, r: Repetition | null): string[] | null {
  if (!r) return [premier];
  const de = numero(premier);
  const a = numero(r.jusqua);
  if (a < de) return [premier];
  if (a - de > MAX_JOURS_REPETITION) return null;
  const voulus = new Set(r.jours);
  const sortie: string[] = [];
  for (let n = de; n <= a; n += 1) {
    const iso = isoDe(n);
    if (n === de || voulus.has(jourDeSemaine(iso))) sortie.push(iso);
  }
  return sortie.length > MAX_OCCURRENCES ? null : sortie;
}

/* ───────────────────────────── Ce qui ne va pas ──────────────────────────── */

export interface Absence {
  salarie: string;
  /** Premier et dernier jour, inclus. */
  du: string;
  au: string;
  demiJournee: boolean;
}

export type Alerte =
  | { genre: "chevauchement"; avec: string }
  | { genre: "conge" }
  | { genre: "repos"; heures: number };

/** Moins de onze heures entre deux journées : le repos quotidien du Code du travail (L3131-1). */
export const REPOS_QUOTIDIEN_MIN = 11 * 60;
/** Au-delà de 48 heures sur une semaine : la durée maximale (L3121-20). */
export const SEMAINE_MAX_MIN = 48 * 60;
/** La durée légale : au-delà, des heures supplémentaires. */
export const SEMAINE_LEGALE_MIN = 35 * 60;

/**
 * Les alertes de chaque créneau : chevauchement avec un autre du même salarié,
 * congé validé ce jour-là, repos quotidien de moins de onze heures avec la
 * veille.
 *
 * ⚠️  Ce sont des ALERTES, pas des refus : un chef d'atelier peut avoir une
 *     raison (une astreinte, un congé qui sera annulé). L'écran les montre en
 *     rouge ; il n'empêche rien.
 */
export function alertesDuPlanning(creneaux: readonly Creneau[], absences: readonly Absence[]): Map<string, Alerte[]> {
  const sortie = new Map<string, Alerte[]>();
  const ajouter = (id: string, a: Alerte) => {
    if (!sortie.has(id)) sortie.set(id, []);
    sortie.get(id)!.push(a);
  };
  const parSalarie = new Map<string, Creneau[]>();
  for (const c of creneaux) {
    if (!parSalarie.has(c.salarie)) parSalarie.set(c.salarie, []);
    parSalarie.get(c.salarie)!.push(c);
  }
  for (const [salarie, liste] of parSalarie) {
    const tries = [...liste].sort((a, b) => (a.jour + a.debut).localeCompare(b.jour + b.debut));
    for (let i = 0; i < tries.length; i += 1) {
      const c = tries[i];
      for (let k = i + 1; k < tries.length && tries[k].jour === c.jour; k += 1) {
        if (tries[k].debut < c.fin) {
          ajouter(c.id, { genre: "chevauchement", avec: tries[k].id });
          ajouter(tries[k].id, { genre: "chevauchement", avec: c.id });
        }
      }
    }
    // Le repos entre la fin d'une journée et le début de la suivante.
    const parJour = new Map<string, { premier: Creneau; finMax: number }>();
    for (const c of tries) {
      const j = parJour.get(c.jour);
      if (!j) parJour.set(c.jour, { premier: c, finMax: minutesDe(c.fin) });
      else j.finMax = Math.max(j.finMax, minutesDe(c.fin));
    }
    for (const [jour, { premier }] of parJour) {
      const veille = parJour.get(isoDe(numero(jour) - 1));
      if (!veille) continue;
      const repos = 24 * 60 - veille.finMax + minutesDe(premier.debut);
      if (repos < REPOS_QUOTIDIEN_MIN) ajouter(premier.id, { genre: "repos", heures: Math.floor(repos / 60) });
    }
    for (const a of absences) {
      if (a.salarie !== salarie) continue;
      for (const c of tries) if (c.jour >= a.du && c.jour <= a.au && !a.demiJournee) ajouter(c.id, { genre: "conge" });
    }
  }
  return sortie;
}

/** La phrase d'une alerte, pour l'écran. */
export function phraseAlerte(a: Alerte): string {
  if (a.genre === "chevauchement") return "Chevauche un autre créneau du même salarié";
  if (a.genre === "conge") return "Le salarié est en congé ce jour-là";
  return `Seulement ${a.heures} h de repos depuis la veille (11 h au moins)`;
}

/* ───────────────────────────── Prévu et pointé ───────────────────────────── */

export interface Pointage {
  salarie: string;
  /** Horodatage Frappe « AAAA-MM-JJ HH:MM:SS », à Paris. */
  heure: string;
  sens: "IN" | "OUT" | null;
}

/**
 * Les minutes pointées par salarié et par jour.
 *
 * Les pointages d'une journée vont par paires — arrivée, départ — comme la
 * borne les écrit (elle alterne). Une arrivée sans départ (on a oublié de
 * badger le soir) ne compte RIEN plutôt qu'une journée jusqu'à minuit : un
 * chiffre faux est pire qu'un chiffre absent, et l'écran signale le trou.
 *
 * @returns `salarie|jour` → { minutes, incomplet }
 */
export function minutesPointees(pointages: readonly Pointage[]): Map<string, { minutes: number; incomplet: boolean }> {
  const groupes = new Map<string, Pointage[]>();
  for (const p of pointages) {
    const cle = `${p.salarie}|${p.heure.slice(0, 10)}`;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle)!.push(p);
  }
  const sortie = new Map<string, { minutes: number; incomplet: boolean }>();
  for (const [cle, liste] of groupes) {
    const tries = [...liste].sort((a, b) => a.heure.localeCompare(b.heure));
    let minutes = 0;
    let ouvert: number | null = null;
    for (const p of tries) {
      const t = instantFrappe(p.heure);
      if (Number.isNaN(t)) continue;
      // Le sens écrit par la borne fait foi ; sans lui, l'alternance.
      const arrivee = p.sens ? p.sens === "IN" : ouvert === null;
      if (arrivee) {
        if (ouvert === null) ouvert = t;
      } else if (ouvert !== null) {
        minutes += Math.round((t - ouvert) / 60_000);
        ouvert = null;
      }
    }
    sortie.set(cle, { minutes, incomplet: ouvert !== null });
  }
  return sortie;
}

/** « 7 h 30 », « 35 h », « 0 h ». */
export function enHeures(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/* ───────────────────────────── Copier une semaine ───────────────────────── */

/**
 * Les créneaux d'une semaine, posés `decalage` jours plus loin — « Copier la
 * semaine précédente ».
 *
 * ⚠️  Un créneau dont le jour d'arrivée est un congé validé du salarié n'est PAS
 *     copié : recopier la semaine d'avant ne doit pas planifier quelqu'un qui
 *     sera en vacances. Il est compté, et l'écran le dit.
 */
export function copierCreneaux(
  source: readonly Creneau[],
  decalage: number,
  absences: readonly Absence[],
): { creneaux: SaisieCreneau[]; ecartes: number } {
  const creneaux: SaisieCreneau[] = [];
  let ecartes = 0;
  for (const c of source) {
    const jour = isoDe(numero(c.jour) + decalage);
    const absent = absences.some((a) => a.salarie === c.salarie && !a.demiJournee && jour >= a.du && jour <= a.au);
    if (absent) {
      ecartes += 1;
      continue;
    }
    const { id: _id, serie: _serie, modifieLe: _m, ...reste } = c;
    creneaux.push({ ...reste, jour });
  }
  return { creneaux, ecartes };
}

/* ───────────────────────────── Dans son agenda ──────────────────────────── */

/**
 * Le créneau tel que l'agenda du salarié le reçoit (Google, Outlook, lien
 * d'abonnement) — source « Mon planning ».
 *
 * Ce qu'il faut pour savoir OÙ aller et QUAND : le titre, le lieu, le document
 * servi. Ni la note du Dirigeant (elle peut parler d'autre chose que du
 * salarié), ni le nom des collègues.
 */
export function creneauEnElement(c: Creneau, contexte: Contexte): ElementAgenda {
  const lien = contexte.lienDe("/gantt?vue=semaine");
  const titre = c.titre || c.lienLibelle || LIBELLES_GENRE[c.genre];
  const lignes = [
    `${LIBELLES_GENRE[c.genre]}${c.pauseMinutes ? ` · pause ${c.pauseMinutes} min` : ""}`,
    c.lieu ? `Lieu : ${c.lieu}` : null,
    c.lienLibelle ? `Pour : ${c.lienLibelle}` : null,
    `Ouvrir dans NØDE OS : ${lien}`,
  ].filter(Boolean);
  return {
    uid: `planning-${c.id}@${contexte.domaine}`,
    titre,
    detail: lignes.join("\n"),
    lien,
    categorie: "Planning",
    modifie: new Date(Date.parse(c.modifieLe) || 0),
    occupe: true,
    jourEntier: false,
    debut: new Date(instantFrappe(`${c.jour} ${c.debut}:00`)),
    fin: new Date(instantFrappe(`${c.jour} ${c.fin}:00`)),
  };
}
