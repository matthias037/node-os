import { FUSEAU } from "@/config/growth";
import type { Regles } from "@/lib/growth/types";

/**
 * Quand un message part.
 *
 * ── Pourquoi une fenêtre et des jours ouvrés ────────────────────────────────
 *
 * Un message commercial reçu un dimanche à 3 h du matin dit « automate » avant
 * d'avoir été lu, et se signale comme indésirable. Les messages partent donc
 * entre deux heures locales, du lundi au vendredi si le client le veut — en
 * heure de PARIS, quel que soit le serveur. Tout est calculé avec `Intl` : pas
 * de table de changement d'heure à maintenir.
 *
 * Sans `server-only` : testé, et l'écran s'en sert pour annoncer une date.
 */

interface Parties {
  annee: number;
  mois: number;
  jour: number;
  heure: number;
  minute: number;
  /** 0 = dimanche … 6 = samedi. */
  jourSemaine: number;
}

const JOURS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parties(date: Date, fuseau = FUSEAU): Parties {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: fuseau,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(date)) p[x.type] = x.value;
  return {
    annee: Number(p.year),
    mois: Number(p.month),
    jour: Number(p.day),
    heure: Number(p.hour) % 24,
    minute: Number(p.minute),
    jourSemaine: JOURS.indexOf(p.weekday),
  };
}

/** L'instant correspondant à une heure locale de Paris. */
function instantLocal(annee: number, mois: number, jour: number, heure: number, fuseau = FUSEAU): Date {
  // Deux passes suffisent : la première suppose UTC, la seconde corrige du
  // décalage réel lu à cet instant — y compris un jour de changement d'heure.
  let d = new Date(Date.UTC(annee, mois - 1, jour, heure, 0, 0));
  for (let i = 0; i < 2; i += 1) {
    const p = parties(d, fuseau);
    const vu = Date.UTC(p.annee, p.mois - 1, p.jour, p.heure, p.minute, 0);
    const voulu = Date.UTC(annee, mois - 1, jour, heure, 0, 0);
    d = new Date(d.getTime() + (voulu - vu));
  }
  return d;
}

export function dansLaFenetre(date: Date, regles: Regles, fuseau = FUSEAU): boolean {
  const p = parties(date, fuseau);
  if (regles.joursOuvres && (p.jourSemaine === 0 || p.jourSemaine === 6)) return false;
  return p.heure >= regles.fenetre.debut && p.heure < regles.fenetre.fin;
}

/**
 * Le premier instant, à partir de `depuis`, où un message peut partir.
 *
 * Dans la fenêtre : tout de suite. Avant l'ouverture : à l'ouverture. Après
 * la fermeture ou un week-end : à l'ouverture du prochain jour permis.
 */
export function prochainCreneau(depuis: Date, regles: Regles, fuseau = FUSEAU): Date {
  if (dansLaFenetre(depuis, regles, fuseau)) return depuis;
  let p = parties(depuis, fuseau);
  // Avant l'ouverture, un jour permis : aujourd'hui à l'ouverture.
  const permis = (j: number) => !regles.joursOuvres || (j !== 0 && j !== 6);
  if (permis(p.jourSemaine) && p.heure < regles.fenetre.debut) {
    return instantLocal(p.annee, p.mois, p.jour, regles.fenetre.debut, fuseau);
  }
  // Sinon : le prochain jour permis, à l'ouverture.
  let d = instantLocal(p.annee, p.mois, p.jour, 12, fuseau);
  for (let i = 0; i < 8; i += 1) {
    d = new Date(d.getTime() + 24 * 3600 * 1000);
    p = parties(d, fuseau);
    if (permis(p.jourSemaine)) {
      return instantLocal(p.annee, p.mois, p.jour, regles.fenetre.debut, fuseau);
    }
  }
  return d;
}

/** La date de l'étape suivante : `delaiJours` plus tard, dans un créneau permis. */
export function dateEtapeSuivante(apres: Date, delaiJours: number, regles: Regles, fuseau = FUSEAU): Date {
  const jours = Math.max(0, Math.round(delaiJours));
  if (jours === 0) return prochainCreneau(apres, regles, fuseau);
  const p = parties(apres, fuseau);
  // Le jour cible à l'ouverture de la fenêtre, puis l'ajustement au créneau.
  const cible = instantLocal(p.annee, p.mois, p.jour + jours, regles.fenetre.debut, fuseau);
  return prochainCreneau(cible, regles, fuseau);
}

/** « lundi 8 sept., 09:00 » pour l'écran. */
export function libelleDate(iso: string | Date | null, fuseau = FUSEAU): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: fuseau,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}
