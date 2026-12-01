import { ajouterJours, estOuvre, joursEntre, ouvreAPartirDe } from "@/lib/erp/gpao";
import type { Indisponibilite } from "@/lib/erp/ordonnancement";

/**
 * La maintenance industrielle des machines (17/10/2026).
 *
 * « la maintenance industrielle avec les machines » (Matthias). Trois choses :
 *
 *   PRÉVENTIF  ce qu'il faut faire à chaque machine, tous les N jours ou
 *              toutes les N heures de marche (graissage, vidange, contrôle
 *              géométrique) — et quand c'est dû ;
 *   CORRECTIF  la panne déclarée, la remise en service, le temps perdu ;
 *   CHIFFRES   disponibilité, pannes, temps moyen de réparation (MTTR) et
 *              temps moyen entre deux pannes (MTBF) sur 30 jours.
 *
 * ── Où ça vit : sur la fiche du poste, chez ERPNext ─────────────────────────
 *
 * Un champ maison `nodeos_maintenance` (texte long, JSON) sur le Workstation.
 * Pas de table chez nous, pas de migration : le carnet d'une machine voyage
 * avec elle, dans la sauvegarde de l'ERP du client, et les droits sont ceux de
 * l'ERP (`Manufacturing User` écrit les postes — lu dans workstation.json).
 *
 * ⚠️  Pourquoi pas les types natifs d'ERPNext : `Asset Maintenance` exige une
 *     IMMOBILISATION (fiche comptable, catégorie, comptes) pour chaque
 *     machine ; `Downtime Entry` exige une heure de FIN et un salarié — une
 *     panne en cours, déclarée par le dirigeant, ne s'y écrit pas. Le carnet
 *     garde donc tout ; l'état du poste (`status` : Problem, Maintenance) est
 *     posé en même temps, pour que l'ERP et le planning le voient.
 *
 * ⚠️  « Heures de marche » = le temps POINTÉ sur les fiches de travail du
 *     poste. Une machine qui tourne seule pendant la pause n'y est pas : c'est
 *     dit à l'écran. Un compteur réel (relevé à la main) prend le pas quand il
 *     est saisi.
 */

export type Periodicite = { jours: number | null; heures: number | null };

export interface TacheDeMaintenance {
  id: string;
  libelle: string;
  /** Tous les N jours calendaires. */
  jours: number | null;
  /** Toutes les N heures de marche. */
  heures: number | null;
  /** Ce que la machine est arrêtée pour la faire. */
  dureeMinutes: number;
  /** Jour de la dernière fois, « AAAA-MM-JJ ». */
  derniereFois: string | null;
}

export type TypeDEvenement = "preventif" | "panne";

export interface EvenementDeMaintenance {
  id: string;
  type: TypeDEvenement;
  /** La tâche préventive faite. */
  tache?: string;
  /** Instant ISO. */
  debut: string;
  /** `null` : panne en cours. */
  fin: string | null;
  cause: string;
  remarque: string;
  par: string;
}

export interface CarnetDeMaintenance {
  taches: TacheDeMaintenance[];
  journal: EvenementDeMaintenance[];
}

/** Le journal garde les 300 derniers événements : un champ texte n'est pas une base. */
export const JOURNAL_MAX = 300;

export const CAUSES_DE_PANNE = [
  "Casse ou usure mécanique",
  "Électrique / électronique",
  "Commande numérique",
  "Hydraulique / pneumatique",
  "Broche",
  "Outil ou porte-outil",
  "Autre",
] as const;

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim();
}

