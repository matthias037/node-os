/**
 * Les ronds de la carte : quels points se rassemblent, où se pose leur rond, et
 * ce qu'il montre — hors de tout composant, pour être éprouvé sans navigateur.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE (12/10/2026, le jour même de la première carte)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La première carte regroupait par une grille posée sur le monde
 * (`regrouper`, dans `mercator.ts`). Deux points de part et d'autre d'un trait
 * de la grille donnaient deux ronds — souvent l'un sur l'autre : illisible,
 * et impossible à toucher du doigt. Ici la grille n'est que le premier temps :
 * les ronds trop proches sont ensuite fondus.
 *
 * Tout reste déterministe, et ne dépend que du zoom : ni de l'ordre des points,
 * ni de l'endroit que l'on regarde. Un rond ne change donc pas quand on fait
 * glisser la carte — seulement quand on change de niveau.
 */

import { ZOOM_MAX, bornerZoom, versPixel, versPosition, type Groupe, type Position } from "@/lib/carte/mercator";

export interface Rond<T> extends Groupe<T> {
  /** Ce qui le distingue des autres à ce niveau, et ne change pas quand la carte glisse. */
  cle: string;
}

/** Le côté d'une case de la grille, en pixels : à peu près la place d'un rond. */
const PAS = 56;
/** En deçà de cet écart entre leurs centres, deux ronds se recouvrent : ils sont fondus. */
const ECART = 46;
/**
 * Les mêmes, au DERNIER niveau : il n'y a plus de zoom pour séparer deux
 * points. Ne restent ensemble que ceux qui se recouvrent vraiment — la même
 * case de seize pixels, ou moins de quatorze pixels d'écart : trois mètres, la
 * même porte.
 */
const PAS_DE_PRES = 16;
const ECART_DE_PRES = 14;

/**
 * Le niveau auquel on regroupe, pour un zoom qui varie en continu.
 *
 * ⚠️  L'ENTIER DU DESSOUS, pas le plus proche. Regroupés au niveau 9 et montrés
 *     au zoom 9,9, les ronds sont deux fois plus écartés qu'il ne faut — ce qui
 *     se lit très bien. Regroupés au niveau 10 et montrés au zoom 9,5, ils
 *     seraient 1,4 fois trop serrés, donc les uns sur les autres.
 */
export function niveauDeRegroupement(zoom: number): number {
  if (!Number.isFinite(zoom)) return 0;
  return Math.min(ZOOM_MAX, Math.max(0, Math.floor(zoom + 1e-9)));
}

/** Autant de passes de fusion, au plus : en pratique deux suffisent. */
const PASSES = 8;

/** Des points déjà réunis : la SOMME de leurs places, pour en tirer le barycentre. */
interface Amas<T> {
  /** La case de la grille où il est né : son identité, d'une passe à l'autre. */
  cle: string;
  x: number;
  y: number;
  membres: T[];
}

/**
 * Une passe : chaque amas — les plus gros d'abord — absorbe ceux dont le centre
 * est à moins de `ecart` pixels du sien.
 *
 * ⚠️  Un amas déjà servi ne se reprend pas, ni comme absorbé ni comme
 *     absorbeur. La première écriture ne notait que les absorbés : un amas déjà
 *     rendu, dont le centre avait bougé en absorbant, se faisait reprendre par
 *     un voisin — et ses pistes étaient comptées deux fois (121 ronds pour 119
 *     pistes, vu à l'écran le 12/10/2026).
 */
function fondre<T>(amas: readonly Amas<T>[], pas: number, ecart: number): Amas<T>[] {
  const centre = (a: Amas<T>) => ({ x: a.x / a.membres.length, y: a.y / a.membres.length });
  const caseDe = (a: Amas<T>) => {
    const c = centre(a);
    return { cx: Math.floor(c.x / pas), cy: Math.floor(c.y / pas) };
  };
  // Deux centres plus proches que `ecart` (plus petit que `pas`) sont dans la
  // même case ou dans deux cases voisines : il suffit de regarder les neuf autour.
  const parCase = new Map<string, Amas<T>[]>();
  for (const a of amas) {
    const { cx, cy } = caseDe(a);
    const cle = `${cx}:${cy}`;
    const liste = parCase.get(cle);
    if (liste) liste.push(a);
    else parCase.set(cle, [a]);
  }
  // Les plus gros d'abord, puis leur case de naissance : l'ordre des points
  // reçus n'y change rien.
  const ordre = [...amas].sort((a, b) => b.membres.length - a.membres.length || (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));

  const servis = new Set<Amas<T>>();
  const sortie: Amas<T>[] = [];
  for (const a of ordre) {
    if (servis.has(a)) continue;
    servis.add(a);
    // Le centre AVANT d'absorber : c'est de lui qu'on mesure l'écart.
    const o = centre(a);
    const { cx, cy } = caseDe(a);
    const fondu: Amas<T> = { cle: a.cle, x: a.x, y: a.y, membres: [...a.membres] };
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const v of parCase.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (servis.has(v)) continue;
          const c = centre(v);
          if (Math.hypot(c.x - o.x, c.y - o.y) >= ecart) continue;
          servis.add(v);
          fondu.x += v.x;
          fondu.y += v.y;
          fondu.membres.push(...v.membres);
        }
      }
    }
    sortie.push(fondu);
  }
  return sortie;
}

