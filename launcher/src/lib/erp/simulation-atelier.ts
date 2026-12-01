import { HEURES_PAR_JOUR_PAR_DEFAUT, ajouterJours, estOuvert, estOuvre, type OrdrePlanifie, type Poste, type Retard } from "@/lib/erp/gpao";
import { cleDePriorite, type Indisponibilite } from "@/lib/erp/ordonnancement";

/**
 * La SIMULATION de l'atelier (17/10/2026) — « une vraie simulation comme un
 * jeu, mais avec des données de la vraie vie » (Matthias).
 *
 * Une horloge qui avance par quart d'heure sur les jours ouvrés à venir. À
 * chaque pas, chaque machine (chaque PLACE d'une machine) :
 *
 *   • travaille si elle est ouverte (ses heures du jour, plus les heures
 *     supplémentaires du scénario), qu'elle n'est ni en panne ni en
 *     maintenance, et qu'un ordre attend devant elle ;
 *   • prend l'ordre le plus prioritaire de sa file — la même priorité que le
 *     planning (`cleDePriorite`) : en cours, puis début prévu, puis promis ;
 *   • tombe en panne, si les aléas sont activés, au rythme de SON MTBF relevé
 *     dans son carnet de maintenance, et repart après un temps de réparation
 *     tiré autour de SON MTTR. Une machine sans panne relevée ne tombe pas :
 *     on n'invente pas de fragilité ;
 *   • s'arrête pour la maintenance PRÉVUE (entretiens dus, durée du carnet).
 *
 * Un ordre fini sur une machine voyage vers la suivante de sa gamme : le temps
 * du lien dessiné dans le plan, sinon la manutention (5 min). Une opération
 * sous-traitée part le temps du délai du sous-traitant.
 *
 * ── Les données de la vraie vie ─────────────────────────────────────────────
 *
 * Les ordres ouverts et leurs opérations restantes (au prorata des pièces
 * faites, réglage compris tant qu'il n'est pas fait), les horaires et places
 * des postes, l'état de chaque machine (une panne en cours la garde arrêtée),
 * les entretiens dus, MTBF et MTTR mesurés sur 30 jours. Le hasard est GRAINÉ :
 * la même graine rejoue la même histoire ; « Rejouer » en tire une autre.
 *
 * ── Ce que ce n'est pas ─────────────────────────────────────────────────────
 *
 * Pas les opérateurs (une machine ouverte a toujours quelqu'un), pas les
 * ruptures de matière, pas les rebuts. Le dire à l'écran.
 */

/** Le pas de l'horloge, en heures : un quart d'heure. */
export const PAS = 0.25;
export const DEBUT_DE_JOURNEE = 8;

export type Activite = "reglage" | "production" | "sous-traitance" | "transport";

export interface Passage {
  ordre: string;
  operation: string;
  poste: string;
  /** Pour un transport : la machine de départ. */
  depuis?: string;
  place: number;
  debut: number;
  fin: number;
  activite: Activite;
}

export interface ArretMachine {
  poste: string;
  place: number;
  debut: number;
  fin: number;
  type: "panne" | "maintenance";
  motif: string;
}

export interface Fiabilite {
  /** Heures de marche entre deux pannes ; `null` = aucune panne relevée. */
  mtbf: number | null;
  /** Heures de réparation. */
  mttr: number | null;
}

export interface Scenario {
  /** Pannes aléatoires selon le MTBF et le MTTR réels. */
  aleas: boolean;
  graine: number;
  /** Heures supplémentaires par jour, par poste. */
  heuresSup: Record<string, number>;
  /** Places ajoutées à un poste (« une machine de plus »). */
  placesEnPlus: Record<string, number>;
}

export const SCENARIO_DE_REFERENCE: Scenario = { aleas: false, graine: 1, heuresSup: {}, placesEnPlus: {} };

