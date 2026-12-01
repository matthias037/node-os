/**
 * Les aléas de l'atelier et le rendement des machines (26/10/2026).
 *
 * « Commence par les aléas codifiés à la borne (attente matière, réglage,
 * panne) et le taux de rendement des machines » (Matthias), après la lecture
 * du modèle de données de TopSolid : ses tables « improductifs et aléas » sont
 * ce qui manquait le plus à notre atelier.
 *
 * ── L'aléa ──────────────────────────────────────────────────────────────────
 *
 * Une machine s'arrête alors qu'une fiche de travail est en cours : l'opérateur
 * le dit à la borne, avec UNE cause choisie sur une tuile, puis dit quand elle
 * repart. L'aléa appartient au POSTE (la machine), pas à la personne : un
 * collègue peut le refermer. Une seule période ouverte par poste.
 *
 * ── Le TRS (taux de rendement synthétique) ──────────────────────────────────
 *
 *   TRS = Disponibilité × Performance × Qualité
 *
 *   temps engagé        la machine a une fiche ouverte, OU un aléa en cours
 *                       (réunion des intervalles : deux opérateurs sur la même
 *                       fiche ne doublent pas le temps) ;
 *   temps de marche     engagé − aléas ;
 *   Disponibilité       marche / engagé ;
 *   Performance         pièces faites × temps unitaire prévu / marche ;
 *   Qualité             bonnes / (bonnes + rebutées).
 *
 * ⚠️  Le temps « engagé » est le temps POINTÉ, pas les heures d'ouverture. Une
 *     machine sans fiche ouverte n'est pas comptée en perte : c'est un manque
 *     de charge, pas un défaut de rendement (le TRS de la norme NF E60-182 fait
 *     de même). L'écran le dit.
 * ⚠️  Sans temps unitaire prévu (fiche sans `time_required`), la performance
 *     est INCONNUE et le TRS aussi : on ne l'invente pas à 100 %.
 * ⚠️  Une performance au-dessus de 100 % est gardée telle quelle dans le
 *     calcul brut et plafonnée pour le TRS : elle dit que le temps prévu est
 *     trop large, ce que l'écran signale au lieu de le cacher.
 */

export const CAUSES_D_ALEA = [
  { code: "attente_matiere", libelle: "Attente matière", couleur: "#f59e0b" },
  { code: "reglage", libelle: "Réglage", couleur: "#6366f1" },
  { code: "panne", libelle: "Panne", couleur: "#ef4444" },
  { code: "outil", libelle: "Attente outil", couleur: "#0ea5e9" },
  { code: "qualite", libelle: "Contrôle qualité", couleur: "#14b8a6" },
  { code: "consigne", libelle: "Attente plan ou consigne", couleur: "#a855f7" },
  { code: "autre", libelle: "Autre", couleur: "#64748b" },
] as const;

export type CauseDAlea = (typeof CAUSES_D_ALEA)[number]["code"];

const CODES = new Set<string>(CAUSES_D_ALEA.map((c) => c.code));

export function estCause(v: unknown): v is CauseDAlea {
  return typeof v === "string" && CODES.has(v);
}

export function libelleDeCause(code: string): string {
  return CAUSES_D_ALEA.find((c) => c.code === code)?.libelle ?? "Autre";
}

export function couleurDeCause(code: string): string {
  return CAUSES_D_ALEA.find((c) => c.code === code)?.couleur ?? "#64748b";
}

// ════════════════════════════════════════════════════════════════════════════
// LES INTERVALLES
// ════════════════════════════════════════════════════════════════════════════

/** Un intervalle en millisecondes, `fin` > `debut`. */
export interface Intervalle {
  debut: number;
  fin: number;
}

/** Réunit des intervalles qui se chevauchent ou se touchent. */
export function reunir(intervalles: readonly Intervalle[]): Intervalle[] {
  const tries = intervalles.filter((i) => i.fin > i.debut).sort((a, b) => a.debut - b.debut);
  const r: Intervalle[] = [];
  for (const i of tries) {
    const dernier = r[r.length - 1];
    if (dernier && i.debut <= dernier.fin) dernier.fin = Math.max(dernier.fin, i.fin);
    else r.push({ ...i });
  }
  return r;
}

export function duree(intervalles: readonly Intervalle[]): number {
  return reunir(intervalles).reduce((s, i) => s + (i.fin - i.debut), 0);
}