/**
 * Rassemble les points trop proches pour être distingués à ce niveau.
 *
 * Deux temps : une grille (ce qui tombe dans la même case forme un amas), puis
 * des passes de fusion — tant qu'il reste deux amas à moins de `ECART` pixels
 * l'un de l'autre. Une fusion déplace un centre, qui peut alors en toucher un
 * autre : d'où plusieurs passes. À la fin, aucun rond n'en recouvre un autre.
 *
 * Chaque point est dans UN rond, et un seul.
 *
 * Au dernier niveau, seul ce qui est AU MÊME ENDROIT reste ensemble — la même
 * adresse, le centre de la même commune, à trois mètres près. Plus rien ne
 * peut les séparer : leur rond ne s'ouvre pas, il donne leur liste. Deux
 * pastilles posées l'une sur l'autre, elles, ne se laisseraient pas toucher.
 */
export function rassembler<T>(points: readonly T[], position: (point: T) => Position, niveau: number): Rond<T>[] {
  const z = bornerZoom(niveau);
  const [pas, ecart] = z >= ZOOM_MAX ? [PAS_DE_PRES, ECART_DE_PRES] : [PAS, ECART];

  const cases = new Map<string, Amas<T>>();
  for (const point of points) {
    const p = versPixel(position(point), z);
    const cle = `${Math.floor(p.x / pas)}:${Math.floor(p.y / pas)}`;
    const a = cases.get(cle);
    if (a) {
      a.x += p.x;
      a.y += p.y;
      a.membres.push(point);
    } else {
      cases.set(cle, { cle, x: p.x, y: p.y, membres: [point] });
    }
  }

  let amas = [...cases.values()];
  for (let passe = 0; passe < PASSES; passe += 1) {
    const fondus = fondre(amas, pas, ecart);
    const stable = fondus.length === amas.length;
    amas = fondus;
    if (stable) break;
  }

  return amas.map((a) => ({
    cle: `${z}/${a.cle}`,
    position: versPosition({ x: a.x / a.membres.length, y: a.y / a.membres.length }, z),
    membres: a.membres,
  }));
}

/**
 * Zoomer peut-il séparer ces points ?
 *
 * Non quand ils sont au même endroit — plusieurs pistes posées au centre de la
 * même commune, deux entreprises à la même adresse. Leur rond ne se « déplie »
 * pas : il faut en montrer la liste.
 */
export function separables(positions: readonly Position[]): boolean {
  return rassembler(positions, (p) => p, ZOOM_MAX).length > 1;
}

export interface Emprise {
  ouest: number;
  sud: number;
  est: number;
  nord: number;
}

/** Le plus petit rectangle qui contient ces positions — `null` s'il n'y en a aucune. */
export function emprise(positions: readonly Position[]): Emprise | null {
  if (positions.length === 0) return null;
  const e: Emprise = { ouest: Infinity, sud: Infinity, est: -Infinity, nord: -Infinity };
  for (const p of positions) {
    e.ouest = Math.min(e.ouest, p.lon);
    e.est = Math.max(e.est, p.lon);
    e.sud = Math.min(e.sud, p.lat);
    e.nord = Math.max(e.nord, p.lat);
  }
  return e;
}

/** La même emprise, agrandie de `part` fois sa largeur et sa hauteur de chaque côté. */
export function elargir(e: Emprise, part: number): Emprise {
  const dx = (e.est - e.ouest) * part;
  const dy = (e.nord - e.sud) * part;
  return { ouest: e.ouest - dx, est: e.est + dx, sud: e.sud - dy, nord: e.nord + dy };
}

export function contient(grande: Emprise, petite: Emprise): boolean {
  return petite.ouest >= grande.ouest && petite.est <= grande.est && petite.sud >= grande.sud && petite.nord <= grande.nord;
}

export function dans(e: Emprise, p: Position): boolean {
  return p.lon >= e.ouest && p.lon <= e.est && p.lat >= e.sud && p.lat <= e.nord;
}