function entierPositif(v: unknown): number | null {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Lit le carnet d'un poste. Un champ vide, absent ou abîmé rend un carnet
 * VIDE — jamais une erreur : une machine sans carnet reste une machine, et
 * une saisie faite à la main dans l'ERP ne doit pas fermer l'écran.
 */
export function lireCarnet(valeur: unknown): CarnetDeMaintenance {
  let brut: unknown = valeur;
  if (typeof valeur === "string") {
    try {
      brut = valeur.trim() ? JSON.parse(valeur) : {};
    } catch {
      brut = {};
    }
  }
  const o = brut && typeof brut === "object" ? (brut as Record<string, unknown>) : {};
  const taches = (Array.isArray(o.taches) ? o.taches : [])
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === "object")
    .map((t) => ({
      id: texte(t.id) || nouvelId(),
      libelle: texte(t.libelle).slice(0, 140),
      jours: entierPositif(t.jours),
      heures: entierPositif(t.heures),
      dureeMinutes: entierPositif(t.dureeMinutes) ?? 0,
      derniereFois: /^\d{4}-\d{2}-\d{2}$/.test(texte(t.derniereFois)) ? texte(t.derniereFois) : null,
    }))
    .filter((t) => t.libelle && (t.jours || t.heures));
  const journal = (Array.isArray(o.journal) ? o.journal : [])
    .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === "object")
    .map((e) => ({
      id: texte(e.id) || nouvelId(),
      type: (e.type === "panne" ? "panne" : "preventif") as TypeDEvenement,
      ...(texte(e.tache) ? { tache: texte(e.tache) } : {}),
      debut: texte(e.debut),
      fin: texte(e.fin) || null,
      cause: texte(e.cause).slice(0, 140),
      remarque: texte(e.remarque).slice(0, 1000),
      par: texte(e.par).slice(0, 140),
    }))
    .filter((e) => !Number.isNaN(Date.parse(e.debut)));
  return { taches, journal };
}

export function ecrireCarnet(c: CarnetDeMaintenance): string {
  const journal = [...c.journal].sort((a, b) => a.debut.localeCompare(b.debut)).slice(-JOURNAL_MAX);
  return JSON.stringify({ v: 1, taches: c.taches, journal });
}

export function nouvelId(): string {
  return Math.random().toString(36).slice(2, 10);
}

// ════════════════════════════════════════════════════════════════════════════
// LE PRÉVENTIF : quand est-ce dû ?
// ════════════════════════════════════════════════════════════════════════════

export type EtatDEcheance = "en-retard" | "bientot" | "a-jour";

export interface Echeance {
  tache: TacheDeMaintenance;
  etat: EtatDEcheance;
  /** Le jour où elle est due (périodicité en jours), sinon `null`. */
  le: string | null;
  /** Heures de marche qui restent avant l'échéance (périodicité en heures), sinon `null`. */
  heuresRestantes: number | null;
  /** « dans 3 jours », « il y a 5 jours », « dans 40 h de marche »… */
  phrase: string;
}

/**
 * Le préavis : une semaine, ou le quart de la période si elle est courte — un
 * nettoyage hebdomadaire tout juste fait n'est pas « bientôt dû » (vu à
 * l'écran le 17/10/2026). En heures : 10 % de la période.
 */
function preavisJours(periode: number): number {
  return Math.min(7, Math.max(1, Math.round(periode / 4)));
}

/**
 * `heuresDepuis` : les heures de marche de la machine DEPUIS la dernière fois
 * de chaque tâche (clé : id). Sans dernière fois, la tâche est due tout de
 * suite — une machine dont on ne sait pas quand elle a été graissée est une
 * machine à graisser.
 */
export function echeances(
  taches: readonly TacheDeMaintenance[],
  heuresDepuis: ReadonlyMap<string, number>,
  aujourdhui: string,
): Echeance[] {
  return taches
    .map((t) => {
      if (!t.derniereFois) {
        return { tache: t, etat: "en-retard" as const, le: aujourdhui, heuresRestantes: t.heures ? 0 : null, phrase: "jamais faite" };
      }
      let etat: EtatDEcheance = "a-jour";
      let le: string | null = null;
      let heuresRestantes: number | null = null;
      const phrases: string[] = [];
      if (t.jours) {
        le = ajouterJours(t.derniereFois, t.jours);
        const ecart = joursEntre(aujourdhui, le);
        if (ecart < 0) etat = "en-retard";
        else if (ecart <= preavisJours(t.jours)) etat = "bientot";
        phrases.push(ecart < 0 ? `en retard de ${-ecart} j` : ecart === 0 ? "aujourd'hui" : `dans ${ecart} j`);
      }
      if (t.heures) {
        heuresRestantes = Math.max(0, t.heures - (heuresDepuis.get(t.id) ?? 0));
        const e: EtatDEcheance = heuresRestantes <= 0 ? "en-retard" : heuresRestantes <= t.heures * 0.1 ? "bientot" : "a-jour";
        if (e === "en-retard" || (e === "bientot" && etat === "a-jour")) etat = e;
        phrases.push(heuresRestantes <= 0 ? "heures de marche atteintes" : `dans ${Math.round(heuresRestantes)} h de marche`);
      }
      return { tache: t, etat, le, heuresRestantes, phrase: phrases.join(" · ") };
    })
    .sort((a, b) => RANG[a.etat] - RANG[b.etat] || (a.le ?? "9999").localeCompare(b.le ?? "9999"));
}

