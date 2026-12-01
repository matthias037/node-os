import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Le fil de calcul de la carte, servi depuis `public/` (maplibre 6). Une mise
 * à jour de la bibliothèque sans recopier le fichier laisserait la carte
 * parler à un fil d'une autre version : la carte resterait blanche.
 */

const racine = new URL("../", import.meta.url);
const lire = (chemin: string) => readFileSync(new URL(chemin, racine));

test("le fil servi est celui de la bibliothèque installée, et son nom porte sa version", () => {
  const version = JSON.parse(lire("node_modules/maplibre-gl/package.json").toString()).version;
  const source = lire("src/components/carte/carte-vectorielle.tsx").toString();
  const chemin = source.match(/FIL_DE_LA_CARTE = "([^"]+)"/)?.[1];
  assert.equal(chemin, `/carte/maplibre-gl-worker-${version}.mjs`);
  assert.ok(lire(`public${chemin}`).equals(lire("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs")), "fichier à recopier depuis node_modules/maplibre-gl/dist/");
});
