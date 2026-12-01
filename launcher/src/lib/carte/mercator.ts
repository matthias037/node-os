/**
 * La géométrie d'une carte à tuiles — hors de tout composant, pour être
 * éprouvée sans navigateur.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI UNE CARTE MAISON (12/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le fond vient de l'IGN (Géoplateforme, tuiles « Plan IGN »), servi sans clé
 * ni compte : des images de 256 px rangées dans la grille « PM » — la même
 * projection de Mercator que toutes les cartes du web. Afficher ces images,
 * les faire glisser et y poser des points ne demande que les quatre fonctions
 * de ce module ; une bibliothèque de cartographie aurait ajouté une dépendance
 * au produit pour ce seul écran.
 *
 * Tout se compte en « pixels du monde » : à un niveau de zoom donné, la Terre
 * entière est un carré de `256 × 2^zoom` pixels, l'origine en haut à gauche.
 * Une position sur l'écran est une soustraction entre deux de ces points.
 *
 * ⚠️  REVU LE JOUR MÊME. Le propriétaire a trouvé cette carte « pas du tout
 *     fluide et pas belle du tout » : des images ne donnent ni zoom continu, ni
 *     texte net sur un écran dense. L'écran ouvre désormais une carte dessinée
 *     par une bibliothèque (`components/carte/carte-vectorielle.tsx`) — la
 *     dépendance que ce module voulait éviter — et garde celle-ci en REPLI,
 *     pour les postes qui ne savent pas dessiner l'autre. Cette géométrie sert
 *     toujours aux deux : les ronds (`ronds.ts`) se calculent avec elle.
 */

export const TUILE = 256;
/** En dessous, la France tient sur un timbre. */
export const ZOOM_MIN = 5;
/** Le dernier niveau de la grille de l'IGN (« PM », niveaux 0 à 19) : une rue. */
export const ZOOM_MAX = 19;
/** La projection de Mercator n'existe pas aux pôles : c'est sa latitude limite. */
const LATITUDE_MAX = 85.05112878;

export interface Position {
  lat: number;
  lon: number;
}

export interface Pixel {
  x: number;
  y: number;
}

export function bornerZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ZOOM_MIN;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoom)));
}

/** Une position que l'on peut porter sur la carte : deux nombres, dans leurs bornes. */
export function estPosition(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= LATITUDE_MAX &&
    Math.abs(lon) <= 180 &&
    // (0, 0) est le golfe de Guinée, et surtout la valeur d'un champ jamais rempli.
    !(lat === 0 && lon === 0)
  );
}

/** D'une position à son point dans le carré du monde, au zoom donné. */
export function versPixel(position: Position, zoom: number): Pixel {
  const cote = TUILE * 2 ** zoom;
  const lat = Math.min(LATITUDE_MAX, Math.max(-LATITUDE_MAX, position.lat));
  const sinus = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((position.lon + 180) / 360) * cote,
    y: (0.5 - Math.log((1 + sinus) / (1 - sinus)) / (4 * Math.PI)) * cote,
  };
}

/** L'inverse : d'un point du carré du monde à sa position. */
export function versPosition(pixel: Pixel, zoom: number): Position {
  const cote = TUILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * pixel.y) / cote;
  return {
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    lon: (pixel.x / cote) * 360 - 180,
  };
}

export interface Vue {
  centre: Position;
  zoom: number;
}

export interface Taille {
  largeur: number;
  hauteur: number;
}

/** Où tombe une position dans le cadre de la carte, en pixels depuis son coin haut gauche. */
export function surEcran(position: Position, vue: Vue, taille: Taille): Pixel {
  const c = versPixel(vue.centre, vue.zoom);
  const p = versPixel(position, vue.zoom);
  return { x: p.x - c.x + taille.largeur / 2, y: p.y - c.y + taille.hauteur / 2 };
}

/** L'inverse : la position qui se trouve sous un point du cadre. */
export function sousEcran(point: Pixel, vue: Vue, taille: Taille): Position {
  const c = versPixel(vue.centre, vue.zoom);
  return versPosition({ x: c.x + point.x - taille.largeur / 2, y: c.y + point.y - taille.hauteur / 2 }, vue.zoom);
}

