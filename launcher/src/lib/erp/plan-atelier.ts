import type { OrdrePlanifie } from "@/lib/erp/gpao";

/**
 * Le PLAN de l'atelier en 3D (17/10/2026) — sans rendu : la pièce, ses murs,
 * ses zones, la place et la fiche de chaque machine, les liens entre elles.
 * Le dessin vit dans `components/erp/gpao/scene-atelier.ts`, la simulation
 * dans `lib/erp/simulation-atelier.ts`.
 *
 * « il faut pouvoir modifier la taille du sol, des murs, les machines donner
 * des noms, des fonctionnalités, faire des liens entre elles » (Matthias).
 *
 * ── Où il vit ───────────────────────────────────────────────────────────────
 *
 * Un document par entreprise dans `atelier_plans` (migration 086), écrit par
 * `PUT /api/erp/atelier-plan`. Les machines restent les postes de travail
 * d'ERPNext : le plan les place et les décrit, il n'en crée ni n'en renomme
 * aucune (renommer un poste toucherait chaque gamme et chaque ordre).
 *
 * ⚠️  Tout ce qui est lu est BORNÉ ici (`lirePlanDAtelier`) : le JSON vient du
 *     navigateur, un plan de 10 km ou de dix mille cloisons ne doit ni
 *     s'enregistrer ni geler l'écran de celui qui l'ouvre.
 */

export type Forme = "tour" | "centre" | "rectifieuse" | "controle" | "presse" | "scie" | "etabli" | "autre";

export const FORMES: { id: Forme; libelle: string }[] = [
  { id: "tour", libelle: "Tour" },
  { id: "centre", libelle: "Centre d'usinage" },
  { id: "rectifieuse", libelle: "Rectifieuse" },
  { id: "controle", libelle: "Contrôle" },
  { id: "presse", libelle: "Presse / plieuse" },
  { id: "scie", libelle: "Scie" },
  { id: "etabli", libelle: "Établi / poste manuel" },
  { id: "autre", libelle: "Autre" },
];

/** L'emprise au sol de chaque forme (largeur × profondeur, en mètres). */
export const EMPRISE: Record<Forme, { l: number; p: number }> = {
  tour: { l: 3.4, p: 1.6 },
  centre: { l: 2.6, p: 2.4 },
  rectifieuse: { l: 2.8, p: 1.8 },
  controle: { l: 2.0, p: 1.6 },
  presse: { l: 2.4, p: 1.8 },
  scie: { l: 2.6, p: 1.2 },
  etabli: { l: 2.0, p: 0.9 },
  autre: { l: 2.0, p: 1.6 },
};

const MOTS: [RegExp, Forme][] = [
  [/tour|d[ée]collet|lathe/i, "tour"],
  [/centre|fraiseu|5 ?axes|3 ?axes|cu\b|cnc|usinage/i, "centre"],
  [/rectif/i, "rectifieuse"],
  [/contr[ôo]le|m[ée]trolog|tridim|qualit/i, "controle"],
  [/presse|pli|poin[çc]on|d[ée]coup/i, "presse"],
  [/scie|tron[çc]on|d[ée]bit/i, "scie"],
  [/[ée]tabli|montage|assembl|[ée]bavur|manuel|emball/i, "etabli"],
];

/** La forme devinée au nom (ou au type) du poste — modifiable dans l'atelier. */
export function formeDevinee(nom: string, type = ""): Forme {
  for (const [motif, forme] of MOTS) if (motif.test(nom) || motif.test(type)) return forme;
  return "autre";
}

export interface PlaceDeMachine {
  /** Mètres, depuis le coin de l'atelier. */
  x: number;
  z: number;
  /** Degrés : 0, 90, 180 ou 270. */
  rot: number;
  forme: Forme;
}