const RANG: Record<EtatDEcheance, number> = { "en-retard": 0, bientot: 1, "a-jour": 2 };

// ════════════════════════════════════════════════════════════════════════════
// L'ÉTAT D'UNE MACHINE
// ════════════════════════════════════════════════════════════════════════════

export type EtatDeMachine = "en-panne" | "en-maintenance" | "arretee" | "a-entretenir" | "en-service";

export function panneEnCours(c: CarnetDeMaintenance): EvenementDeMaintenance | null {
  return [...c.journal].reverse().find((e) => e.type === "panne" && !e.fin) ?? null;
}

export function etatDeMachine(statut: string, c: CarnetDeMaintenance, ech: readonly Echeance[]): EtatDeMachine {
  if (statut === "Problem" || panneEnCours(c)) return "en-panne";
  if (statut === "Maintenance") return "en-maintenance";
  if (statut === "Off") return "arretee";
  if (ech.some((e) => e.etat === "en-retard")) return "a-entretenir";
  return "en-service";
}

// ════════════════════════════════════════════════════════════════════════════
// LES CHIFFRES : disponibilité, MTTR, MTBF
// ════════════════════════════════════════════════════════════════════════════

export interface Indicateurs {
  jours: number;
  pannes: number;
  /** Heures d'arrêt (pannes ET préventif) sur la période. */
  heuresDArret: number;
  heuresDePanne: number;
  /** Heures ouvertes de la période (horaires du poste × jours ouvrés). */
  heuresOuvertes: number;
  /** 1 − arrêts / heures ouvertes. */
  disponibilite: number | null;
  /** Temps moyen pour réparer, en heures. */
  mttr: number | null;
  /** Temps moyen de bon fonctionnement entre deux pannes, en heures. */
  mtbf: number | null;
}

/**
 * Les chiffres d'une machine sur les `jours` derniers jours.
 *
 * ⚠️  Une panne compte en heures OUVERTES seulement — une machine en panne le
 *     vendredi soir et réparée le lundi matin n'a pas perdu un week-end de
 *     production. Approximation : la panne compte au plus les heures du poste
 *     par jour ouvré qu'elle traverse.
 * ⚠️  Une panne en cours compte jusqu'à `maintenant`.
 */
export function indicateurs(
  c: CarnetDeMaintenance,
  heuresParJour: number,
  maintenant: Date,
  jours = 30,
): Indicateurs {
  const fin = maintenant.getTime();
  const debut = fin - jours * 86_400_000;
  const jourDebut = new Date(debut).toISOString().slice(0, 10);
  const jourFin = maintenant.toISOString().slice(0, 10);
  let ouvres = 0;
  for (let j = jourDebut; j < jourFin; j = ajouterJours(j, 1)) if (estOuvre(j)) ouvres += 1;
  const heuresOuvertes = ouvres * heuresParJour;

  const dureeOuverte = (e: EvenementDeMaintenance): number => {
    const a = Math.max(debut, Date.parse(e.debut));
    const b = Math.min(fin, e.fin ? Date.parse(e.fin) : fin);
    if (!(b > a)) return 0;
    const brute = (b - a) / 3_600_000;
    let ouvresTraverses = 0;
    for (let j = new Date(a).toISOString().slice(0, 10); j <= new Date(b).toISOString().slice(0, 10); j = ajouterJours(j, 1)) {
      if (estOuvre(j)) ouvresTraverses += 1;
    }
    return Math.min(brute, ouvresTraverses * heuresParJour);
  };

  const dansLaPeriode = c.journal.filter((e) => Date.parse(e.debut) < fin && (e.fin ? Date.parse(e.fin) : fin) > debut);
  const pannes = dansLaPeriode.filter((e) => e.type === "panne");
  const heuresDePanne = pannes.reduce((s, e) => s + dureeOuverte(e), 0);
  const heuresDArret = dansLaPeriode.reduce((s, e) => s + dureeOuverte(e), 0);
  const reparees = pannes.filter((e) => e.fin);
  return {
    jours,
    pannes: pannes.length,
    heuresDArret,
    heuresDePanne,
    heuresOuvertes,
    disponibilite: heuresOuvertes > 0 ? Math.max(0, 1 - heuresDArret / heuresOuvertes) : null,
    mttr: reparees.length > 0 ? reparees.reduce((s, e) => s + dureeOuverte(e), 0) / reparees.length : null,
    mtbf: pannes.length > 0 ? Math.max(0, heuresOuvertes - heuresDArret) / pannes.length : null,
  };
}