/** Coupe chaque intervalle à la période [debut, fin]. */
export function borner(intervalles: readonly Intervalle[], debut: number, fin: number): Intervalle[] {
  return intervalles
    .map((i) => ({ debut: Math.max(debut, i.debut), fin: Math.min(fin, i.fin) }))
    .filter((i) => i.fin > i.debut);
}

// ════════════════════════════════════════════════════════════════════════════
// LE CALCUL
// ════════════════════════════════════════════════════════════════════════════

/** Une ligne de temps pointée sur une fiche de travail. */
export interface TempsPointe {
  poste: string;
  fiche: string;
  debut: number;
  /** `null` : en cours, compté jusqu'à la fin de la période. */
  fin: number | null;
  /** Pièces bonnes déclarées en refermant la ligne. */
  bonnes: number;
}

export interface Alea {
  id: string;
  poste: string;
  fiche: string;
  cause: string;
  debut: number;
  /** `null` : en cours. */
  fin: number | null;
  par: string;
}

export interface FicheDeTravail {
  nom: string;
  poste: string;
  /** Minutes prévues pour UNE pièce, ou `null` si la fiche ne le dit pas. */
  minutesParPiece: number | null;
}

/** Minutes par pièce d'après une fiche ERPNext : `time_required` est pour toute la quantité. */
export function minutesParPieceDe(fiche: Record<string, unknown>): number | null {
  const quantite = Number(fiche.for_quantity);
  const minutes = Number(fiche.time_required);
  if (!(quantite > 0) || !(minutes > 0)) return null;
  return minutes / quantite;
}

export interface RendementDuPoste {
  poste: string;
  /** Heures. */
  engage: number;
  marche: number;
  arrets: number;
  bonnes: number;
  rebutees: number;
  /** 0–1, `null` si rien n'a été engagé. */
  disponibilite: number | null;
  /** Brute : peut dépasser 1 quand le temps prévu est trop large. */
  performance: number | null;
  qualite: number | null;
  /** 0–1, `null` si un facteur manque. */
  trs: number | null;
  /** Le temps prévu est trop large (performance > 110 %). */
  tempsPrevuTropLarge: boolean;
  /** Des pièces ont été faites sur une fiche sans temps prévu. */
  tempsPrevuManquant: boolean;
  /** Heures d'arrêt par cause, la plus lourde d'abord. */
  parCause: { cause: string; heures: number }[];
  /** L'aléa ouvert, s'il y en a un. */
  enCours: Alea | null;
}

export interface Rendement {
  postes: RendementDuPoste[];
  /** Tout l'atelier : TRS pondéré par le temps engagé. */
  atelier: Omit<RendementDuPoste, "poste" | "enCours">;
}

const H = 3_600_000;

/**
 * Le rendement de chaque poste sur la période [debut, fin].
 *
 * `rebutsParFiche` : les pièces rebutées déclarées à la borne (elles ne
 * vivent que chez nous, ERPNext ne les garde pas sur une fiche en cours).
 * Les pièces bonnes viennent des lignes de temps, et le temps prévu de chaque
 * pièce, BONNE OU REBUTÉE, compte pour la performance : la machine l'a usinée.
 */