/** La fiche d'une machine : sa place, et ce qu'on veut savoir d'elle d'un coup d'œil. */
export interface FicheMachine extends PlaceDeMachine {
  /** Le nom affiché (« Mazak QT 250 »…) ; vide = le nom du poste. */
  libelle: string;
  /** Ce qu'elle sait faire : « 5 axes », « Ø 300 max », « barre 65 »… */
  caracteristiques: string[];
  marque: string;
  modele: string;
  annee: number | null;
}

export type TypeDeLien = "flux" | "convoyeur" | "chariot" | "robot" | "pont";

export const TYPES_DE_LIEN: { id: TypeDeLien; libelle: string; couleur: string }[] = [
  { id: "flux", libelle: "Flux de pièces", couleur: "#0ea5e9" },
  { id: "convoyeur", libelle: "Convoyeur", couleur: "#22c55e" },
  { id: "chariot", libelle: "Chariot / transpalette", couleur: "#f59e0b" },
  { id: "robot", libelle: "Robot de chargement", couleur: "#a855f7" },
  { id: "pont", libelle: "Pont roulant", couleur: "#ef4444" },
];

export interface LienDeMachines {
  id: string;
  de: string;
  vers: string;
  type: TypeDeLien;
  /** Le temps de transport d'un bac, en minutes : il compte dans la simulation. */
  minutes: number;
}