export interface EntreeSimulation {
  ordres: readonly OrdrePlanifie[];
  postes: ReadonlyMap<string, Poste>;
  aujourdhui: string;
  horizonJours: number;
  /** Minutes de transport d'un poste à l'autre. */
  transport: (de: string, vers: string) => number;
  /** Maintenance prévue (entretiens dus) : des heures retirées un jour donné. */
  maintenances: readonly Indisponibilite[];
  /** Postes en panne au départ (panne déclarée, non réparée). */
  enPanne: ReadonlySet<string>;
  fiabilite: ReadonlyMap<string, Fiabilite>;
  scenario: Scenario;
}

export interface ResultatOrdre {
  ordre: string;
  /** Instant de fin, ou `null` s'il n'est pas fini dans l'horizon. */
  fin: number | null;
  /** Le jour ouvré de fin. */
  jourDeFin: string | null;
  retard: Retard;
}

export interface Simulation {
  jours: string[];
  passages: Passage[];
  arrets: ArretMachine[];
  parOrdre: Map<string, Passage[]>;
  resultats: Map<string, ResultatOrdre>;
  /** Heures travaillées / heures ouvertes, par poste, sur l'horizon. */
  utilisation: Map<string, { travaillees: number; ouvertes: number; enPanne: number }>;
  /** Ce qui s'est passé, pour le fil de la partie. */
  journal: { t: number; texte: string; ton: "info" | "alerte" | "succes" }[];
  fin: number;
}