/** La part de la vue gardée en réserve tout autour d'elle. */
const RESERVE = 0.25;
/** Une fenêtre plus de tant de fois plus large que la vue est refaite. */
const TROP_LARGE = 2.5;

/**
 * La fenêtre des ronds tenus à jour : la vue, et une réserve autour.
 *
 * Seuls les ronds de la fenêtre existent à l'écran. Tant que la vue y reste, la
 * fenêtre ne change pas — c'est le MÊME objet qui est rendu, et rien n'est
 * redessiné pendant qu'on fait glisser la carte.
 *
 * ⚠️  Elle se resserre aussi. Sans cela, après un zoom de la France vers une
 *     rue, la fenêtre resterait la France : chaque piste du pays garderait son
 *     point à l'écran, déplacé à chaque image, pour n'en montrer que dix.
 */
export function fenetreSur(vue: Emprise, courante: Emprise | null): Emprise {
  if (courante && contient(courante, vue)) {
    const largeur = (courante.est - courante.ouest) / Math.max(vue.est - vue.ouest, 1e-12);
    const hauteur = (courante.nord - courante.sud) / Math.max(vue.nord - vue.sud, 1e-12);
    if (largeur <= TROP_LARGE && hauteur <= TROP_LARGE) return courante;
  }
  return elargir(vue, RESERVE);
}

export interface PartDAnneau {
  teinte: string;
  /** La fraction du tour qu'elle occupe. */
  part: number;
  /** La fraction du tour déjà prise par celles d'avant : là où elle commence. */
  debut: number;
}

/**
 * Les parts d'un anneau : quelle couleur, pour quelle fraction du tour.
 *
 * La plus nombreuse d'abord — on lit du premier coup « surtout des pistes
 * qualifiées » — et, à égalité, dans l'ordre des teintes : deux ronds de même
 * composition se dessinent pareil.
 */
export function partsDAnneau(teintes: readonly string[]): PartDAnneau[] {
  const nombres = new Map<string, number>();
  for (const t of teintes) nombres.set(t, (nombres.get(t) ?? 0) + 1);
  const parts: PartDAnneau[] = [];
  let pris = 0;
  for (const [teinte, n] of [...nombres.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    parts.push({ teinte, part: n / teintes.length, debut: pris / teintes.length });
    pris += n;
  }
  return parts;
}

/** Le côté d'un rond, en pixels : il grossit avec ce qu'il contient, sans jamais devenir une tache. */
export function coteDuRond(nombre: number): number {
  if (nombre <= 1) return 18;
  if (nombre < 10) return 36;
  if (nombre < 50) return 42;
  if (nombre < 200) return 48;
  return 54;
}

export interface Marges {
  haut: number;
  droite: number;
  bas: number;
  gauche: number;
}

/**
 * Les marges d'un cadrage, ramenées à ce que le cadre peut donner.
 *
 * ⚠️  On réserve de la place aux panneaux posés sur la carte — la légende à
 *     gauche, les boutons à droite. Sur un téléphone, ces marges dépassent le
 *     cadre : la carte refuse alors de cadrer, sans erreur, et reste où elle
 *     est. Elles ne prennent donc jamais plus de la moitié d'un côté.
 */
export function margesTenables(marges: Marges, cadre: { largeur: number; hauteur: number }): Marges {
  const reduire = (a: number, b: number, place: number): number => {
    const somme = Math.max(0, a) + Math.max(0, b);
    const permis = Math.max(0, place) / 2;
    return somme > permis && somme > 0 ? permis / somme : 1;
  };
  const h = reduire(marges.gauche, marges.droite, cadre.largeur);
  const v = reduire(marges.haut, marges.bas, cadre.hauteur);
  return {
    haut: Math.floor(Math.max(0, marges.haut) * v),
    bas: Math.floor(Math.max(0, marges.bas) * v),
    gauche: Math.floor(Math.max(0, marges.gauche) * h),
    droite: Math.floor(Math.max(0, marges.droite) * h),
  };
}

/**
 * Le zoom auquel s'ouvre un rond qu'on vient de toucher.
 *
 * Celui qui montre tous ses points — et jamais moins d'un cran de plus que
 * maintenant : des points serrés tiennent déjà dans le cadre, et un rond qui ne
 * bouge pas quand on le touche passe pour cassé.
 */
export function zoomDOuverture(courant: number, cadrage: number, maximum: number): number {
  const vise = Number.isFinite(cadrage) ? Math.max(cadrage, courant + 1) : courant + 1;
  return Math.min(maximum, vise);
}