// ════════════════════════════════════════════════════════════════════════════
// LE LIEN AVEC LE PLANNING
// ════════════════════════════════════════════════════════════════════════════

/**
 * Les heures que la maintenance prend aux postes, pour le planning à capacité
 * finie : chaque tâche due dans l'horizon retire sa durée le jour où elle est
 * due — aujourd'hui (ou le prochain jour ouvré) si elle est déjà en retard.
 */
export function indisponibilitesDeMaintenance(
  postes: readonly { nom: string; carnet: CarnetDeMaintenance; heuresDepuis: ReadonlyMap<string, number> }[],
  aujourdhui: string,
  horizonJours = 42,
): Indisponibilite[] {
  const limite = ajouterJours(aujourdhui, horizonJours);
  const premierOuvre = ouvreAPartirDe(aujourdhui);
  const resultat: Indisponibilite[] = [];
  for (const p of postes) {
    for (const e of echeances(p.carnet.taches, p.heuresDepuis, aujourdhui)) {
      if (!(e.tache.dureeMinutes > 0)) continue;
      let jour: string | null = null;
      if (e.etat === "en-retard") jour = premierOuvre;
      else if (e.le && e.le <= limite) jour = ouvreAPartirDe(e.le);
      if (jour) resultat.push({ poste: p.nom, jour, heures: e.tache.dureeMinutes / 60, motif: `Maintenance : ${e.tache.libelle}` });
    }
  }
  return resultat;
}

// ════════════════════════════════════════════════════════════════════════════
// LES GESTES : ce qui s'écrit dans le carnet
// ════════════════════════════════════════════════════════════════════════════

export function declarerPanne(c: CarnetDeMaintenance, cause: string, remarque: string, par: string, maintenant: Date): CarnetDeMaintenance {
  if (panneEnCours(c)) return c;
  return {
    ...c,
    journal: [...c.journal, { id: nouvelId(), type: "panne", debut: maintenant.toISOString(), fin: null, cause, remarque, par }],
  };
}

export function remettreEnService(c: CarnetDeMaintenance, remarque: string, maintenant: Date): CarnetDeMaintenance {
  const enCours = panneEnCours(c);
  if (!enCours) return c;
  return {
    ...c,
    journal: c.journal.map((e) =>
      e.id === enCours.id
        ? { ...e, fin: maintenant.toISOString(), remarque: [e.remarque, remarque].filter(Boolean).join(" — ").slice(0, 1000) }
        : e,
    ),
  };
}

export function tacheFaite(
  c: CarnetDeMaintenance,
  tacheId: string,
  dureeMinutes: number,
  remarque: string,
  par: string,
  maintenant: Date,
): CarnetDeMaintenance {
  const t = c.taches.find((x) => x.id === tacheId);
  if (!t) return c;
  const fin = maintenant.getTime();
  const debut = new Date(fin - Math.max(0, dureeMinutes) * 60_000).toISOString();
  return {
    taches: c.taches.map((x) => (x.id === tacheId ? { ...x, derniereFois: maintenant.toISOString().slice(0, 10) } : x)),
    journal: [...c.journal, { id: nouvelId(), type: "preventif", tache: t.libelle, debut, fin: maintenant.toISOString(), cause: t.libelle, remarque, par }],
  };
}

/** Les tâches de départ proposées pour une machine d'usinage — à adapter, jamais posées sans geste. */
export const TACHES_TYPES: readonly Omit<TacheDeMaintenance, "id" | "derniereFois">[] = [
  { libelle: "Nettoyage et contrôle des niveaux", jours: 7, heures: null, dureeMinutes: 20 },
  { libelle: "Graissage des glissières", jours: null, heures: 100, dureeMinutes: 30 },
  { libelle: "Vidange du liquide de coupe", jours: 90, heures: null, dureeMinutes: 90 },
  { libelle: "Contrôle géométrique", jours: 365, heures: null, dureeMinutes: 240 },
];