/** Faire glisser la carte de (dx, dy) pixels : le centre part dans l'autre sens. */
export function glisser(vue: Vue, dx: number, dy: number): Vue {
  const c = versPixel(vue.centre, vue.zoom);
  const cote = TUILE * 2 ** vue.zoom;
  // La carte ne sort pas du monde par le haut ni par le bas.
  const y = Math.min(cote, Math.max(0, c.y - dy));
  return { zoom: vue.zoom, centre: versPosition({ x: c.x - dx, y }, vue.zoom) };
}

/**
 * Changer de zoom EN GARDANT sous le curseur ce qui s'y trouve.
 *
 * C'est ce qui fait qu'une molette « entre » dans la ville qu'on regarde au
 * lieu de plonger vers le centre de l'écran.
 */
export function zoomer(vue: Vue, zoom: number, ancre: Pixel, taille: Taille): Vue {
  const cible = bornerZoom(zoom);
  if (cible === vue.zoom) return vue;
  const dessous = sousEcran(ancre, vue, taille);
  const p = versPixel(dessous, cible);
  return {
    zoom: cible,
    centre: versPosition({ x: p.x - ancre.x + taille.largeur / 2, y: p.y - ancre.y + taille.hauteur / 2 }, cible),
  };
}

export interface TuileVisible {
  /** Colonne, ligne et niveau dans la grille — ce que l'adresse de l'image demande. */
  x: number;
  y: number;
  z: number;
  /** Où poser l'image dans le cadre. */
  gauche: number;
  haut: number;
  /**
   * Ce qui distingue cette image de toute autre à l'écran, et ne change pas
   * quand la carte glisse : son niveau, sa ligne, et sa colonne AVANT le tour
   * du monde — à très petit zoom, la même tuile peut paraître deux fois.
   */
  cle: string;
}

/**
 * Les tuiles qui couvrent le cadre.
 *
 * Le monde se répète d'est en ouest (la colonne est prise modulo), jamais du
 * nord au sud : au-delà des pôles il n'y a pas d'image, et on n'en demande pas.
 */
export function tuilesVisibles(vue: Vue, taille: Taille): TuileVisible[] {
  const z = bornerZoom(vue.zoom);
  const n = 2 ** z;
  const c = versPixel(vue.centre, z);
  const gauche = c.x - taille.largeur / 2;
  const haut = c.y - taille.hauteur / 2;
  const tuiles: TuileVisible[] = [];
  const premiereColonne = Math.floor(gauche / TUILE);
  const derniereColonne = Math.floor((gauche + taille.largeur - 1) / TUILE);
  const premiereLigne = Math.max(0, Math.floor(haut / TUILE));
  const derniereLigne = Math.min(n - 1, Math.floor((haut + taille.hauteur - 1) / TUILE));
  for (let ligne = premiereLigne; ligne <= derniereLigne; ligne += 1) {
    for (let colonne = premiereColonne; colonne <= derniereColonne; colonne += 1) {
      tuiles.push({
        x: ((colonne % n) + n) % n,
        y: ligne,
        z,
        gauche: Math.round(colonne * TUILE - gauche),
        haut: Math.round(ligne * TUILE - haut),
        cle: `${z}/${colonne}/${ligne}`,
      });
    }
  }
  return tuiles;
}

/**
 * La vue qui montre TOUS les points, avec une marge.
 *
 * Un seul point, ou des points au même endroit : on ne plonge pas au zoom
 * maximal sur un toit — `zoomSeul` est le niveau d'une ville. Aucun point :
 * `null`, à l'appelant de choisir (la France entière, d'ordinaire).
 */