export interface Cloison {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface Point {
  x: number;
  z: number;
}

export interface PlanDAtelier {
  /** Mètres. */
  largeur: number;
  profondeur: number;
  hauteurMurs: number;
  murs: { nord: boolean; sud: boolean; est: boolean; ouest: boolean };
  cloisons: Cloison[];
  zones: { stock: Point; expedition: Point; sousTraitance: Point };
  /** Par nom de poste de travail d'ERPNext. */
  machines: Record<string, FicheMachine>;
  liens: LienDeMachines[];
}

export const BORNES = {
  largeur: [6, 200],
  profondeur: [6, 200],
  hauteurMurs: [0, 12],
  cloisons: 100,
  liens: 300,
  machines: 300,
  caracteristiques: 12,
  minutes: [0, 24 * 60],
} as const;

/** Le temps de transport d'une machine à l'autre quand aucun lien n'est dessiné : la manutention d'un bac. */
export const TRANSPORT_PAR_DEFAUT_MIN = 5;

function borne(v: unknown, min: number, max: number, defaut: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return defaut;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function objet(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function nouvelId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function lireFiche(v: unknown, largeur: number, profondeur: number): FicheMachine | null {
  const o = objet(v);
  const x = Number(o.x);
  const z = Number(o.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const forme = FORMES.some((f) => f.id === o.forme) ? (o.forme as Forme) : "autre";
  const annee = Math.round(Number(o.annee));
  return {
    x: borne(x, 0, largeur + 20, 1),
    z: borne(z, 0, profondeur + 20, 1),
    rot: ((((Math.round(Number(o.rot) / 90) || 0) * 90) % 360) + 360) % 360,
    forme,
    libelle: texte(o.libelle, 60),
    caracteristiques: (Array.isArray(o.caracteristiques) ? o.caracteristiques : [])
      .map((c) => texte(c, 40))
      .filter(Boolean)
      .slice(0, BORNES.caracteristiques),
    marque: texte(o.marque, 40),
    modele: texte(o.modele, 40),
    annee: annee >= 1900 && annee <= 2100 ? annee : null,
  };
}

/**
 * Relit un plan venu de la base ou du navigateur. `null` s'il n'en est pas
 * un ; sinon un plan BORNÉ, dont chaque valeur absurde est ramenée à une
 * valeur sûre plutôt que refusée — un plan abîmé reste ouvrable.
 */
export function lirePlanDAtelier(v: unknown): PlanDAtelier | null {
  let brut = v;
  if (typeof v === "string") {
    try {
      brut = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return null;
  const o = brut as Record<string, unknown>;
  const largeur = borne(o.largeur, BORNES.largeur[0], BORNES.largeur[1], 20);
  const profondeur = borne(o.profondeur, BORNES.profondeur[0], BORNES.profondeur[1], 14);
  const murs = objet(o.murs);
  const zones = objet(o.zones);
  const point = (p: unknown, defaut: Point): Point => {
    const q = objet(p);
    return { x: borne(q.x, 0, largeur, defaut.x), z: borne(q.z, 0, profondeur, defaut.z) };
  };
  const machines: Record<string, FicheMachine> = {};
  for (const [nom, fiche] of Object.entries(objet(o.machines)).slice(0, BORNES.machines)) {
    const f = lireFiche(fiche, largeur, profondeur);
    if (f && nom.trim()) machines[nom.trim().slice(0, 140)] = f;
  }
  const cloisons = (Array.isArray(o.cloisons) ? o.cloisons : []).slice(0, BORNES.cloisons).map((c) => {
    const q = objet(c);
    return {
      id: texte(q.id, 20) || nouvelId(),
      x1: borne(q.x1, 0, largeur, 0),
      z1: borne(q.z1, 0, profondeur, 0),
      x2: borne(q.x2, 0, largeur, 1),
      z2: borne(q.z2, 0, profondeur, 1),
    };
  });
  const liens = (Array.isArray(o.liens) ? o.liens : [])
    .slice(0, BORNES.liens)
    .map((l) => {
      const q = objet(l);
      const type = TYPES_DE_LIEN.some((t) => t.id === q.type) ? (q.type as TypeDeLien) : "flux";
      return {
        id: texte(q.id, 20) || nouvelId(),
        de: texte(q.de, 140),
        vers: texte(q.vers, 140),
        type,
        minutes: borne(q.minutes, BORNES.minutes[0], BORNES.minutes[1], TRANSPORT_PAR_DEFAUT_MIN),
      };
    })
    .filter((l) => l.de && l.vers && l.de !== l.vers);
  return {
    largeur,
    profondeur,
    hauteurMurs: borne(o.hauteurMurs, BORNES.hauteurMurs[0], BORNES.hauteurMurs[1], 3),
    murs: {
      nord: murs.nord !== false,
      sud: murs.sud === true,
      est: murs.est === true,
      ouest: murs.ouest !== false,
    },
    cloisons,
    zones: {
      stock: point(zones.stock, { x: 1.4, z: profondeur - 1.2 }),
      expedition: point(zones.expedition, { x: largeur - 1.4, z: profondeur - 1.2 }),
      sousTraitance: point(zones.sousTraitance, { x: largeur - 1.4, z: 1.4 }),
    },
    machines,
    liens,
  };
}

export function ecrirePlanDAtelier(p: PlanDAtelier): string {
  return JSON.stringify({ v: 2, ...p });
}

/** La place posée par la première version (champ maison `nodeos_plan` du poste, 17/10/2026 matin). */
export function lirePlace(valeur: unknown): PlaceDeMachine | null {
  if (typeof valeur !== "string" || !valeur.trim()) return null;
  try {
    const o = JSON.parse(valeur) as Record<string, unknown>;
    if (!o || typeof o !== "object") return null;
    const x = Number(o.x);
    const z = Number(o.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    return {
      x: Math.round(x * 10) / 10,
      z: Math.round(z * 10) / 10,
      rot: ((((Math.round(Number(o.rot) / 90) || 0) * 90) % 360) + 360) % 360,
      forme: FORMES.some((f) => f.id === o.forme) ? (o.forme as Forme) : "autre",
    };
  } catch {
    return null;
  }
}

/**
 * Le plan à montrer : celui enregistré, complété des machines qu'il ne
 * connaît pas encore (un poste créé depuis) — rangées en grille, 5 m d'axe en
 * axe, autour de celles déjà posées. Sans plan enregistré, la pièce prend la
 * taille de ses machines, 3 m de marge, 12 × 10 m au moins.
 *
 * Les machines d'un plan qui ne sont plus des postes (supprimés dans l'ERP)
 * sont retirées : le plan ne garde pas de fantômes.
 */
export function planComplet(
  stocke: PlanDAtelier | null,
  postes: readonly { nom: string; type?: string; ancienne?: PlaceDeMachine | null }[],
): PlanDAtelier {
  const base = stocke ?? lirePlanDAtelier({ largeur: 12, profondeur: 10 })!;
  const machines: Record<string, FicheMachine> = {};
  for (const p of postes) {
    const f = base.machines[p.nom];
    if (f) machines[p.nom] = f;
    else if (p.ancienne) machines[p.nom] = { ...p.ancienne, libelle: "", caracteristiques: [], marque: "", modele: "", annee: null };
  }
  const prises = Object.values(machines);
  let i = 0;
  for (const p of postes) {
    if (machines[p.nom]) continue;
    let x = 0;
    let z = 0;
    for (;;) {
      x = 3 + (i % 4) * 5;
      z = 3 + Math.floor(i / 4) * 5;
      i += 1;
      if (!prises.some((q) => Math.abs(q.x - x) < 2.5 && Math.abs(q.z - z) < 2.5)) break;
    }
    const fiche: FicheMachine = { x, z, rot: 0, forme: formeDevinee(p.nom, p.type), libelle: "", caracteristiques: [], marque: "", modele: "", annee: null };
    prises.push(fiche);
    machines[p.nom] = fiche;
  }
  const noms = new Set(postes.map((p) => p.nom));
  const plan: PlanDAtelier = { ...base, machines, liens: base.liens.filter((l) => noms.has(l.de) && noms.has(l.vers)) };
  if (!stocke) {
    let largeur = 12;
    let profondeur = 10;
    for (const m of Object.values(machines)) {
      largeur = Math.max(largeur, Math.ceil(m.x + 3));
      profondeur = Math.max(profondeur, Math.ceil(m.z + 3));
    }
    return lirePlanDAtelier({ ...plan, largeur, profondeur, zones: undefined })!;
  }
  return plan;
}

/** Le nom à afficher d'une machine. */
export function nomAffiche(plan: PlanDAtelier, poste: string): string {
  return plan.machines[poste]?.libelle || poste;
}

/** Le temps de transport d'une machine à la suivante : celui du lien dessiné (dans un sens ou l'autre), sinon la manutention. */
export function minutesDeTransport(plan: PlanDAtelier, de: string, vers: string): number {
  const l = plan.liens.find((x) => (x.de === de && x.vers === vers) || (x.de === vers && x.vers === de));
  return l ? l.minutes : TRANSPORT_PAR_DEFAUT_MIN;
}

/**
 * Les flux que les GAMMES dessinent : pour chaque paire de postes qui se
 * suivent dans un ordre ouvert, combien d'ordres et d'heures y passent. C'est
 * la carte réelle des déplacements de pièces — ce qu'un plan d'implantation
 * doit raccourcir.
 */
export function fluxDesGammes(ordres: readonly OrdrePlanifie[]): { de: string; vers: string; ordres: number; pieces: number }[] {
  const flux = new Map<string, { de: string; vers: string; ordres: number; pieces: number }>();
  for (const o of ordres) {
    const ops = o.operations.filter((op) => op.minutesRestantes > 0 && op.poste);
    for (let i = 1; i < ops.length; i += 1) {
      const de = ops[i - 1].poste;
      const vers = ops[i].poste;
      if (de === vers) continue;
      const cle = `${de}\u0000${vers}`;
      const f = flux.get(cle) ?? { de, vers, ordres: 0, pieces: 0 };
      f.ordres += 1;
      f.pieces += Math.max(0, o.quantite - o.produit);
      flux.set(cle, f);
    }
  }
  return [...flux.values()].sort((a, b) => b.ordres - a.ordres);
}
