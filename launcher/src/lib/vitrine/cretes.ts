/**
 * Les calculs des crêtes tramées (`components/ui/ridgeline-dither.tsx`),
 * 23/10/2026 : repris du composant « Ridgeline Dither Footer », sans son
 * pied de page.
 *
 * PUR : ni DOM ni React. Les essais (`tests/cretes.test.mts`) les exécutent.
 */

/** #rgb ou #rrggbb → [r, g, b] de 0 à 255 ; `null` pour tout le reste. */
export function rdfHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/**
 * [r, g, b] → un pixel pour la vue Uint32 (petit-boutiste) d'un ImageData.
 * `alpha` à 0 laisse voir ce qu'il y a sous le canvas : c'est ainsi que le
 * « papier » du tramage devient le fond de nuit et son halo.
 */
export function rdfPack(rgb: readonly number[], alpha = 255): number {
  return ((alpha << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
}

/** La matrice de Bayer 8 × 8 classique, en seuils dans ]0, 1[. */
export const RDF_BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

/** L'indice de teinte d'un ton de [0, 1], parmi `n` couleurs, au seuil de Bayer `b`. */
export function rdfDither(tone: number, n: number, b: number): number {
  const t = tone < 0 ? 0 : tone > 1 ? 1 : tone;
  const v = Math.floor(t * (n - 1) + b);
  return v > n - 1 ? n - 1 : v;
}

/** Hachage d'un point entier → [0, 1[. */
export function rdfHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Bruit de valeur lissé, dans [0, 1[. */
export function rdfNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = rdfHash(xi, yi, seed);
  const b = rdfHash(xi + 1, yi, seed);
  const c = rdfHash(xi, yi + 1, seed);
  const d = rdfHash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Bruit fractal, ramené dans [0, 1[. */
export function rdfFbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += rdfNoise(x, y, seed + o * 31) * amp;
    norm += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Marche d'Hermite de e0 à e1, bornée. */
export function rdfSmooth(e0: number, e1: number, x: number): number {
  const t = e1 === e0 ? (x < e0 ? 0 : 1) : Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Sortie cubique, sur une progression qui peut déborder de [0, 1]. */
export function rdfEase(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - Math.pow(1 - c, 3);
}

/**
 * La ligne de crête de la chaîne `i` sur `layers` (0 est la plus lointaine),
 * colonne par colonne d'une grille `cols` × `rows`, plus `margin` colonnes de
 * chaque côté pour la parallaxe. Les lointaines sont plus hautes, aux pics
 * plus nombreux et plus petits ; les proches plus basses, plus larges, plus
 * hautes de relief. Aucune ne monte dans la bande effacée du haut.
 */
export function rdfRidgeline(cols: number, rows: number, i: number, layers: number, seed: number, margin: number): Float32Array {
  const k = layers > 1 ? i / (layers - 1) : 1;
  const n = cols + margin * 2;
  const out = new Float32Array(n);
  const base = rows * (0.38 + 0.66 * Math.pow(k, 1.4));
  const amp = rows * (0.2 + 0.24 * k);
  const freq = 6 - 3.8 * k;
  // Les chaînes proches remontent vers les deux bords, un côté plus que
  // l'autre : la vallée s'ouvre au milieu.
  const flankL = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 11, seed));
  const flankR = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 13, seed));
  const ceil = rows * 0.17;
  const tilt = (rdfHash(i, 7, seed) - 0.5) * rows * 0.34 * (0.4 + k);
  const s = (seed | 0) * 13 + i * 101;
  for (let x = 0; x < n; x++) {
    const u = (x - margin) / cols;
    const r1 = 1 - Math.abs(rdfNoise(u * freq + i * 3.7, 0.5, s) * 2 - 1);
    const r2 = 1 - Math.abs(rdfNoise(u * freq * 2.3, 3.5, s + 1) * 2 - 1);
    const f = rdfFbm(u * freq * 4.1, 9.5, s + 2, 3);
    const h = r1 * r1 * 0.62 + r2 * 0.24 + f * 0.14;
    const e = Math.min(1.2, Math.abs(u * 2 - 1));
    const y = base - h * amp + tilt * (u - 0.5) * 2 - (u < 0.5 ? flankL : flankR) * e * e * Math.sqrt(e);
    out[x] = y < ceil ? ceil - (ceil - y) * 0.25 : y;
  }
  return out;
}

// ── La scène entière ─────────────────────────────────────────────────────────
//
// Partagée par le canvas (`components/ui/ridgeline-dither.tsx`) et par l'image
// fixe que le serveur envoie avec la page (`lib/vitrine/cretes-image.ts`) : le
// premier affichage montre DÉJÀ les crêtes, avant tout script, et le canvas
// reprend la main sans que rien ne bouge (demande de Matthias, 23/10/2026 :
// « il y a toujours le fond d'avant qui charge au début »).

export interface Scene {
  cols: number;
  rows: number;
  layers: number;
  margin: number;
  /** En dessous de cette rangée, la chaîne a toute sa force ; au-dessus, elle s'efface. */
  fadeTo: number;
  tops: Float32Array[];
  /** Jusqu'où descend la brume sous chaque crête, le long de la chaîne. */
  pools: Float32Array[];
  // Tampons de travail, réutilisés d'une image à l'autre.
  colTop: Float32Array;
  colSlope: Float32Array;
  colPool: Float32Array;
  fog: Float32Array;
  fw: number;
  fh: number;
}

/** Ce qui change d'une image à l'autre. Tout à zéro : la scène au repos, telle que l'envoie le serveur. */
export interface Instant {
  /** Où en est la brume : dérive et coups de vent. */
  brume: number;
  /** La parallaxe, de -1 à 1. */
  parallaxe: number;
  /** Épaisseur de la brume, de 0 à 1. */
  epaisseur: number;
  /** La clairière du pointeur, de 0 (aucune) à 1. */
  clairiere: number;
  /** Le pointeur, en cases. */
  x: number;
  y: number;
  /** Rayon de la clairière, en cases. */
  rayon: number;
}

export const AU_REPOS: Omit<Instant, "epaisseur"> = { brume: 0, parallaxe: 0, clairiere: 0, x: 0, y: 0, rayon: 1 };

export function creerScene(cols: number, rows: number, layers: number, seed: number, pixel: number): Scene {
  const margin = Math.ceil(cols * 0.045) + 3;
  const tops: Float32Array[] = [];
  const pools: Float32Array[] = [];
  for (let i = 0; i < layers; i++) {
    tops.push(rdfRidgeline(cols, rows, i, layers, seed, margin));
    const pool = new Float32Array(cols + margin * 2);
    for (let x = 0; x < pool.length; x++) pool[x] = 0.45 + 1.1 * rdfFbm(((x - margin) / cols) * 4, i * 5.3, seed + 9, 2);
    pools.push(pool);
  }
  const fw = (cols >> 1) + 2;
  const fh = (rows >> 1) + 2;
  return {
    cols,
    rows,
    layers,
    margin,
    fadeTo: Math.max(rows * 0.3, 96 / Math.max(1, pixel)),
    tops,
    pools,
    colTop: new Float32Array(layers * cols),
    colSlope: new Float32Array(layers * cols),
    colPool: new Float32Array(layers * cols),
    fog: new Float32Array(fw * fh),
    fw,
    fh,
  };
}

/** Peint une image de la scène : l'indice de teinte de chaque case, dans `sortie` (cols × rows). */
export function peindreScene(s: Scene, t: Instant, nTones: number, sortie: Uint8Array): void {
  const { cols, rows, layers, margin, fog, fw, fh, colTop, colSlope, colPool } = s;

  // La brume : un champ fractal large et lent, à demi-résolution.
  const sx = 9 / cols;
  const sy = 4.4 / rows;
  for (let gy = 0; gy < fh; gy++) {
    const ny = gy * sy;
    for (let gx = 0; gx < fw; gx++) {
      const nx = gx * sx + t.brume;
      const warp = rdfNoise(nx * 0.45 - t.brume * 0.6, ny * 0.8, 77) * 0.6;
      fog[gy * fw + gx] = rdfSmooth(0.3, 0.74, rdfFbm(nx + warp, ny + warp * 0.4, 31, 3));
    }
  }

  // Où passe chaque crête à cette image, parallaxe comprise.
  const k = new Float32Array(layers);
  const toneBase = new Float32Array(layers);
  for (let i = 0; i < layers; i++) {
    k[i] = i / (layers - 1);
    toneBase[i] = 0.16 + 0.76 * Math.pow(k[i], 1.6);
    const fogDepth = rows * (0.08 + 0.42 * k[i]);
    const shift = Math.round(t.parallaxe * (0.25 + k[i]) * 0.75 * (margin - 3));
    const top = s.tops[i];
    const last = top.length - 1;
    for (let x = 0; x < cols; x++) {
      const at = x + margin + shift;
      colTop[i * cols + x] = top[at];
      colSlope[i * cols + x] = top[Math.min(last, at + 2)] - top[Math.max(0, at - 2)];
      colPool[i * cols + x] = fogDepth * s.pools[i][at];
    }
  }
  const mistK = Math.max(0, Math.min(1, t.epaisseur));
  const r2 = Math.max(1, t.rayon) ** 2;

  for (let y = 0; y < rows; y++) {
    const fade = rdfSmooth(0, s.fadeTo, y);
    const frow = (y >> 1) * fw;
    const by = (y & 7) * 8;
    const dyc = (y - t.y) * 1.5;
    for (let x = 0; x < cols; x++) {
      let L = -1;
      for (let i = layers - 1; i >= 0; i--) {
        if (y >= colTop[i * cols + x]) {
          L = i;
          break;
        }
      }
      let tone = 0;
      let mk = 0.3;
      if (L >= 0) {
        const kk = k[L];
        const d = y - colTop[L * cols + x];
        const depth = colPool[L * cols + x];
        tone = toneBase[L] * (1 - rdfSmooth(0, depth, d) * (0.88 - 0.45 * kk));
        const sl = colSlope[L * cols + x] * 0.06;
        tone += (sl < -0.2 ? -0.2 : sl > 0.2 ? 0.2 : sl) * (1 - rdfSmooth(0, depth * 0.5, d));
        tone += (rdfHash(x + Math.round(colTop[L * cols + x] * 7), d | 0, L) - 0.5) * 0.07 * kk;
        mk = 0.95 - 0.5 * kk;
      } else {
        tone = 0.05 * rdfSmooth(rows * 0.15, rows * 0.6, y);
      }

      let m = fog[frow + (x >> 1)] * mistK * mk;
      if (t.clairiere > 0.01) {
        const dx = x - t.x;
        const q = (dx * dx + dyc * dyc) / r2;
        if (q < 4) {
          const c = t.clairiere * Math.exp(-q);
          m *= 1 - c * 0.92;
          if (L >= 0) tone += c * 0.16;
        }
      }
      if (tone > 0.93) tone = 0.93;
      if (m > 1) m = 1;
      tone = (tone * (1 - m) + 0.09 * m) * fade;
      sortie[y * cols + x] = rdfDither(tone, nTones, RDF_BAYER[by + (x & 7)]);
    }
  }
}
