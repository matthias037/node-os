import { deflateSync } from "node:zlib";

import { AU_REPOS, creerScene, peindreScene, rdfHex } from "@/lib/vitrine/cretes";

/**
 * L'image fixe des crêtes tramées, calculée par le SERVEUR et envoyée avec la
 * page (23/10/2026).
 *
 * Demande de Matthias : « il y a toujours le fond d'avant qui charge au début,
 * et après celui que je t'ai donné ». Le canvas ne peint qu'une fois le script
 * chargé : jusque-là, on voyait le fond de nuit seul. Cette image est la même
 * scène, au repos, peinte par le même code (`peindreScene`) : le premier
 * affichage montre déjà les crêtes, et le canvas les recouvre à l'identique.
 *
 * Un PNG à palette (sept teintes, la première transparente), pour quelques
 * kilo-octets. Calculé une fois par chaîne et par taille, puis gardé en
 * mémoire : les pages métier sont rendues à chaque requête.
 */

const memoire = new Map<string, string>();

/** Les deux tailles de référence, en cases : un bandeau d'ordinateur, un bandeau de téléphone. */
export const TAILLES_DE_REFERENCE = {
  ordinateur: { cols: 480, rows: 160 },
  telephone: { cols: 125, rows: 168 },
} as const;

export function imageDesCretes(opts: {
  seed: number;
  tones: readonly string[];
  cols: number;
  rows: number;
  ridges?: number;
  pixel?: number;
  mist?: number;
}): string {
  const layers = Math.max(2, Math.min(9, Math.round(opts.ridges ?? 6)));
  const pixel = opts.pixel ?? 3;
  const mist = opts.mist ?? 0.75;
  const cle = [opts.seed, opts.cols, opts.rows, layers, pixel, mist, opts.tones.join(",")].join("|");
  const deja = memoire.get(cle);
  if (deja) return deja;

  const scene = creerScene(opts.cols, opts.rows, layers, opts.seed, pixel);
  const indices = new Uint8Array(opts.cols * opts.rows);
  peindreScene(scene, { ...AU_REPOS, epaisseur: mist, rayon: 140 / pixel }, opts.tones.length, indices);
  const palette = opts.tones.map((t) => rdfHex(t) ?? [128, 128, 128]);
  const uri = `data:image/png;base64,${pngIndexe(opts.cols, opts.rows, indices, palette).toString("base64")}`;
  memoire.set(cle, uri);
  return uri;
}

// ── Le PNG ───────────────────────────────────────────────────────────────────

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(octets: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function bloc(type: string, donnees: Uint8Array): Buffer {
  const tete = Buffer.alloc(8);
  tete.writeUInt32BE(donnees.length, 0);
  tete.write(type, 4, "ascii");
  const corps = Buffer.concat([tete.subarray(4), Buffer.from(donnees)]);
  const fin = Buffer.alloc(4);
  fin.writeUInt32BE(crc32(corps), 0);
  return Buffer.concat([tete.subarray(0, 4), corps, fin]);
}

/**
 * Un PNG à palette, 8 bits par case. La première teinte est transparente
 * (bloc tRNS) : c'est le fond de nuit et son halo qui se voient à travers.
 */
export function pngIndexe(largeur: number, hauteur: number, indices: Uint8Array, palette: readonly (readonly number[])[]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largeur, 0);
  ihdr.writeUInt32BE(hauteur, 4);
  ihdr[8] = 8; // 8 bits par case
  ihdr[9] = 3; // couleurs à palette
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const plte = Buffer.alloc(palette.length * 3);
  palette.forEach((c, i) => {
    plte[i * 3] = c[0];
    plte[i * 3 + 1] = c[1];
    plte[i * 3 + 2] = c[2];
  });
  const trns = Buffer.from([0]);
  // Chaque rangée commence par l'octet de filtre (0 : aucun).
  const brut = Buffer.alloc((largeur + 1) * hauteur);
  for (let y = 0; y < hauteur; y++) {
    brut[y * (largeur + 1)] = 0;
    brut.set(indices.subarray(y * largeur, (y + 1) * largeur), y * (largeur + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc("IHDR", ihdr),
    bloc("PLTE", plte),
    bloc("tRNS", trns),
    bloc("IDAT", deflateSync(brut, { level: 9 })),
    bloc("IEND", new Uint8Array(0)),
  ]);
}
