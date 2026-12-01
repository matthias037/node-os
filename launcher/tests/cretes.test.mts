import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

import { AU_REPOS, RDF_BAYER, creerScene, peindreScene, rdfDither, rdfEase, rdfFbm, rdfHash, rdfHex, rdfPack, rdfRidgeline, rdfSmooth } from "@/lib/vitrine/cretes";
import { TAILLES_DE_REFERENCE, imageDesCretes, pngIndexe } from "@/lib/vitrine/cretes-image";

/**
 * Les crêtes tramées du bandeau des pages métier (23/10/2026) : les calculs
 * purs, et les règles du brief que le composant doit tenir.
 */

describe("les calculs des crêtes", () => {
  test("une couleur se lit en #rgb ou #rrggbb, et rien d'autre", () => {
    assert.deepEqual(rdfHex("#0a0e18"), [10, 14, 24]);
    assert.deepEqual(rdfHex("#fff"), [255, 255, 255]);
    assert.equal(rdfHex("rgb(0,0,0)"), null);
    assert.equal(rdfHex(""), null);
  });

  test("le papier est transparent : alpha 0 dans le pixel", () => {
    assert.equal(rdfPack([10, 14, 24], 0) >>> 24, 0);
    assert.equal(rdfPack([10, 14, 24]) >>> 24, 255);
  });

  test("la matrice de Bayer a 64 seuils distincts, dans ]0, 1[", () => {
    assert.equal(RDF_BAYER.length, 64);
    assert.equal(new Set(RDF_BAYER).size, 64);
    for (const b of RDF_BAYER) assert.ok(b > 0 && b < 1);
  });

  test("le tramage reste dans la palette, même hors bornes", () => {
    for (const tone of [-1, 0, 0.3, 0.93, 1, 2]) {
      for (const b of RDF_BAYER) {
        const i = rdfDither(tone, 7, b);
        assert.ok(i >= 0 && i <= 6 && Number.isInteger(i), `${tone} / ${b} → ${i}`);
      }
    }
    assert.equal(rdfDither(0, 7, RDF_BAYER[0]), 0);
  });

  test("bruit, adoucis et hachage restent dans [0, 1]", () => {
    for (let i = 0; i < 200; i++) {
      const h = rdfHash(i, i * 3, 7);
      assert.ok(h >= 0 && h < 1);
      const f = rdfFbm(i * 0.37, i * 0.11, 31, 3);
      assert.ok(f >= 0 && f < 1);
    }
    assert.equal(rdfSmooth(0, 1, -1), 0);
    assert.equal(rdfSmooth(0, 1, 2), 1);
    assert.equal(rdfEase(5), 1);
  });

  test("une crête a une valeur par colonne, marges comprises, sans trou ni NaN", () => {
    const cols = 480;
    const rows = 160;
    const margin = 25;
    for (let i = 0; i < 6; i++) {
      const crete = rdfRidgeline(cols, rows, i, 6, 11, margin);
      assert.equal(crete.length, cols + margin * 2);
      for (const y of crete) assert.ok(Number.isFinite(y), `crête ${i}`);
    }
  });

  test("la même graine tire la même chaîne : une page garde son relief", () => {
    assert.deepEqual(rdfRidgeline(100, 60, 2, 6, 18, 5), rdfRidgeline(100, 60, 2, 6, 18, 5));
    assert.notDeepEqual(rdfRidgeline(100, 60, 2, 6, 18, 5), rdfRidgeline(100, 60, 2, 6, 25, 5));
  });
});

describe("le composant tient les règles du brief", () => {
  const source = readFileSync(new URL("../src/components/ui/ridgeline-dither.tsx", import.meta.url), "utf8");

  test("le pointeur ne s'arme qu'à la souris", () => {
    assert.match(source, /e\.pointerType !== "mouse"/);
  });

  test("moins de mouvement : une seule image, puis plus rien ne bouge", () => {
    assert.match(source, /prefers-reduced-motion: reduce/);
    assert.match(source, /!reduced\) raf = requestAnimationFrame/);
  });

  test("aucune révélation : la scène est là dès le premier affichage (23/10/2026)", () => {
    // « Il y a toujours le fond d'avant qui charge au début » : ni montée des
    // crêtes, ni brume qui se lève, et la première image avant l'affichage.
    assert.doesNotMatch(source, /revealAt|rdfEase|lift/);
    assert.match(source, /useLayoutEffect/);
    assert.match(source, /repli/);
  });

  test("décor seulement : caché aux technologies d'assistance, transparent au pointeur", () => {
    assert.match(source, /aria-hidden/);
    assert.match(source, /pointer-events-none/);
  });

  test("le papier est transparent, et le fond se met en pause hors de vue", () => {
    assert.match(source, /i === 0 \? 0 : 255/);
    assert.match(source, /IntersectionObserver/);
  });
});

describe("l'image fixe envoyée par le serveur", () => {
  const TEINTES = ["#0a0e18", "#0e1422", "#121a2b", "#18223a", "#202c48", "#2a3858", "#36466a"];

  test("une scène peinte reste dans la palette, et la même graine donne la même image", () => {
    const peindre = (seed: number) => {
      const s = creerScene(120, 50, 6, seed, 3);
      const out = new Uint8Array(120 * 50);
      peindreScene(s, { ...AU_REPOS, epaisseur: 0.75, rayon: 40 }, TEINTES.length, out);
      return out;
    };
    const a = peindre(11);
    for (const i of a) assert.ok(i < TEINTES.length);
    assert.deepEqual(a, peindre(11));
    assert.notDeepEqual(a, peindre(18));
    // Des crêtes, pas un aplat : plusieurs teintes, et de la brume transparente.
    assert.ok(new Set(a).size >= 4);
    assert.ok(a.includes(0));
  });

  test("un PNG à palette valide : signature, dimensions, transparence, données", () => {
    const indices = new Uint8Array([0, 1, 2, 3, 4, 5]);
    const png = pngIndexe(3, 2, indices, TEINTES.slice(0, 6).map((t) => rdfHex(t)!));
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.readUInt32BE(16), 3);
    assert.equal(png.readUInt32BE(20), 2);
    assert.equal(png[25], 3, "couleurs à palette");
    assert.ok(png.includes(Buffer.from("tRNS")));
    const idat = png.indexOf(Buffer.from("IDAT"));
    const longueur = png.readUInt32BE(idat - 4);
    const brut = inflateSync(png.subarray(idat + 4, idat + 4 + longueur));
    assert.deepEqual([...brut], [0, 0, 1, 2, 0, 3, 4, 5]);
  });

  test("les deux images de référence restent légères (quelques Ko dans la page)", () => {
    for (const taille of Object.values(TAILLES_DE_REFERENCE)) {
      const uri = imageDesCretes({ seed: 11, tones: TEINTES, ...taille });
      assert.match(uri, /^data:image\/png;base64,/);
      assert.ok(uri.length < 16_000, `${uri.length} caractères`);
    }
  });
});