export function cadrer(
  points: readonly Position[],
  taille: Taille,
  options: { marge?: number; zoomSeul?: number } = {},
): Vue | null {
  if (points.length === 0 || taille.largeur <= 0 || taille.hauteur <= 0) return null;
  const marge = options.marge ?? 48;
  const zoomSeul = bornerZoom(options.zoomSeul ?? 13);

  let nord = -Infinity;
  let sud = Infinity;
  let est = -Infinity;
  let ouest = Infinity;
  for (const p of points) {
    nord = Math.max(nord, p.lat);
    sud = Math.min(sud, p.lat);
    est = Math.max(est, p.lon);
    ouest = Math.min(ouest, p.lon);
  }

  const utile = { largeur: Math.max(1, taille.largeur - 2 * marge), hauteur: Math.max(1, taille.hauteur - 2 * marge) };
  let zoom = ZOOM_MIN;
  for (let z = ZOOM_MAX; z >= ZOOM_MIN; z -= 1) {
    const hautGauche = versPixel({ lat: nord, lon: ouest }, z);
    const basDroite = versPixel({ lat: sud, lon: est }, z);
    if (basDroite.x - hautGauche.x <= utile.largeur && basDroite.y - hautGauche.y <= utile.hauteur) {
      zoom = z;
      break;
    }
  }
  if (nord === sud && est === ouest) zoom = Math.min(zoom, zoomSeul);

  // Le centre est pris en PIXELS, pas en degrés : sous Mercator, le milieu des
  // latitudes n'est pas au milieu de l'image.
  const a = versPixel({ lat: nord, lon: ouest }, zoom);
  const b = versPixel({ lat: sud, lon: est }, zoom);
  return { zoom, centre: versPosition({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, zoom) };
}

export interface Groupe<T> {
  /** Le barycentre de ses membres : c'est là que le rond se pose. */
  position: Position;
  membres: T[];
}

/**
 * Regroupe les points trop proches pour être distingués au zoom courant.
 *
 * Une grille de `pas` pixels posée sur le monde : ce qui tombe dans la même
 * case forme un groupe. Grossier — deux points de part et d'autre d'un trait
 * de la grille restent séparés — mais stable : un groupe ne change pas quand on
 * fait glisser la carte, seulement quand on zoome.
 *
 * Au zoom maximal on ne regroupe plus que ce qui est AU MÊME ENDROIT : deux
 * entreprises à la même adresse resteraient sinon un rond « 2 » impossible à
 * ouvrir.
 */
export function regrouper<T>(
  points: readonly T[],
  position: (point: T) => Position,
  zoom: number,
  pas = 44,
): Groupe<T>[] {
  const z = bornerZoom(zoom);
  // Au dernier niveau, la case fait deux pixels : seul ce qui est au même
  // endroit reste groupé.
  const cote = z >= ZOOM_MAX ? 2 : Math.max(1, pas);
  const cases = new Map<string, { x: number; y: number; membres: T[] }>();
  for (const point of points) {
    const p = versPixel(position(point), z);
    const cle = `${Math.floor(p.x / cote)}:${Math.floor(p.y / cote)}`;
    const groupe = cases.get(cle);
    if (groupe) {
      groupe.x += p.x;
      groupe.y += p.y;
      groupe.membres.push(point);
    } else {
      cases.set(cle, { x: p.x, y: p.y, membres: [point] });
    }
  }
  return [...cases.values()].map((g) => ({
    position: versPosition({ x: g.x / g.membres.length, y: g.y / g.membres.length }, z),
    membres: g.membres,
  }));
}

/**
 * L'adresse d'une tuile du « Plan IGN », sur la Géoplateforme.
 *
 * Relevée le 12/10/2026 sur cartes.gouv.fr et vérifiée par des appels : service
 * WMTS sans clé, grille `PM`, images PNG de 256 px, niveaux 0 à 19.
 */
export function adresseTuile(tuile: { x: number; y: number; z: number }): string {
  return (
    "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0" +
    "&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM" +
    `&TILEMATRIX=${tuile.z}&TILEROW=${tuile.y}&TILECOL=${tuile.x}`
  );
}

/** La France métropolitaine entière : la vue d'une carte sans aucun point. */
export const FRANCE: Vue = { centre: { lat: 46.6, lon: 2.4 }, zoom: 6 };