/** Un hasard reproductible (mulberry32). */
export function hasard(graine: number): () => number {
  let a = graine >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function instant(jours: readonly string[], jour: string, heure: number): number {
  const k = jours.indexOf(jour);
  return (k < 0 ? jours.length : k) * 24 + DEBUT_DE_JOURNEE + heure;
}

export function jourEtHeure(jours: readonly string[], t: number): { jour: string; heure: number } {
  const k = Math.max(0, Math.min(jours.length - 1, Math.floor(t / 24)));
  return { jour: jours[k] ?? "", heure: t - k * 24 };
}

interface Travail {
  ordre: OrdrePlanifie;
  /** Index de l'opération en cours dans `ops`. */
  etape: number;
  ops: { operation: string; poste: string; heures: number; fixe: boolean }[];
  /** Instant à partir duquel il est devant la machine de son étape. */
  pret: number;
  fini: number | null;
  cle: string;
}

interface Place {
  poste: string;
  numero: number;
  travail: Travail | null;
  reste: number;
  debutSegment: number;
  /** Instant de fin de la panne en cours. */
  enPanneJusqua: number;
  /** Heures de marche restant avant la prochaine panne (tirée). */
  avantPanne: number;
}

const RANG: Record<Retard, number> = { "en-retard": 0, "a-risque": 1, "sans-date": 2, "a-l-heure": 3, termine: 4 };
export { RANG as RANG_DES_RETARDS };

export function simuler(e: EntreeSimulation): Simulation {
  const alea = hasard(e.scenario.graine);
  const jours: string[] = [];
  for (let j = e.aujourdhui; jours.length < e.horizonJours; j = ajouterJours(j, 1)) if (estOuvre(j)) jours.push(j);
  const finHorizon = jours.length * 24;

  const tirerPanne = (f: Fiabilite | undefined): number => (e.scenario.aleas && f?.mtbf ? -Math.log(1 - alea()) * f.mtbf : Infinity);
  const tirerReparation = (f: Fiabilite | undefined): number => {
    const m = f?.mttr ?? 2;
    // Autour du MTTR mesuré : de la moitié au double.
    return Math.max(PAS, m * (0.5 + alea() * 1.5));
  };

  // Les places de chaque poste.
  const places: Place[] = [];
  const parPoste = new Map<string, Place[]>();
  const nomsDePostes = new Set<string>([...e.postes.keys()]);
  for (const o of e.ordres) for (const op of o.operations) if (op.poste) nomsDePostes.add(op.poste);
  for (const nom of nomsDePostes) {
    const p = e.postes.get(nom);
    if (p?.sousTraite) continue;
    const n = Math.max(1, (p?.enParallele ?? 1) + Math.max(0, Math.round(e.scenario.placesEnPlus[nom] ?? 0)));
    const liste: Place[] = [];
    for (let i = 0; i < n; i += 1) {
      const pl: Place = { poste: nom, numero: i, travail: null, reste: 0, debutSegment: 0, enPanneJusqua: -1, avantPanne: tirerPanne(e.fiabilite.get(nom)) };
      liste.push(pl);
      places.push(pl);
    }
    parPoste.set(nom, liste);
  }

  const passages: Passage[] = [];
  const arrets: ArretMachine[] = [];
  const journal: Simulation["journal"] = [];
  const utilisation = new Map<string, { travaillees: number; ouvertes: number; enPanne: number }>();
  for (const nom of parPoste.keys()) utilisation.set(nom, { travaillees: 0, ouvertes: 0, enPanne: 0 });

  // Une panne en cours au départ : la machine (sa première place) reste
  // arrêtée le temps d'une réparation moyenne, comptée dès l'ouverture.
  for (const nom of e.enPanne) {
    const pl = parPoste.get(nom)?.[0];
    if (!pl) continue;
    const duree = e.fiabilite.get(nom)?.mttr ?? (e.postes.get(nom)?.heuresParJour ?? HEURES_PAR_JOUR_PAR_DEFAUT);
    pl.enPanneJusqua = DEBUT_DE_JOURNEE + duree;
    arrets.push({ poste: nom, place: 0, debut: DEBUT_DE_JOURNEE, fin: pl.enPanneJusqua, type: "panne", motif: "Panne déclarée, en cours de réparation" });
    journal.push({ t: DEBUT_DE_JOURNEE, texte: `${nom} est en panne au départ : remise en service estimée dans ${Math.round(duree * 10) / 10} h.`, ton: "alerte" });
  }

  // La maintenance prévue : la première place du poste, le jour dit, en début de journée.
  const maintenances = new Map<string, { debut: number; fin: number; motif: string }[]>();
  for (const m of e.maintenances) {
    if (!jours.includes(m.jour)) continue;
    const debut = instant(jours, m.jour, 0);
    const liste = maintenances.get(m.poste) ?? [];
    const dejaLeJour = liste.filter((x) => x.debut >= debut && x.debut < debut + 24).reduce((s, x) => s + (x.fin - x.debut), 0);
    liste.push({ debut: debut + dejaLeJour, fin: debut + dejaLeJour + m.heures, motif: m.motif });
    maintenances.set(m.poste, liste);
    arrets.push({ poste: m.poste, place: 0, debut: debut + dejaLeJour, fin: debut + dejaLeJour + m.heures, type: "maintenance", motif: m.motif });
  }

  // Les travaux : les ordres ouverts, leurs opérations restantes.
  const travaux: Travail[] = e.ordres
    .filter(estOuvert)
    .map((o) => {
      const ops = o.operations.filter((op) => op.minutesRestantes > 0).map((op) => ({ operation: op.operation, poste: op.poste, heures: op.minutesRestantes / 60, fixe: op.fixe }));
      const debut = o.debut && o.debut > e.aujourdhui ? o.debut : e.aujourdhui;
      const k = jours.findIndex((j) => j >= debut);
      return { ordre: o, etape: 0, ops, pret: k < 0 ? Infinity : k * 24 + DEBUT_DE_JOURNEE, fini: ops.length === 0 ? 0 : null, cle: cleDePriorite(o, e.aujourdhui) };
    });

  const ouvert = (pl: Place, t: number): boolean => {
    const k = Math.floor(t / 24);
    if (k >= jours.length) return false;
    const h = t - k * 24;
    const p = e.postes.get(pl.poste);
    const heures = (p?.heuresParJour ?? HEURES_PAR_JOUR_PAR_DEFAUT) + Math.max(0, e.scenario.heuresSup[pl.poste] ?? 0);
    return h >= DEBUT_DE_JOURNEE - 1e-9 && h < DEBUT_DE_JOURNEE + heures - 1e-9;
  };
  const enMaintenance = (pl: Place, t: number): string | null => {
    if (pl.numero !== 0) return null;
    const m = (maintenances.get(pl.poste) ?? []).find((x) => t >= x.debut - 1e-9 && t < x.fin - 1e-9);
    return m ? m.motif : null;
  };

  const fermerSegment = (pl: Place, t: number) => {
    if (!pl.travail || t <= pl.debutSegment + 1e-9) return;
    const op = pl.travail.ops[pl.travail.etape];
    passages.push({ ordre: pl.travail.ordre.nom, operation: op.operation, poste: pl.poste, place: pl.numero, debut: pl.debutSegment, fin: t, activite: op.fixe ? "reglage" : "production" });
  };

  // Faire avancer un travail vers son étape suivante (transport, sous-traitance) ou la fin.
  const avancer = (w: Travail, t: number) => {
    const precedent = w.ops[w.etape];
    w.etape += 1;
    while (w.etape < w.ops.length && e.postes.get(w.ops[w.etape].poste)?.sousTraite) {
      // Sous-traitance : le délai en jours ouvrés, retour à l'ouverture.
      const st = e.postes.get(w.ops[w.etape].poste)!;
      const k = Math.floor(t / 24);
      const retourK = k + Math.max(1, st.delaiJours);
      const retour = retourK * 24 + DEBUT_DE_JOURNEE;
      passages.push({ ordre: w.ordre.nom, operation: w.ops[w.etape].operation, poste: w.ops[w.etape].poste, place: 0, debut: t, fin: retour, activite: "sous-traitance" });
      t = retour;
      w.etape += 1;
    }
    if (w.etape >= w.ops.length) {
      w.fini = t;
      return;
    }
    const suivant = w.ops[w.etape];
    const minutes = precedent ? e.transport(precedent.poste, suivant.poste) : 0;
    const arrivee = t + minutes / 60;
    if (minutes > 0 && precedent && precedent.poste !== suivant.poste) {
      passages.push({ ordre: w.ordre.nom, operation: suivant.operation, poste: suivant.poste, depuis: precedent.poste, place: 0, debut: t, fin: arrivee, activite: "transport" });
    }
    w.pret = arrivee;
  };

  // Les travaux dont la PREMIÈRE opération est sous-traitée partent tout de suite.
  for (const w of travaux) {
    if (w.fini === null && w.ops.length > 0 && e.postes.get(w.ops[0].poste)?.sousTraite && Number.isFinite(w.pret)) {
      w.etape = -1;
      avancer(w, w.pret);
    }
  }

  const occupes = new Set<Travail>();
  for (let t = DEBUT_DE_JOURNEE; t < finHorizon; t += PAS) {
    for (const pl of places) {
      const f = e.fiabilite.get(pl.poste);
      const u = utilisation.get(pl.poste)!;
      const estOuverte = ouvert(pl, t);
      if (estOuverte) u.ouvertes += PAS;
      const panne = t < pl.enPanneJusqua - 1e-9;
      if (panne) {
        if (estOuverte) u.enPanne += PAS;
        continue;
      }
      if (!estOuverte) {
        // Fin de journée : le segment en cours se ferme, il reprendra demain.
        if (pl.travail) {
          fermerSegment(pl, t);
          pl.debutSegment = Infinity;
        }
        continue;
      }
      const motif = enMaintenance(pl, t);
      if (motif) {
        if (pl.travail) {
          fermerSegment(pl, t);
          pl.debutSegment = Infinity;
        }
        continue;
      }
      // Prendre un travail.
      if (!pl.travail) {
        const candidats = travaux.filter((w) => w.fini === null && w.etape >= 0 && w.etape < w.ops.length && w.ops[w.etape].poste === pl.poste && w.pret <= t + 1e-9 && !occupes.has(w));
        if (candidats.length === 0) continue;
        candidats.sort((a, b) => a.cle.localeCompare(b.cle));
        const w = candidats[0];
        pl.travail = w;
        occupes.add(w);
        pl.reste = w.ops[w.etape].heures;
        pl.debutSegment = t;
      } else if (!Number.isFinite(pl.debutSegment)) {
        pl.debutSegment = t;
      }
      // Travailler un pas.
      const pris = Math.min(PAS, pl.reste);
      pl.reste -= pris;
      u.travaillees += pris;
      pl.avantPanne -= pris;
      if (pl.reste <= 1e-9) {
        const w = pl.travail!;
        const finOp = t + pris;
        fermerSegment(pl, finOp);
        pl.travail = null;
        occupes.delete(w);
        avancer(w, finOp);
        if (w.fini !== null) {
          const fin = w.fini;
          const jour = jours[Math.min(jours.length - 1, Math.floor(fin / 24))];
          const retard = w.ordre.livraison && jour > w.ordre.livraison;
          journal.push({ t: fin, texte: `${w.ordre.nom} (${w.ordre.designation}) est fini${retard ? ` — en retard sur le ${w.ordre.livraison}` : ""}.`, ton: retard ? "alerte" : "succes" });
        }
      }
      // La panne tombe.
      if (pl.avantPanne <= 0) {
        const duree = tirerReparation(f);
        if (pl.travail) {
          fermerSegment(pl, t + PAS);
          pl.debutSegment = Infinity;
        }
        pl.enPanneJusqua = t + PAS + duree;
        pl.avantPanne = tirerPanne(f);
        arrets.push({ poste: pl.poste, place: pl.numero, debut: t + PAS, fin: pl.enPanneJusqua, type: "panne", motif: "Panne aléatoire (MTBF réel)" });
        journal.push({ t: t + PAS, texte: `Panne sur ${pl.poste}${pl.travail ? ` pendant ${pl.travail.ordre.nom}` : ""} : ${Math.round(duree * 10) / 10} h de réparation.`, ton: "alerte" });
      }
    }
  }
  // Ce qui tourne encore à la fin de l'horizon.
  for (const pl of places) if (pl.travail && Number.isFinite(pl.debutSegment)) fermerSegment(pl, finHorizon);

  passages.sort((a, b) => a.debut - b.debut);
  const parOrdre = new Map<string, Passage[]>();
  for (const p of passages) parOrdre.set(p.ordre, [...(parOrdre.get(p.ordre) ?? []), p]);

  const resultats = new Map<string, ResultatOrdre>();
  for (const w of travaux) {
    const fin = w.fini;
    const jourDeFin = fin === null ? null : jours[Math.min(jours.length - 1, Math.floor(fin / 24))] ?? null;
    let retard: Retard = "sans-date";
    if (w.ordre.livraison) {
      if (jourDeFin === null) retard = jours[jours.length - 1] >= w.ordre.livraison ? "en-retard" : "sans-date";
      else if (jourDeFin > w.ordre.livraison) retard = "en-retard";
      else retard = jourDeFin === w.ordre.livraison ? "a-risque" : "a-l-heure";
    } else if (jourDeFin) retard = "a-l-heure";
    resultats.set(w.ordre.nom, { ordre: w.ordre.nom, fin, jourDeFin, retard });
  }
  journal.sort((a, b) => a.t - b.t);
  const fin = passages.reduce((m, p) => Math.max(m, p.fin), DEBUT_DE_JOURNEE);
  return { jours, passages, arrets, parOrdre, resultats, utilisation, journal, fin };
}

export type OuEst =
  | { etat: "a-venir" }
  | { etat: "sur-machine"; poste: string; operation: string; avancement: number; place: number; activite: Activite }
  | { etat: "en-transport"; depuis: string; vers: string; avancement: number }
  | { etat: "en-attente"; poste: string; operation: string }
  | { etat: "sous-traitance"; poste: string; operation: string }
  | { etat: "fini" };

/** Où est un ordre à l'instant `t`. */
export function ouEst(passages: readonly Passage[], t: number, fini: number | null): OuEst {
  if (passages.length === 0) return fini !== null && t >= fini ? { etat: "fini" } : { etat: "a-venir" };
  if (t < passages[0].debut) return { etat: "a-venir" };
  for (let i = 0; i < passages.length; i += 1) {
    const p = passages[i];
    if (t >= p.debut && t < p.fin) {
      const avancement = (t - p.debut) / Math.max(1e-9, p.fin - p.debut);
      if (p.activite === "transport") return { etat: "en-transport", depuis: p.depuis ?? p.poste, vers: p.poste, avancement };
      if (p.activite === "sous-traitance") return { etat: "sous-traitance", poste: p.poste, operation: p.operation };
      return { etat: "sur-machine", poste: p.poste, operation: p.operation, avancement, place: p.place, activite: p.activite };
    }
  }
  if (fini !== null && t >= fini) return { etat: "fini" };
  // Entre deux passages : devant la machine du passage suivant (ou de la reprise).
  const suivant = passages.find((p) => p.debut > t);
  const dernier = [...passages].reverse().find((p) => p.fin <= t);
  const ref = suivant ?? dernier!;
  if (ref.activite === "transport") return { etat: "en-attente", poste: dernier?.poste ?? ref.poste, operation: ref.operation };
  return { etat: "en-attente", poste: ref.poste, operation: ref.operation };
}

/** Ce que la machine fait à l'instant `t`. */
export function etatDeLaPlace(
  sim: Simulation,
  poste: string,
  t: number,
): { etat: "production" | "reglage" | "panne" | "maintenance" | "attente" | "libre" | "fermee"; ordre?: string; motif?: string } {
  const arret = sim.arrets.find((a) => a.poste === poste && t >= a.debut && t < a.fin);
  if (arret) return { etat: arret.type, motif: arret.motif };
  const p = sim.passages.find((x) => x.poste === poste && (x.activite === "production" || x.activite === "reglage") && t >= x.debut && t < x.fin);
  if (p) return { etat: p.activite === "reglage" ? "reglage" : "production", ordre: p.ordre };
  const h = t % 24;
  if (h < DEBUT_DE_JOURNEE || h > 20) return { etat: "fermee" };
  return { etat: "libre" };
}

/** La comparaison de deux scénarios : ce qu'un « et si » change. */
export function comparer(reference: Simulation, essai: Simulation): {
  retardsAvant: number;
  retardsApres: number;
  finisAvant: number;
  finisApres: number;
  changes: { ordre: string; avant: Retard; apres: Retard }[];
} {
  const compte = (s: Simulation, pred: (r: ResultatOrdre) => boolean) => [...s.resultats.values()].filter(pred).length;
  const changes: { ordre: string; avant: Retard; apres: Retard }[] = [];
  for (const [nom, r] of reference.resultats) {
    const e = essai.resultats.get(nom);
    if (e && e.retard !== r.retard) changes.push({ ordre: nom, avant: r.retard, apres: e.retard });
  }
  return {
    retardsAvant: compte(reference, (r) => r.retard === "en-retard"),
    retardsApres: compte(essai, (r) => r.retard === "en-retard"),
    finisAvant: compte(reference, (r) => r.fin !== null),
    finisApres: compte(essai, (r) => r.fin !== null),
    changes: changes.sort((a, b) => RANG[a.avant] - RANG[b.avant]),
  };
}
