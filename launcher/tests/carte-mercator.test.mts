import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  FRANCE,
  TUILE,
  ZOOM_MAX,
  ZOOM_MIN,
  adresseTuile,
  bornerZoom,
  cadrer,
  estPosition,
  glisser,
  regrouper,
  sousEcran,
  surEcran,
  tuilesVisibles,
  versPixel,
  versPosition,
  zoomer,
} from "@/lib/carte/mercator";

/**
 * La géométrie de la carte du CRM (12/10/2026) : où tombe une position, quelles
 * tuiles couvrent le cadre, comment cadrer des points et les regrouper.
 *
 * Les repères viennent de la grille elle-même, vérifiée sur la Géoplateforme :
 * au niveau 12, Bayeux (49,2765 N ; 0,7024 O) est dans la tuile colonne 2040,
 * ligne 1401 — l'image que l'IGN sert à cette adresse est bien celle de Bayeux.
 */

const BAYEUX = { lat: 49.2765, lon: -0.7024 };
const CAEN = { lat: 49.1829, lon: -0.3707 };
const MARSEILLE = { lat: 43.2965, lon: 5.3698 };
const ECRAN = { largeur: 800, hauteur: 600 };
const proche = (a: number, b: number, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≠ ${b}`);

describe("d'une position à un pixel, et retour", () => {
  test("le monde est un carré de 256 × 2^zoom, l'origine en haut à gauche", () => {
    assert.deepEqual(versPixel({ lat: 0, lon: 0 }, 0), { x: 128, y: 128 });
    proche(versPixel({ lat: 0, lon: -180 }, 3).x, 0);
    proche(versPixel({ lat: 0, lon: 180 }, 3).x, TUILE * 8);
  });

  test("Bayeux tombe dans la tuile que l'IGN sert pour Bayeux", () => {
    const p = versPixel(BAYEUX, 12);
    assert.equal(Math.floor(p.x / TUILE), 2040);
    assert.equal(Math.floor(p.y / TUILE), 1401);
    const q = versPixel(BAYEUX, 19);
    assert.equal(Math.floor(q.x / TUILE), 261121);
    assert.equal(Math.floor(q.y / TUILE), 179436);
  });

  test("le nord est en haut, l'est à droite", () => {
    assert.ok(versPixel(BAYEUX, 10).y < versPixel(MARSEILLE, 10).y);
    assert.ok(versPixel(BAYEUX, 10).x < versPixel(CAEN, 10).x);
  });

  test("l'aller-retour rend la position de départ", () => {
    for (const zoom of [5, 12, 19]) {
      for (const p of [BAYEUX, MARSEILLE, { lat: -33.9, lon: 151.2 }]) {
        const retour = versPosition(versPixel(p, zoom), zoom);
        proche(retour.lat, p.lat, 1e-9);
        proche(retour.lon, p.lon, 1e-9);
      }
    }
  });

  test("les pôles ne font pas partir la carte à l'infini", () => {
    const pole = versPixel({ lat: 90, lon: 0 }, 5);
    assert.ok(Number.isFinite(pole.y));
    proche(pole.y, 0, 1e-6);
  });
});

describe("une position qu'on peut porter sur la carte", () => {
  test("deux nombres, dans leurs bornes", () => {
    assert.equal(estPosition(49.27, -0.7), true);
    assert.equal(estPosition("49.27", -0.7), false);
    assert.equal(estPosition(null, undefined), false);
    assert.equal(estPosition(Number.NaN, 2), false);
    assert.equal(estPosition(95, 2), false);
    assert.equal(estPosition(45, 181), false);
  });

  test("⚠️  (0, 0) est un champ jamais rempli, pas le golfe de Guinée", () => {
    assert.equal(estPosition(0, 0), false);
    assert.equal(estPosition(0, 2.3), true);
  });
});

describe("le cadre", () => {
  const vue = { centre: BAYEUX, zoom: 12 };

  test("le centre de la vue est au milieu du cadre", () => {
    const p = surEcran(BAYEUX, vue, ECRAN);
    proche(p.x, 400);
    proche(p.y, 300);
  });

  test("ce qui est sous un point du cadre y retombe", () => {
    const sous = sousEcran({ x: 123, y: 456 }, vue, ECRAN);
    const retour = surEcran(sous, vue, ECRAN);
    proche(retour.x, 123, 1e-6);
    proche(retour.y, 456, 1e-6);
  });

  test("Caen est à droite de Bayeux, un peu plus bas", () => {
    const p = surEcran(CAEN, vue, ECRAN);
    assert.ok(p.x > 400 && p.y > 300);
  });

  test("faire glisser la carte vers la droite emmène le centre vers l'ouest", () => {
    const apres = glisser(vue, 100, 0);
    assert.ok(apres.centre.lon < BAYEUX.lon);
    proche(apres.centre.lat, BAYEUX.lat, 1e-9);
    // Ce qui était au centre se retrouve 100 pixels à droite.
    proche(surEcran(BAYEUX, apres, ECRAN).x, 500, 1e-6);
  });

  test("faire glisser vers le bas emmène le centre vers le nord", () => {
    const apres = glisser(vue, 0, 80);
    assert.ok(apres.centre.lat > BAYEUX.lat);
    proche(surEcran(BAYEUX, apres, ECRAN).y, 380, 1e-6);
  });

  test("la carte ne sort pas du monde par le haut", () => {
    const apres = glisser({ centre: { lat: 84, lon: 0 }, zoom: 5 }, 0, 100_000);
    assert.ok(apres.centre.lat <= 85.06 && Number.isFinite(apres.centre.lat));
  });
});

describe("zoomer", () => {
  const vue = { centre: BAYEUX, zoom: 10 };

  test("⚠️  ce qui est sous le curseur y reste", () => {
    const ancre = { x: 650, y: 120 };
    const dessous = sousEcran(ancre, vue, ECRAN);
    const apres = zoomer(vue, 13, ancre, ECRAN);
    assert.equal(apres.zoom, 13);
    const retour = surEcran(dessous, apres, ECRAN);
    proche(retour.x, 650, 1e-6);
    proche(retour.y, 120, 1e-6);
  });

  test("zoomer au milieu ne déplace pas le centre", () => {
    const apres = zoomer(vue, 11, { x: 400, y: 300 }, ECRAN);
    proche(apres.centre.lat, BAYEUX.lat, 1e-9);
    proche(apres.centre.lon, BAYEUX.lon, 1e-9);
  });

  test("le zoom reste dans ses bornes, et rien ne bouge quand il n'a pas changé", () => {
    assert.equal(zoomer(vue, 99, { x: 0, y: 0 }, ECRAN).zoom, ZOOM_MAX);
    assert.equal(zoomer(vue, -4, { x: 0, y: 0 }, ECRAN).zoom, ZOOM_MIN);
    assert.equal(zoomer(vue, 10, { x: 10, y: 10 }, ECRAN), vue);
    assert.equal(bornerZoom(12.4), 12);
    assert.equal(bornerZoom(Number.NaN), ZOOM_MIN);
  });
});

describe("les tuiles qui couvrent le cadre", () => {
  test("elles le couvrent en entier, sans trou ni doublon", () => {
    const tuiles = tuilesVisibles({ centre: BAYEUX, zoom: 12 }, ECRAN);
    const gauche = Math.min(...tuiles.map((t) => t.gauche));
    const haut = Math.min(...tuiles.map((t) => t.haut));
    const droite = Math.max(...tuiles.map((t) => t.gauche + TUILE));
    const bas = Math.max(...tuiles.map((t) => t.haut + TUILE));
    assert.ok(gauche <= 0 && haut <= 0 && droite >= ECRAN.largeur && bas >= ECRAN.hauteur);
    assert.equal(new Set(tuiles.map((t) => `${t.gauche}:${t.haut}`)).size, tuiles.length);
    // 800 × 600 : quatre ou cinq colonnes, trois ou quatre lignes.
    assert.ok(tuiles.length >= 12 && tuiles.length <= 20, String(tuiles.length));
  });

  test("la tuile de Bayeux y est, posée là où Bayeux tombe", () => {
    const tuiles = tuilesVisibles({ centre: BAYEUX, zoom: 12 }, ECRAN);
    const t = tuiles.find((x) => x.x === 2040 && x.y === 1401);
    assert.ok(t, "la tuile 2040/1401 du niveau 12");
    assert.equal(t.z, 12);
    assert.ok(t.gauche <= 400 && t.gauche + TUILE > 400 && t.haut <= 300 && t.haut + TUILE > 300);
  });

  test("deux tuiles voisines se touchent au pixel près", () => {
    const tuiles = tuilesVisibles({ centre: { lat: 49.27653, lon: -0.70241 }, zoom: 15 }, { largeur: 777, hauteur: 555 });
    for (const t of tuiles) {
      assert.ok(Number.isInteger(t.gauche) && Number.isInteger(t.haut));
      const voisine = tuiles.find((v) => v.y === t.y && v.gauche === t.gauche + TUILE);
      if (voisine) assert.equal(voisine.x, (t.x + 1) % 2 ** 15);
    }
  });

  test("chaque tuile a sa clé, et la garde quand la carte glisse", () => {
    const vue = { centre: BAYEUX, zoom: 12 };
    const avant = tuilesVisibles(vue, ECRAN);
    assert.equal(new Set(avant.map((t) => t.cle)).size, avant.length, "deux images ne portent jamais la même clé");
    // Après un glissement de quarante pixels, la tuile de Bayeux est la même
    // image, déplacée : même clé, autre place — c'est ce qui évite de la recharger.
    const apres = tuilesVisibles(glisser(vue, 40, -25), ECRAN);
    const une = avant.find((t) => t.x === 2040 && t.y === 1401)!;
    const meme = apres.find((t) => t.x === 2040 && t.y === 1401)!;
    assert.equal(meme.cle, une.cle);
    assert.equal(meme.gauche - une.gauche, 40);
    assert.equal(meme.haut - une.haut, -25);
  });

  test("à très petit zoom, la même tuile paraît deux fois — sous deux clés", () => {
    const tuiles = tuilesVisibles({ centre: { lat: 0, lon: 0 }, zoom: 5 }, { largeur: 256 * 40, hauteur: 300 });
    assert.equal(new Set(tuiles.map((t) => t.cle)).size, tuiles.length);
    assert.ok(tuiles.filter((t) => t.x === 0 && t.y === 15).length >= 2, "le monde fait plus d'un tour dans un cadre aussi large");
  });

  test("le monde se répète d'est en ouest, jamais du nord au sud", () => {
    const tuiles = tuilesVisibles({ centre: { lat: 0, lon: 179.9 }, zoom: 5 }, ECRAN);
    assert.ok(tuiles.every((t) => t.x >= 0 && t.x < 32 && t.y >= 0 && t.y < 32));
    assert.ok(tuiles.some((t) => t.x === 31) && tuiles.some((t) => t.x === 0), "de part et d'autre de la ligne de changement de date");
    const auPole = tuilesVisibles({ centre: { lat: 85, lon: 0 }, zoom: 5 }, ECRAN);
    assert.ok(auPole.every((t) => t.y >= 0), "aucune ligne au-dessus du pôle");
  });

  test("l'adresse d'une tuile est celle de la Géoplateforme, sans clé", () => {
    const adresse = adresseTuile({ x: 2040, y: 1401, z: 12 });
    assert.ok(adresse.startsWith("https://data.geopf.fr/wmts?"));
    assert.match(adresse, /LAYER=GEOGRAPHICALGRIDSYSTEMS\.PLANIGNV2/);
    assert.match(adresse, /TILEMATRIXSET=PM&TILEMATRIX=12&TILEROW=1401&TILECOL=2040$/);
    assert.doesNotMatch(adresse, /apikey|key=/i);
  });
});

describe("cadrer des points", () => {
  test("Bayeux et Caen tiennent dans le cadre, marge comprise", () => {
    const vue = cadrer([BAYEUX, CAEN], ECRAN)!;
    for (const p of [BAYEUX, CAEN]) {
      const e = surEcran(p, vue, ECRAN);
      assert.ok(e.x >= 48 && e.x <= 752 && e.y >= 48 && e.y <= 552, JSON.stringify(e));
    }
    // Et au niveau le plus serré qui les montre tous les deux.
    const plusPres = { centre: vue.centre, zoom: vue.zoom + 1 };
    const a = surEcran(BAYEUX, plusPres, ECRAN);
    const b = surEcran(CAEN, plusPres, ECRAN);
    assert.ok(Math.abs(a.x - b.x) > 704 || Math.abs(a.y - b.y) > 504, "un niveau de plus les ferait sortir");
  });

  test("le centre est au milieu de l'IMAGE, pas des degrés", () => {
    const vue = cadrer([BAYEUX, MARSEILLE], ECRAN)!;
    const a = surEcran(BAYEUX, vue, ECRAN);
    const b = surEcran(MARSEILLE, vue, ECRAN);
    proche((a.y + b.y) / 2, 300, 1e-6);
    proche((a.x + b.x) / 2, 400, 1e-6);
  });

  test("un seul point : le niveau d'une ville, pas d'un toit", () => {
    const vue = cadrer([BAYEUX], ECRAN)!;
    assert.equal(vue.zoom, 13);
    proche(vue.centre.lat, BAYEUX.lat, 1e-9);
    assert.equal(cadrer([BAYEUX, BAYEUX], ECRAN)!.zoom, 13);
    assert.equal(cadrer([BAYEUX], ECRAN, { zoomSeul: 16 })!.zoom, 16);
  });

  test("la France entière ne descend pas sous le zoom minimal", () => {
    const vue = cadrer([{ lat: 51, lon: -5 }, { lat: 41.3, lon: 9.6 }, { lat: -21, lon: 55.5 }], { largeur: 320, hauteur: 240 })!;
    assert.equal(vue.zoom, ZOOM_MIN);
  });

  test("aucun point, ou un cadre sans taille : rien à cadrer", () => {
    assert.equal(cadrer([], ECRAN), null);
    assert.equal(cadrer([BAYEUX], { largeur: 0, hauteur: 0 }), null);
    assert.deepEqual(FRANCE.zoom, 6);
  });
});

describe("regrouper ce qui se touche", () => {
  const points = [
    { nom: "a", ...BAYEUX },
    { nom: "b", lat: BAYEUX.lat + 0.0004, lon: BAYEUX.lon + 0.0004 },
    { nom: "c", ...CAEN },
    { nom: "d", ...MARSEILLE },
  ];
  const position = (p: { lat: number; lon: number }) => ({ lat: p.lat, lon: p.lon });

  test("vue de loin, Bayeux et Caen ne font qu'un rond ; Marseille reste à part", () => {
    const groupes = regrouper(points, position, 6);
    assert.equal(groupes.length, 2);
    assert.deepEqual(groupes.map((g) => g.membres.length).sort(), [1, 3]);
  });

  test("de près, chacun a son rond", () => {
    assert.equal(regrouper(points, position, 18).length, 4);
  });

  test("personne n'est perdu ni compté deux fois", () => {
    for (const zoom of [5, 8, 11, 14, 17, 19]) {
      const membres = regrouper(points, position, zoom).flatMap((g) => g.membres.map((m) => m.nom));
      assert.deepEqual(membres.sort(), ["a", "b", "c", "d"], `zoom ${zoom}`);
    }
  });

  test("le rond se pose au barycentre de ses membres", () => {
    const [groupe] = regrouper(points.slice(0, 2), position, 10);
    assert.equal(groupe.membres.length, 2);
    proche(groupe.position.lat, BAYEUX.lat + 0.0002, 1e-5);
    proche(groupe.position.lon, BAYEUX.lon + 0.0002, 1e-5);
  });

  test("⚠️  au dernier niveau, seul ce qui est au MÊME endroit reste groupé", () => {
    // Deux points à vingt pixels l'un de l'autre, posés exprès dans la MÊME
    // case de quarante-quatre pixels : un niveau plus haut, ils feraient un
    // seul rond. Au dernier niveau il n'y a plus de zoom pour les séparer.
    const p = versPixel(BAYEUX, ZOOM_MAX);
    const coin = { x: Math.floor(p.x / 44) * 44, y: Math.floor(p.y / 44) * 44 };
    const ici = versPosition({ x: coin.x + 5, y: coin.y + 5 }, ZOOM_MAX);
    const aCote = versPosition({ x: coin.x + 25, y: coin.y + 5 }, ZOOM_MAX);
    const voisins = [{ nom: "x", ...ici }, { nom: "y", ...aCote }, { nom: "z", ...ici }];
    const groupes = regrouper(voisins, position, ZOOM_MAX);
    assert.deepEqual(groupes.map((g) => g.membres.map((m) => m.nom).join("")).sort(), ["xz", "y"]);
    // La même paire, regroupée par la grille ordinaire : c'est bien elle qui les sépare.
    assert.equal(regrouper(voisins, position, ZOOM_MAX - 1, 44 * 4).length, 1);
  });

  test("un groupe ne change pas quand on fait glisser la carte : il ne dépend que du zoom", () => {
    const une = regrouper(points, position, 9).map((g) => g.membres.map((m) => m.nom).join(""));
    const autre = regrouper([...points].reverse(), position, 9).map((g) => g.membres.map((m) => m.nom).sort().join(""));
    assert.deepEqual(une.map((s) => [...s].sort().join("")).sort(), autre.sort());
  });
});