export function calculerRendement(entree: {
  temps: readonly TempsPointe[];
  aleas: readonly Alea[];
  fiches: readonly FicheDeTravail[];
  rebutsParFiche: ReadonlyMap<string, number>;
  debut: number;
  fin: number;
}): Rendement {
  const { debut, fin } = entree;
  const fiches = new Map(entree.fiches.map((f) => [f.nom, f]));
  const postes = new Set<string>();
  for (const t of entree.temps) if (t.poste) postes.add(t.poste);
  for (const a of entree.aleas) if (a.poste) postes.add(a.poste);

  const resultat: RendementDuPoste[] = [];
  for (const poste of [...postes].sort((a, b) => a.localeCompare(b, "fr"))) {
    const temps = entree.temps.filter((t) => t.poste === poste);
    const aleas = entree.aleas.filter((a) => a.poste === poste);
    const intervallesTemps = borner(temps.map((t) => ({ debut: t.debut, fin: t.fin ?? fin })), debut, fin);
    const intervallesAleas = borner(aleas.map((a) => ({ debut: a.debut, fin: a.fin ?? fin })), debut, fin);

    const engage = duree([...intervallesTemps, ...intervallesAleas]);
    const arrets = duree(intervallesAleas);
    const marche = Math.max(0, engage - arrets);

    // Les pièces : bonnes des lignes refermées dans la période, rebuts des fiches touchées.
    let bonnes = 0;
    let minutesPrevues = 0;
    let manquant = false;
    const fichesTouchees = new Set<string>();
    for (const t of temps) {
      if (t.fin === null || t.fin < debut || t.fin > fin) continue;
      fichesTouchees.add(t.fiche);
      if (!(t.bonnes > 0)) continue;
      bonnes += t.bonnes;
      const m = fiches.get(t.fiche)?.minutesParPiece ?? null;
      if (m === null) manquant = true;
      else minutesPrevues += m * t.bonnes;
    }
    let rebutees = 0;
    for (const f of fichesTouchees) {
      const r = entree.rebutsParFiche.get(f) ?? 0;
      if (!(r > 0)) continue;
      rebutees += r;
      const m = fiches.get(f)?.minutesParPiece ?? null;
      if (m === null) manquant = true;
      else minutesPrevues += m * r;
    }

    const parCauseMs = new Map<string, Intervalle[]>();
    for (const a of aleas) {
      const l = parCauseMs.get(a.cause) ?? [];
      l.push(...borner([{ debut: a.debut, fin: a.fin ?? fin }], debut, fin));
      parCauseMs.set(a.cause, l);
    }

    const facteurs = facteursDe(engage, marche, bonnes, rebutees, minutesPrevues, manquant);
    resultat.push({
      poste,
      engage: engage / H,
      marche: marche / H,
      arrets: arrets / H,
      bonnes,
      rebutees,
      ...facteurs,
      tempsPrevuManquant: manquant,
      parCause: [...parCauseMs]
        .map(([cause, l]) => ({ cause, heures: duree(l) / H }))
        .filter((c) => c.heures > 0)
        .sort((a, b) => b.heures - a.heures),
      enCours: aleas.find((a) => a.fin === null) ?? null,
    });
  }

  return { postes: resultat, atelier: synthese(resultat) };
}

function facteursDe(engageMs: number, marcheMs: number, bonnes: number, rebutees: number, minutesPrevues: number, manquant: boolean) {
  const disponibilite = engageMs > 0 ? marcheMs / engageMs : null;
  const faites = bonnes + rebutees;
  const performance = marcheMs > 0 && faites > 0 && !manquant ? (minutesPrevues * 60_000) / marcheMs : null;
  const qualite = faites > 0 ? bonnes / faites : null;
  const trs =
    disponibilite !== null && performance !== null && qualite !== null
      ? disponibilite * Math.min(1, performance) * qualite
      : null;
  return { disponibilite, performance, qualite, trs, tempsPrevuTropLarge: performance !== null && performance > 1.1 };
}

/** L'atelier entier : chaque facteur pondéré par le temps engagé du poste qui le porte. */
function synthese(postes: readonly RendementDuPoste[]): Rendement["atelier"] {
  const somme = (f: (p: RendementDuPoste) => number) => postes.reduce((s, p) => s + f(p), 0);
  const pondere = (f: (p: RendementDuPoste) => number | null): number | null => {
    const avec = postes.filter((p) => f(p) !== null && p.engage > 0);
    const poids = avec.reduce((s, p) => s + p.engage, 0);
    return poids > 0 ? avec.reduce((s, p) => s + (f(p) as number) * p.engage, 0) / poids : null;
  };
  const parCause = new Map<string, number>();
  for (const p of postes) for (const c of p.parCause) parCause.set(c.cause, (parCause.get(c.cause) ?? 0) + c.heures);
  const performance = pondere((p) => p.performance);
  return {
    engage: somme((p) => p.engage),
    marche: somme((p) => p.marche),
    arrets: somme((p) => p.arrets),
    bonnes: somme((p) => p.bonnes),
    rebutees: somme((p) => p.rebutees),
    disponibilite: pondere((p) => p.disponibilite),
    performance,
    qualite: pondere((p) => p.qualite),
    trs: pondere((p) => p.trs),
    tempsPrevuTropLarge: performance !== null && performance > 1.1,
    tempsPrevuManquant: postes.some((p) => p.tempsPrevuManquant),
    parCause: [...parCause].map(([cause, heures]) => ({ cause, heures })).sort((a, b) => b.heures - a.heures),
  };
}

/** Le niveau d'un TRS, pour sa couleur : 85 % est la référence « de classe mondiale ». */
export function niveauDeTrs(trs: number | null): "inconnu" | "bon" | "moyen" | "faible" {
  if (trs === null) return "inconnu";
  if (trs >= 0.85) return "bon";
  if (trs >= 0.6) return "moyen";
  return "faible";
}

/** « 1 h 25 », « 40 min ». */
export function dureeLisible(heures: number): string {
  const minutes = Math.round(heures * 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
