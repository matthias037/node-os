import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  ESSAIS_PAR_TUILE,
  NIVEAU_MAX_DES_TUILES,
  PROTOCOLE_DU_PLAN,
  STYLE_DU_PLAN,
  TuileRefusee,
  aRedemander,
  adresseReelle,
  chargerLaTuile,
  niveauDuZoom,
  preparerLeStyle,
  zoomDuNiveau,
} from "@/lib/carte/fond";
import { TUILE, ZOOM_MAX, ZOOM_MIN, regrouper, versPixel, type Position } from "@/lib/carte/mercator";
import {
  contient,
  coteDuRond,
  dans,
  elargir,
  emprise,
  fenetreSur,
  margesTenables,
  niveauDeRegroupement,
  partsDAnneau,
  rassembler,
  separables,
  zoomDOuverture,
  type Emprise,
  type Rond,
} from "@/lib/carte/ronds";

/**
 * La carte vectorielle du CRM (12/10/2026) : ce qui se calcule sans navigateur —
 * les ronds, le fond de l'IGN et son chargeur de tuiles — puis ce que les deux
 * composants doivent garder, relu dans leur source.
 *
 * Retour du propriétaire sur la première carte, le jour de sa mise en ligne :
 * « pas du tout fluide et pas belle du tout ».
 */

const BAYEUX = { lat: 49.2765, lon: -0.7024 };
const CAEN = { lat: 49.1829, lon: -0.3707 };
const MARSEILLE = { lat: 43.2965, lon: 5.3698 };
const identite = (p: Position) => p;
const lire = (chemin: string) => readFileSync(path.resolve(import.meta.dirname, "..", chemin), "utf8");

/** Un hasard à graine : les nuages de points se rejouent à l'identique. */
function hasard(graine: number): () => number {
  let etat = graine >>> 0;
  return () => {
    etat = (Math.imul(etat, 1664525) + 1013904223) >>> 0;
    return etat / 4294967296;
  };
}

/** Des points autour de plusieurs villes, serrés au centre, épars autour. */
function nuage(nombre: number, graine: number): (Position & { id: number })[] {
  const tirer = hasard(graine);
  const villes = [BAYEUX, CAEN, { lat: 49.1157, lon: -1.0906 }, { lat: 48.8566, lon: 2.3522 }, MARSEILLE];
  return Array.from({ length: nombre }, (_, id) => {
    const ville = villes[Math.floor(tirer() * villes.length)];
    const rayon = tirer() ** 2 * 0.2;
    const angle = tirer() * Math.PI * 2;
    return { id, lat: ville.lat + rayon * Math.sin(angle) * 0.65, lon: ville.lon + rayon * Math.cos(angle) };
  });
}

const ecartEnPixels = (a: Position, b: Position, niveau: number) => {
  const pa = versPixel(a, niveau);
  const pb = versPixel(b, niveau);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y);
};

/** Ce qui identifie un regroupement, quel que soit l'ordre des points reçus. */
const empreinte = (ronds: Rond<{ id: number }>[]) =>
  ronds
    .map((r) => `${r.cle}=${r.membres.map((m) => m.id).sort((a, b) => a - b).join(",")}`)
    .sort()
    .join(" | ");

describe("le niveau auquel on regroupe", () => {
  test("⚠️  l'entier du DESSOUS : des ronds trop écartés se lisent, des ronds trop serrés se recouvrent", () => {
    assert.equal(niveauDeRegroupement(9), 9);
    assert.equal(niveauDeRegroupement(9.4), 9);
    assert.equal(niveauDeRegroupement(9.99), 9);
    assert.equal(niveauDeRegroupement(10), 10);
  });

  test("un zoom arrivé à 10 par une animation vaut 10, pas 9", () => {
    // 9,999 999 999 9 : ce que rend une interpolation qui se termine sur 10.
    assert.equal(niveauDeRegroupement(10 - 1e-10), 10);
  });

  test("il reste dans la grille, et un zoom illisible ne casse rien", () => {
    assert.equal(niveauDeRegroupement(-3), 0);
    assert.equal(niveauDeRegroupement(40), ZOOM_MAX);
    assert.equal(niveauDeRegroupement(Number.NaN), 0);
  });
});

describe("rassembler les points en ronds", () => {
  test("vue de loin, Bayeux et Caen ne font qu'un rond ; Marseille reste à part", () => {
    const ronds = rassembler([BAYEUX, CAEN, MARSEILLE], identite, 6);
    assert.equal(ronds.length, 2);
    assert.deepEqual(ronds.map((r) => r.membres.length).sort(), [1, 2]);
  });

  test("de près, chacun a son rond", () => {
    assert.equal(rassembler([BAYEUX, CAEN, MARSEILLE], identite, 12).length, 3);
  });

  /** Deux points à la même latitude, à `ecart` pixels l'un de l'autre, à cheval sur un trait de la grille. */
  function aChevalSurUnTrait(niveau: number, ecart: number, pas = 56): [Position, Position] {
    const base = versPixel(BAYEUX, niveau);
    // Un trait de rang IMPAIR : il n'est pas un trait d'une grille deux fois plus large.
    const rang = Math.ceil(base.x / pas) | 1;
    const trait = rang * pas;
    const monde = TUILE * 2 ** niveau;
    const lon = (x: number) => (x / monde) * 360 - 180;
    return [
      { lat: BAYEUX.lat, lon: lon(trait - ecart / 2) },
      { lat: BAYEUX.lat, lon: lon(trait + ecart / 2) },
    ];
  }

  test("⚠️  deux points de part et d'autre d'un trait de la grille : UN rond, là où la première carte en posait deux", () => {
    const [a, b] = aChevalSurUnTrait(12, 10);
    assert.ok(ecartEnPixels(a, b, 12) < 11, "les deux points sont à dix pixels l'un de l'autre");
    assert.equal(regrouper([a, b], identite, 12, 56).length, 2, "la grille seule les sépare");
    const ronds = rassembler([a, b], identite, 12);
    assert.equal(ronds.length, 1);
    // Et le rond fondu se pose entre les deux, pas sur l'un d'eux.
    const centre = versPixel(ronds[0].position, 12);
    const pa = versPixel(a, 12);
    const pb = versPixel(b, 12);
    assert.ok(Math.abs(centre.x - (pa.x + pb.x) / 2) < 1e-6 && Math.abs(centre.y - (pa.y + pb.y) / 2) < 1e-6);
  });

  test("⚠️  les plus gros d'abord : un bourg rassemble les deux écarts qui l'entourent", () => {
    // Trois cases en ligne, au niveau 12 : un écart à 40 px à gauche du bourg,
    // cinq pistes dans le bourg, un écart à 40 px à droite. Les deux écarts
    // sont à 80 px l'un de l'autre : seul le bourg peut les réunir. Servi en
    // premier, un écart prendrait le bourg — et laisserait l'autre dehors.
    const niveau = 12;
    const base = versPixel(BAYEUX, niveau);
    const trait = Math.ceil(base.x / 56) * 56;
    const monde = TUILE * 2 ** niveau;
    const en = (x: number) => ({ lat: BAYEUX.lat, lon: (x / monde) * 360 - 180 });
    const bourg = Array.from({ length: 5 }, () => en(trait + 28));
    const ronds = rassembler([en(trait - 12), ...bourg, en(trait + 68)], identite, niveau);
    assert.equal(ronds.length, 1);
    assert.equal(ronds[0].membres.length, 7);
  });

  test("l'écart qui décide : à 44 pixels un seul rond, à 48 deux", () => {
    assert.equal(rassembler(aChevalSurUnTrait(12, 44), identite, 12).length, 1);
    assert.equal(rassembler(aChevalSurUnTrait(12, 48), identite, 12).length, 2);
  });

  test("⚠️  chaque point est dans un rond, et un seul — à tous les niveaux", () => {
    const points = nuage(1500, 7);
    for (let niveau = ZOOM_MIN; niveau <= ZOOM_MAX; niveau += 1) {
      const ronds = rassembler(points, identite, niveau);
      const vus = ronds.flatMap((r) => r.membres.map((m) => m.id)).sort((a, b) => a - b);
      assert.equal(vus.length, points.length, `niveau ${niveau} : ${vus.length} places pour ${points.length} points`);
      assert.deepEqual(vus, points.map((p) => p.id), `niveau ${niveau}`);
    }
  });

  test("⚠️  aucun rond n'en recouvre un autre : jamais deux centres à moins de 46 pixels — 14 au dernier niveau", () => {
    for (const graine of [1, 2, 3]) {
      const points = nuage(1200, graine);
      for (let niveau = ZOOM_MIN; niveau <= ZOOM_MAX; niveau += 1) {
        const minimum = niveau === ZOOM_MAX ? 14 : 46;
        const ronds = rassembler(points, identite, niveau);
        const centres = ronds.map((r) => versPixel(r.position, niveau));
        // Rangés par abscisse : on ne compare que des voisins possibles.
        const ordre = centres.map((c, i) => ({ c, i })).sort((a, b) => a.c.x - b.c.x);
        for (let i = 0; i < ordre.length; i += 1) {
          for (let j = i + 1; j < ordre.length && ordre[j].c.x - ordre[i].c.x < minimum; j += 1) {
            const ecart = Math.hypot(ordre[j].c.x - ordre[i].c.x, ordre[j].c.y - ordre[i].c.y);
            assert.ok(ecart >= minimum - 1e-6, `graine ${graine}, niveau ${niveau} : deux ronds à ${ecart.toFixed(1)} px`);
          }
        }
      }
    }
  });

  test("des pistes serrées dans un bourg : au dernier niveau, celles qui se touchent sont réunies", () => {
    // Deux cents pistes dans un rayon de cent mètres : beaucoup se recouvrent.
    const tirer = hasard(21);
    const bourg = Array.from({ length: 200 }, (_, id) => ({ id, lat: BAYEUX.lat + (tirer() - 0.5) * 0.0018, lon: BAYEUX.lon + (tirer() - 0.5) * 0.0027 }));
    const ronds = rassembler(bourg, identite, ZOOM_MAX);
    assert.equal(ronds.reduce((s, r) => s + r.membres.length, 0), 200);
    assert.ok(ronds.some((r) => r.membres.length > 1), "aucune piste réunie : le nuage n'éprouve rien");
    assert.ok(ronds.length > 100, "presque toutes gardent leur pastille");
  });

  test("le rond se pose au barycentre de ses membres", () => {
    const [rond] = rassembler([BAYEUX, CAEN], identite, 6);
    const a = versPixel(BAYEUX, 6);
    const b = versPixel(CAEN, 6);
    const centre = versPixel(rond.position, 6);
    assert.ok(Math.abs(centre.x - (a.x + b.x) / 2) < 1e-6);
    assert.ok(Math.abs(centre.y - (a.y + b.y) / 2) < 1e-6);
  });

  test("l'ordre des points reçus n'y change rien", () => {
    const points = nuage(600, 11);
    const tirer = hasard(99);
    const melanges = [...points].sort(() => tirer() - 0.5);
    for (const niveau of [6, 9, 12, 15]) {
      assert.equal(empreinte(rassembler(melanges, identite, niveau)), empreinte(rassembler(points, identite, niveau)), `niveau ${niveau}`);
    }
  });

  test("chaque rond a sa clé, et elle porte son niveau", () => {
    const ronds = rassembler(nuage(800, 5), identite, 10);
    assert.equal(new Set(ronds.map((r) => r.cle)).size, ronds.length);
    assert.ok(ronds.every((r) => r.cle.startsWith("10/")));
  });

  test("⚠️  au dernier niveau, seul ce qui est au MÊME endroit reste ensemble", () => {
    // Deux pistes à la même adresse, et une troisième quelques mètres plus loin.
    const voisin = { lat: BAYEUX.lat + 0.00003, lon: BAYEUX.lon };
    const ecart = ecartEnPixels(BAYEUX, voisin, ZOOM_MAX);
    assert.ok(ecart > 16 && ecart < 46, `le voisin est à ${ecart.toFixed(1)} px`);
    const ronds = rassembler([BAYEUX, { ...BAYEUX }, voisin], identite, ZOOM_MAX);
    assert.deepEqual(ronds.map((r) => r.membres.length).sort(), [1, 2]);
    // Un niveau plus haut, les trois ne font qu'un.
    assert.equal(rassembler([BAYEUX, { ...BAYEUX }, voisin], identite, ZOOM_MAX - 1).length, 1);
  });

  test("⚠️  au dernier niveau, deux pastilles qui se recouvriraient restent un rond : la seconde ne se laisserait pas toucher", () => {
    // À dix pixels l'une de l'autre — deux mètres —, de part et d'autre d'un trait de la grille fine.
    const [a, b] = aChevalSurUnTrait(ZOOM_MAX, 10, 16);
    assert.ok(Math.abs(ecartEnPixels(a, b, ZOOM_MAX) - 10) < 0.01);
    assert.equal(rassembler([a, b], identite, ZOOM_MAX).length, 1);
    assert.equal(separables([a, b]), false, "zoomer ne les séparera pas : il faut leur liste");
    // À vingt pixels, chacune a sa pastille.
    const [c, d] = aChevalSurUnTrait(ZOOM_MAX, 20, 16);
    assert.equal(rassembler([c, d], identite, ZOOM_MAX).length, 2);
    assert.equal(separables([c, d]), true);
    // L'écart qui décide, au pixel près : treize réunit, quinze sépare.
    assert.equal(rassembler(aChevalSurUnTrait(ZOOM_MAX, 13, 16), identite, ZOOM_MAX).length, 1);
    assert.equal(rassembler(aChevalSurUnTrait(ZOOM_MAX, 15, 16), identite, ZOOM_MAX).length, 2);
  });

  test("ces règles ne valent qu'au DERNIER niveau : un cran plus haut, trente pixels font encore un rond", () => {
    assert.equal(rassembler(aChevalSurUnTrait(ZOOM_MAX - 1, 30), identite, ZOOM_MAX - 1).length, 1);
    assert.equal(rassembler(aChevalSurUnTrait(ZOOM_MAX, 30, 16), identite, ZOOM_MAX).length, 2);
  });

  test("un niveau hors de la grille y est ramené", () => {
    assert.ok(rassembler([BAYEUX], identite, 2)[0].cle.startsWith(`${ZOOM_MIN}/`));
    assert.ok(rassembler([BAYEUX], identite, 99)[0].cle.startsWith(`${ZOOM_MAX}/`));
  });

  test("aucun point : aucun rond", () => {
    assert.deepEqual(rassembler([], identite, 10), []);
  });
});

describe("un rond peut-il encore s'ouvrir ?", () => {
  test("des points à des endroits différents : oui, zoomer les sépare", () => {
    assert.equal(separables([BAYEUX, CAEN]), true);
    assert.equal(separables([BAYEUX, { lat: BAYEUX.lat + 0.0001, lon: BAYEUX.lon }]), true);
  });

  test("⚠️  au même endroit — le centre d'une commune, une même adresse : non, il faut leur liste", () => {
    assert.equal(separables([BAYEUX, { ...BAYEUX }, { ...BAYEUX }]), false);
    assert.equal(separables([BAYEUX]), false);
    assert.equal(separables([]), false);
  });

  test("un rond touché avance toujours d'au moins un cran, sans dépasser le plafond", () => {
    // Le cadrage demande plus : on le suit.
    assert.equal(zoomDOuverture(8, 12.4, 18), 12.4);
    // Des points serrés tiennent déjà dans le cadre : un cran quand même.
    assert.equal(zoomDOuverture(8, 7.2, 18), 9);
    assert.equal(zoomDOuverture(8, 8, 18), 9);
    // Jamais au-delà du plafond.
    assert.equal(zoomDOuverture(17.6, 22, 18), 18);
    assert.equal(zoomDOuverture(17.6, 12, 18), 18);
    // Un cadrage que la carte n'a pas su calculer.
    assert.equal(zoomDOuverture(8, Number.NaN, 18), 9);
  });
});

describe("l'emprise, et la fenêtre des ronds tenus à jour", () => {
  const vue: Emprise = { ouest: -1, sud: 49, est: 0, nord: 49.5 };

  test("le plus petit rectangle qui contient les positions", () => {
    assert.deepEqual(emprise([BAYEUX, CAEN, MARSEILLE]), { ouest: BAYEUX.lon, est: MARSEILLE.lon, sud: MARSEILLE.lat, nord: BAYEUX.lat });
    assert.equal(emprise([]), null);
  });

  test("élargir, contenir, être dedans", () => {
    const large = elargir(vue, 0.5);
    assert.deepEqual(large, { ouest: -1.5, est: 0.5, sud: 48.75, nord: 49.75 });
    assert.equal(contient(large, vue), true);
    assert.equal(contient(vue, large), false);
    assert.equal(dans(vue, BAYEUX), true);
    assert.equal(dans(vue, MARSEILLE), false);
  });

  test("un seul côté qui dépasse suffit : chacun des quatre est regardé", () => {
    const milieu = { lat: 49.25, lon: -0.5 };
    assert.equal(dans(vue, milieu), true);
    for (const [cote, hors, debord] of [
      ["ouest", { lat: 49.25, lon: -1.2 }, { ...vue, ouest: -1.2 }],
      ["est", { lat: 49.25, lon: 0.2 }, { ...vue, est: 0.2 }],
      ["sud", { lat: 48.9, lon: -0.5 }, { ...vue, sud: 48.9 }],
      ["nord", { lat: 49.6, lon: -0.5 }, { ...vue, nord: 49.6 }],
    ] as const) {
      assert.equal(dans(vue, hors), false, `un point sorti par l'${cote}`);
      assert.equal(contient(vue, debord), false, `une vue qui déborde par l'${cote}`);
    }
    // Les bords en font partie.
    assert.equal(dans(vue, { lat: vue.nord, lon: vue.est }), true);
    assert.equal(contient(vue, vue), true);
  });

  test("la première fenêtre déborde de la vue", () => {
    const fenetre = fenetreSur(vue, null);
    assert.equal(contient(fenetre, vue), true);
    assert.ok(fenetre.ouest < vue.ouest && fenetre.est > vue.est && fenetre.sud < vue.sud && fenetre.nord > vue.nord);
  });

  test("⚠️  tant que la vue y reste, c'est la MÊME fenêtre : rien n'est rendu à nouveau pendant un glissement", () => {
    const fenetre = fenetreSur(vue, null);
    const glissee: Emprise = { ouest: -1.1, est: -0.1, sud: 49.02, nord: 49.52 };
    assert.equal(fenetreSur(glissee, fenetre), fenetre);
  });

  test("la vue en sort : une fenêtre neuve, autour d'elle", () => {
    const fenetre = fenetreSur(vue, null);
    const partie: Emprise = { ouest: 1, est: 2, sud: 49, nord: 49.5 };
    const suivante = fenetreSur(partie, fenetre);
    assert.notEqual(suivante, fenetre);
    assert.equal(contient(suivante, partie), true);
  });

  test("⚠️  elle se resserre quand on zoome : sans cela, la France entière reste à l'écran derrière une rue", () => {
    const france = fenetreSur({ ouest: -5, est: 8, sud: 42, nord: 51 }, null);
    const rue: Emprise = { ouest: -0.71, est: -0.7, sud: 49.275, nord: 49.28 };
    assert.equal(contient(france, rue), true, "la rue est bien dans la fenêtre de la France");
    const suivante = fenetreSur(rue, france);
    assert.notEqual(suivante, france);
    assert.ok(suivante.est - suivante.ouest < 0.1);
  });

  test("elle n'est pas refaite à chaque image d'un zoom : il faut s'être approché de deux tiers de cran", () => {
    const fenetre = fenetreSur(vue, null);
    // Un tiers de cran : la vue a rétréci d'un cinquième. La fenêtre tient.
    const unPeu: Emprise = { ouest: -0.9, est: -0.1, sud: 49.05, nord: 49.45 };
    assert.equal(fenetreSur(unPeu, fenetre), fenetre);
    // Un cran entier : la vue a rétréci de moitié. La fenêtre est resserrée.
    const unCran: Emprise = { ouest: -0.75, est: -0.25, sud: 49.125, nord: 49.375 };
    assert.notEqual(fenetreSur(unCran, fenetre), fenetre);
  });
});

describe("ce que montre un rond", () => {
  test("un anneau : la couleur la plus nombreuse d'abord, et le tour entier", () => {
    const parts = partsDAnneau(["#30a46c", "#3e63dd", "#30a46c", "#f76b15", "#30a46c", "#3e63dd"]);
    assert.deepEqual(
      parts.map((p) => p.teinte),
      ["#30a46c", "#3e63dd", "#f76b15"],
    );
    assert.deepEqual(
      parts.map((p) => p.part),
      [3 / 6, 2 / 6, 1 / 6],
    );
    assert.ok(Math.abs(parts.reduce((s, p) => s + p.part, 0) - 1) < 1e-12);
  });

  test("chaque part commence où finit la précédente", () => {
    const parts = partsDAnneau(["a", "b", "a", "c", "a", "b"]);
    assert.deepEqual(
      parts.map((p) => p.debut),
      [0, 3 / 6, 5 / 6],
    );
  });

  test("à égalité, l'ordre des teintes : deux ronds de même composition se dessinent pareil", () => {
    assert.deepEqual(
      partsDAnneau(["#b", "#a", "#c"]).map((p) => p.teinte),
      partsDAnneau(["#c", "#b", "#a"]).map((p) => p.teinte),
    );
  });

  test("une seule couleur : un anneau plein", () => {
    assert.deepEqual(partsDAnneau(["#3e63dd", "#3e63dd"]), [{ teinte: "#3e63dd", part: 1, debut: 0 }]);
  });

  test("le rond grossit avec ce qu'il contient, sans jamais devenir une tache", () => {
    const cotes = [1, 2, 9, 10, 49, 50, 199, 200, 5000].map(coteDuRond);
    assert.deepEqual(cotes, [18, 36, 36, 42, 42, 48, 48, 54, 54]);
    assert.ok(cotes.every((c, i) => i === 0 || c >= cotes[i - 1]));
  });
});

describe("les marges d'un cadrage", () => {
  const marges = { haut: 72, droite: 84, bas: 72, gauche: 292 };

  test("sur un grand cadre, elles sont gardées telles quelles", () => {
    assert.deepEqual(margesTenables(marges, { largeur: 1120, hauteur: 768 }), marges);
  });

  test("⚠️  sur un téléphone, elles ne prennent jamais plus de la moitié d'un côté — sinon la carte refuse de cadrer", () => {
    const cadre = { largeur: 360, hauteur: 512 };
    const m = margesTenables(marges, cadre);
    assert.ok(m.gauche + m.droite <= cadre.largeur / 2);
    assert.ok(m.haut + m.bas <= cadre.hauteur / 2);
    // La proportion entre les deux côtés est gardée : la légende reste à gauche.
    assert.ok(m.gauche > m.droite * 3);
    // La hauteur avait la place : elle n'est pas touchée.
    assert.equal(m.haut, 72);
  });

  test("un cadre sans taille, des marges négatives : rien de négatif n'en sort", () => {
    assert.deepEqual(margesTenables(marges, { largeur: 0, hauteur: 0 }), { haut: 0, droite: 0, bas: 0, gauche: 0 });
    assert.deepEqual(margesTenables({ haut: -10, droite: 20, bas: -5, gauche: 20 }, { largeur: 400, hauteur: 400 }), {
      haut: 0,
      droite: 20,
      bas: 0,
      gauche: 20,
    });
  });
});

describe("le fond vectoriel de l'IGN", () => {
  /** La forme du style que publie la Géoplateforme (relevée le 12/10/2026), réduite à trois calques. */
  const styleIgn = () => ({
    version: 8,
    name: "PLAN IGN",
    glyphs: "https://data.geopf.fr/annexes/ressources/vectorTiles/fonts/{fontstack}/{range}.pbf",
    sprite: "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/sprite/PlanIgn",
    sources: {
      plan_ign: {
        type: "vector",
        tiles: ["https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf"],
        url: "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json",
        scheme: "xyz",
      },
    },
    layers: [
      { id: "bckgrd", type: "fill", source: "plan_ign", "source-layer": "fond_opaque" },
      { id: "routes", type: "line", source: "plan_ign", "source-layer": "routier_route" },
      { id: "noms", type: "symbol", source: "plan_ign", "source-layer": "toponyme_localite_ponc" },
    ],
  });

  test("⚠️  les deux façons de compter les niveaux : la carte en tuiles de 512 a un cran de retard", () => {
    for (const zoom of [4, 9, 12.5, 18]) {
      // Même taille du monde, en pixels, des deux côtés.
      assert.equal(512 * 2 ** zoom, TUILE * 2 ** niveauDuZoom(zoom));
      assert.equal(zoomDuNiveau(niveauDuZoom(zoom)), zoom);
    }
    // Les bornes de la carte sont celles de la grille de l'IGN, un cran plus bas.
    assert.equal(zoomDuNiveau(ZOOM_MAX), NIVEAU_MAX_DES_TUILES);
  });

  test("le style vient de la Géoplateforme, sans clé", () => {
    assert.match(STYLE_DU_PLAN, /^https:\/\/data\.geopf\.fr\/annexes\/ressources\/vectorTiles\/styles\/PLAN\.IGN\/[a-z_]+\.json$/);
    assert.doesNotMatch(STYLE_DU_PLAN, /key=|apikey|token/i);
  });

  test("⚠️  les tuiles ne sont pas demandées au-delà du niveau 18 : le service n'en a pas", () => {
    const style = preparerLeStyle(styleIgn());
    assert.ok(style);
    assert.equal(style.sources.plan_ign.maxzoom, 18);
    // Un style qui annoncerait moins est cru ; un style qui annoncerait plus ne l'est pas.
    const moins = styleIgn();
    (moins.sources.plan_ign as Record<string, unknown>).maxzoom = 14;
    assert.equal(preparerLeStyle(moins)?.sources.plan_ign.maxzoom, 14);
    const plus = styleIgn();
    (plus.sources.plan_ign as Record<string, unknown>).maxzoom = 22;
    assert.equal(preparerLeStyle(plus)?.sources.plan_ign.maxzoom, 18);
  });

  test("⚠️  la fiche qui décrit les tuiles n'est pas demandée : une panne de moins", () => {
    const style = preparerLeStyle(styleIgn());
    assert.ok(style);
    assert.equal("url" in style.sources.plan_ign, false);
  });

  test("une source qui n'a QUE sa fiche la garde : sans elle, plus aucune tuile", () => {
    const recu = styleIgn();
    delete (recu.sources.plan_ign as Record<string, unknown>).tiles;
    const style = preparerLeStyle(recu);
    assert.equal(style?.sources.plan_ign.url, "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json");
  });

  test("les tuiles passent par notre chargeur : seul le préfixe de leur adresse change", () => {
    const style = preparerLeStyle(styleIgn());
    assert.deepEqual(style?.sources.plan_ign.tiles, [`${PROTOCOLE_DU_PLAN}://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf`]);
    assert.equal(adresseReelle(`${PROTOCOLE_DU_PLAN}://data.geopf.fr/tms/1.0.0/PLAN.IGN/12/2040/1401.pbf`), "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/12/2040/1401.pbf");
    // Une adresse qui n'est pas à notre protocole n'est pas touchée.
    assert.equal(adresseReelle("https://data.geopf.fr/x.pbf"), "https://data.geopf.fr/x.pbf");
  });

  test("le reste est celui de l'IGN : calques, polices, pictogrammes", () => {
    const recu = styleIgn();
    const style = preparerLeStyle(recu);
    assert.ok(style);
    assert.deepEqual(style.layers, recu.layers);
    assert.equal(style.glyphs, recu.glyphs);
    assert.equal(style.sprite, recu.sprite);
    assert.equal(style.sources.plan_ign.scheme, "xyz");
  });

  test("le style reçu n'est pas modifié", () => {
    const recu = styleIgn();
    const avant = JSON.stringify(recu);
    preparerLeStyle(recu);
    assert.equal(JSON.stringify(recu), avant);
  });

  test("une source qui n'est pas en tuiles vectorielles n'est pas touchée", () => {
    const recu = styleIgn() as ReturnType<typeof styleIgn> & { sources: Record<string, unknown> };
    recu.sources.ombrage = { type: "raster", tiles: ["https://exemple.test/{z}/{x}/{y}.png"], maxzoom: 20 };
    assert.deepEqual(preparerLeStyle(recu)?.sources.ombrage, { type: "raster", tiles: ["https://exemple.test/{z}/{x}/{y}.png"], maxzoom: 20 });
  });

  test("⚠️  ce qui n'est pas un style est refusé — la carte passe alors aux images, au lieu d'un cadre vide", () => {
    assert.equal(preparerLeStyle(null), null);
    assert.equal(preparerLeStyle("<html>Service indisponible</html>"), null);
    assert.equal(preparerLeStyle({ ...styleIgn(), version: 7 }), null);
    assert.equal(preparerLeStyle({ ...styleIgn(), layers: [] }), null);
    assert.equal(preparerLeStyle({ ...styleIgn(), layers: "aucun" }), null);
    assert.equal(preparerLeStyle({ ...styleIgn(), sources: null }), null);
    assert.equal(preparerLeStyle({ ...styleIgn(), sources: { plan_ign: null } }), null);
    // Aucune source de tuiles : rien ne se dessinerait.
    assert.equal(preparerLeStyle({ ...styleIgn(), sources: { fond: { type: "raster" } } }), null);
  });
});

describe("charger une tuile, et insister quand le service se trompe", () => {
  const ADRESSE = `${PROTOCOLE_DU_PLAN}://data.geopf.fr/tms/1.0.0/PLAN.IGN/12/2040/1401.pbf`;
  const tuile = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "cache-control": "private, max-age=1814400" } });
  const refus = (code: number) => new Response("<TileMapServerError/>", { status: code });

  /** Un service écrit d'avance : chaque demande reçoit la réponse suivante. */
  function service(reponses: (Response | Error)[]) {
    const demandes: { adresse: string; init: RequestInit }[] = [];
    const pauses: number[] = [];
    return {
      demandes,
      pauses,
      options: {
        demander: async (adresse: string, init: RequestInit) => {
          demandes.push({ adresse, init });
          const r = reponses[demandes.length - 1];
          if (!r) throw new Error("demande de trop");
          if (r instanceof Error) throw r;
          return r;
        },
        attendre: async (ms: number) => {
          pauses.push(ms);
        },
      },
    };
  }

  test("une tuile qui arrive : une seule demande, à la vraie adresse", async () => {
    const s = service([tuile()]);
    const recue = await chargerLaTuile(ADRESSE, s.options);
    assert.deepEqual([...new Uint8Array(recue.data)], [1, 2, 3]);
    assert.equal(recue.cacheControl, "private, max-age=1814400");
    assert.equal(s.demandes.length, 1);
    assert.equal(s.demandes[0].adresse, "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/12/2040/1401.pbf");
    assert.equal(s.demandes[0].init.cache, "default");
    assert.deepEqual(s.pauses, []);
  });

  test("⚠️  l'IGN n'apprend pas de quel espace vient la demande", async () => {
    const s = service([refus(400), tuile()]);
    await chargerLaTuile(ADRESSE, s.options);
    assert.deepEqual(
      s.demandes.map((d) => d.init.referrerPolicy),
      ["no-referrer", "no-referrer"],
    );
  });

  test("⚠️  « Layer PLAN.IGN unknown » (400) sur une tuile qui existe : elle est redemandée, SANS ce que le navigateur a gardé", async () => {
    const s = service([refus(400), tuile()]);
    const recue = await chargerLaTuile(ADRESSE, s.options);
    assert.equal(recue.data.byteLength, 3);
    assert.equal(s.demandes.length, 2);
    // Le refus arrive avec 21 jours de conservation : relire le cache le rendrait encore.
    assert.equal(s.demandes[1].init.cache, "reload");
    assert.deepEqual(s.pauses, [200]);
  });

  test("⚠️  un 404 n'est PAS redemandé : « rien ici » — la mer, un pays voisin", async () => {
    const s = service([refus(404), tuile()]);
    await assert.rejects(
      () => chargerLaTuile(ADRESSE, s.options),
      (e: unknown) => e instanceof TuileRefusee && e.code === 404 && e.adresse.startsWith("https://"),
    );
    assert.equal(s.demandes.length, 1);
  });

  test("trois refus : on renonce, en disant le dernier", async () => {
    const s = service([refus(400), refus(503), refus(400), tuile()]);
    await assert.rejects(
      () => chargerLaTuile(ADRESSE, s.options),
      (e: unknown) => e instanceof TuileRefusee && e.code === 400,
    );
    assert.equal(s.demandes.length, ESSAIS_PAR_TUILE);
    assert.equal(ESSAIS_PAR_TUILE, 3);
    // La deuxième demande attend peu, la troisième davantage.
    assert.deepEqual(s.pauses, [200, 600]);
  });

  test("le réseau qui lâche est redemandé comme un refus", async () => {
    const s = service([new TypeError("Failed to fetch"), tuile()]);
    assert.equal((await chargerLaTuile(ADRESSE, s.options)).data.byteLength, 3);
    assert.equal(s.demandes.length, 2);
    const jamais = service([new TypeError("x"), new TypeError("x"), new TypeError("x")]);
    await assert.rejects(
      () => chargerLaTuile(ADRESSE, jamais.options),
      (e: unknown) => e instanceof TuileRefusee && e.code === 0,
    );
    // Un refus, puis le réseau : c'est le dernier échec qu'on dit.
    const puis = service([refus(400), new TypeError("x"), new TypeError("x")]);
    await assert.rejects(
      () => chargerLaTuile(ADRESSE, puis.options),
      (e: unknown) => e instanceof TuileRefusee && e.code === 0,
    );
    assert.equal(puis.demandes.length, 3);
  });

  test("⚠️  la carte a renoncé à cette tuile : on n'insiste pas", async () => {
    // Renoncement pendant la demande.
    const avorteur = new AbortController();
    const s = service([refus(400), tuile()]);
    const options = {
      ...s.options,
      signal: avorteur.signal,
      attendre: async () => {
        avorteur.abort();
      },
    };
    await assert.rejects(() => chargerLaTuile(ADRESSE, options), { name: "AbortError" });
    assert.equal(s.demandes.length, 1, "aucune nouvelle demande après le renoncement");

    // Renoncement avant même de commencer.
    const deja = new AbortController();
    deja.abort();
    const t = service([tuile()]);
    await assert.rejects(() => chargerLaTuile(ADRESSE, { ...t.options, signal: deja.signal }), { name: "AbortError" });
    assert.equal(t.demandes.length, 0);
  });

  test("une demande annulée en cours n'est pas prise pour une panne de réseau", async () => {
    const avorteur = new AbortController();
    const annulee = new DOMException("annulée", "AbortError");
    const demandes: string[] = [];
    await assert.rejects(
      () =>
        chargerLaTuile(ADRESSE, {
          signal: avorteur.signal,
          demander: async (adresse) => {
            demandes.push(adresse);
            avorteur.abort();
            throw annulee;
          },
          attendre: async () => {},
        }),
      (e: unknown) => e === annulee,
    );
    assert.equal(demandes.length, 1);
  });

  test("ce qui mérite d'insister, et ce qui ne le mérite pas", () => {
    for (const code of [400, 408, 429, 500, 502, 503, 504]) assert.equal(aRedemander(code), true, String(code));
    for (const code of [200, 204, 301, 401, 403, 404, 410]) assert.equal(aRedemander(code), false, String(code));
  });
});

describe("la carte vectorielle, relue dans sa source", () => {
  const carte = lire("src/components/carte/carte-vectorielle.tsx");
  const ecran = lire("src/components/crm/carte-pistes.tsx");
  const images = lire("src/components/carte/carte.tsx");

  test("⚠️  la bibliothèque n'est chargée que par qui ouvre une carte", () => {
    assert.match(carte, /await import\("maplibre-gl"\)/);
    // Hors de cet appel, seuls ses TYPES et sa feuille de style sont importés.
    const imports = carte.match(/^import .*from "maplibre-gl";$/gm) ?? [];
    assert.deepEqual(imports, ['import type { Map as CarteGL, StyleSpecification } from "maplibre-gl";']);
    assert.match(carte, /^import "maplibre-gl\/dist\/maplibre-gl\.css";$/m);
  });

  test("⚠️  une version EXACTE : cette bibliothèque dessine le fond de chaque carte", () => {
    const paquet = JSON.parse(lire("package.json")) as { dependencies: Record<string, string> };
    assert.match(paquet.dependencies["maplibre-gl"], /^\d+\.\d+\.\d+$/);
  });

  test("⚠️  elle ne s'ouvre pas : l'écran repasse aux images, jamais un cadre vide", () => {
    assert.match(carte, /\} catch \{\s+if \(!abandonnee\) dernier\.current\.onIndisponible\?\.\(\);/);
    assert.match(carte, /if \(!reponse\.ok\) throw new Error\(/);
    assert.match(carte, /const style = preparerLeStyle\(await reponse\.json\(\)\);\s+if \(!style\) throw new Error\(/);
    assert.match(carte, /const delai = window\.setTimeout\(\(\) => avorteur\.abort\(\), DELAI_DU_FOND\);/);
    assert.match(ecran, /onIndisponible=\{\(\) => setVectorielle\(false\)\}/);
    // Les liens (19/10/2026) suivent la carte de repli : mêmes traits, même repère.
    assert.match(ecran, /<Carte points=\{points\} choisis=\{ouvertes\} onChoisir=\{choisir\} hauteur="100%" origine=\{origine\} liens=\{liensSurCarte\}>/);
  });

  test("le fond dit d'où il vient, et ses demandes partent sans l'adresse de la page", () => {
    assert.match(carte, /© IGN — Géoplateforme/);
    assert.match(carte, /fetch\(STYLE_DU_PLAN, \{ signal: avorteur\.signal, referrerPolicy: "no-referrer" \}\)/);
    assert.match(carte, /transformRequest: \(url\) => \(\{ url, referrerPolicy: "no-referrer" \}\),/);
    // La mention est la nôtre : celle de la bibliothèque, repliable, est retirée.
    assert.match(carte, /attributionControl: false,/);
  });

  test("les tuiles passent par le chargeur qui insiste, et un refus garde son code", () => {
    assert.match(carte, /confierLesTuiles\(bibliotheque\);\s+instance = new bibliotheque\.Map\(\{/);
    assert.match(carte, /bibliotheque\.addProtocol\(PROTOCOLE_DU_PLAN, async \(demande, avorteur\) => \{/);
    assert.match(carte, /return await chargerLaTuile\(demande\.url, \{ signal: avorteur\.signal \}\);/);
    // Le 404 doit rester lisible de la bibliothèque : elle montre alors le niveau au-dessus.
    assert.match(carte, /if \(erreur instanceof TuileRefusee\) throw new bibliotheque\.AJAXError\(erreur\.code, "", erreur\.adresse, new Blob\(\)\);/);
  });

  test("un plan se lit le nord en haut, à plat", () => {
    assert.match(carte, /dragRotate: false,/);
    assert.match(carte, /pitchWithRotate: false,/);
    assert.match(carte, /touchPitch: false,/);
    assert.match(carte, /instance\.touchZoomRotate\.disableRotation\(\);/);
    assert.match(carte, /instance\.keyboard\.disableRotation\(\);/);
  });

  test("⚠️  les ronds sont regroupés à l'échelle AFFICHÉE : le cran d'écart entre les deux comptes est rendu", () => {
    assert.match(carte, /setNiveau\(niveauDeRegroupement\(niveauDuZoom\(zoom\)\)\);/);
    assert.match(carte, /const ZOOM_PLANCHER = zoomDuNiveau\(ZOOM_MIN\);\s+const ZOOM_PLAFOND = zoomDuNiveau\(ZOOM_MAX\);/);
    assert.match(carte, /minZoom: ZOOM_PLANCHER,\s+maxZoom: ZOOM_PLAFOND,/);
  });

  test("un glissement n'ouvre pas le rond sur lequel il se termine", () => {
    assert.match(carte, /function toucher\(rond: Rond<PointDeCarte>\) \{\s+if \(!carte \|\| vientDeGlisser\.current\) return;/);
    assert.match(carte, /carte\.on\("dragstart", surGlissement\);/);
  });

  test("la carte nue referme la fiche ; le clic d'un rond, qui remonte jusqu'à elle, non", () => {
    assert.match(carte, /if \(e\.originalEvent\.target === carte\.getCanvas\(\)\) dernier\.current\.onChoisir\?\.\(\[\]\);/);
  });

  test("un rond qui peut s'ouvrir s'ouvre ; au même endroit, il donne sa liste", () => {
    assert.match(carte, /if \(rond\.membres\.length > 1 && zoom < ZOOM_PLAFOND - 0\.01 && separables\(positions\)\) \{/);
    assert.match(carte, /zoom: zoomDOuverture\(zoom, camera\?\.zoom \?\? NaN, ZOOM_PLAFOND\),/);
    assert.match(carte, /onChoisir\?\.\(rond\.membres\.map\(\(m\) => m\.id\)\);/);
  });

  test("⚠️  une fois les pistes arrivées, la vue appartient à la personne : un filtre ne la déplace pas", () => {
    assert.match(carte, /if \(!carte \|\| !cadrageAuto\.current \|\| points\.length === 0\) return;/);
    assert.match(carte, /if \(!enCours\) cadrageAuto\.current = false;/);
    assert.match(carte, /if \(e\.originalEvent\) cadrageAuto\.current = false;/);
    assert.match(ecran, /enCours=\{placement !== null\}/);
  });

  test("les ronds sont de vrais boutons, nommés pour qui ne voit pas la carte", () => {
    assert.match(carte, /aria-label=\{seul \? rond\.membres\[0\]\.titre : `\$\{nombre\} fiches ici`\}/);
    assert.match(carte, /type="button"\s+aria-label=\{seul/);
  });

  test("la carte est rendue à la mémoire quand on quitte l'écran", () => {
    assert.match(carte, /return \(\) => \{\s+abandonnee = true;\s+window\.clearTimeout\(delai\);\s+avorteur\.abort\(\);\s+instance\?\.remove\(\);\s+\};/);
  });

  test("la carte en images, elle aussi, demande son fond sans l'adresse de la page", () => {
    assert.match(images, /<img\s+key=\{t\.cle\}\s+src=\{adresseTuile\(t\)\}[^>]*referrerPolicy="no-referrer"/);
  });

  test("sur la carte en images, la molette au-dessus d'un panneau fait défiler le panneau", () => {
    assert.match(images, /if \(e\.target instanceof Element && e\.target\.closest\("\[data-hors-carte\]"\)\) return;\s+e\.preventDefault\(\);/);
    assert.match(ecran, /<div data-hors-carte="" onPointerDown=\{\(e\) => e\.stopPropagation\(\)\} onDoubleClick=\{\(e\) => e\.stopPropagation\(\)\}/);
  });
});

describe("l'écran de la carte, refait", () => {
  const ecran = lire("src/components/crm/carte-pistes.tsx");
  const gabarit = lire("src/app/crm/layout.tsx");

  test("⚠️  la carte prend la hauteur de la fenêtre : ses mesures sont celles du gabarit du CRM", () => {
    // Sous 1024 px : une barre en haut (3,5 rem), une en bas (4,5 rem).
    assert.match(lire("src/components/crm/sidebar.tsx"), /sticky top-0 z-30 flex h-14 items-center/);
    assert.match(gabarit, /<main className="min-w-0 flex-1 px-4 pt-6 pb-\[calc\(4\.5rem\+env\(safe-area-inset-bottom,0px\)\)\] sm:px-6 lg:px-8 lg:pb-6">/);
    // Téléphone : d'un bord à l'autre, sous la barre du haut (3,5 + 4,5 = 8 rem).
    assert.match(ecran, /"-mx-4 -mt-6 h-\[calc\(100dvh-8rem-env\(safe-area-inset-bottom,0px\)\)\] min-h-\[22rem\] " \+/);
    // Tablette : barres, marges et titre. Ordinateur : marges et titre.
    assert.match(ecran, /"sm:mx-0 sm:mt-0 sm:h-\[calc\(100dvh-14\.75rem-env\(safe-area-inset-bottom,0px\)\)\] sm:min-h-\[26rem\] " \+/);
    assert.match(ecran, /"lg:h-\[calc\(100dvh-8\.25rem\)\]";/);
    // `dvh`, pas `vh` : sous la barre d'adresse d'un téléphone, 100vh dépasse la fenêtre.
    assert.doesNotMatch(ecran, /100vh/);
  });

  test("le chargement occupe le même cadre que la carte : rien ne saute à son arrivée", () => {
    assert.match(ecran, /<div role="status" aria-label="Lecture des pistes" className=\{`skeleton sm:rounded-2xl \$\{CADRE_DE_L_ECRAN\}`\} \/>/);
    assert.match(ecran, /cadre=\{CADRE_DE_L_ECRAN\}/);
  });

  test("⚠️  ce que la carte ne montre pas reste dit, à l'écran, sans rien ouvrir", () => {
    assert.match(ecran, /\{!tiroirOuvert && \(horsCarte > 0 \|\| resume\.aLaCommune > 0\) \? \(/);
    assert.match(ecran, /\{enNombre\(horsCarte\)\} pas sur la carte/);
    assert.match(ecran, /const horsCarte = sansVille\.length \+ resume\.introuvables;/);
    assert.match(ecran, /La liste dépasse 5 000 pistes : seules les 5 000 premières sont sur la carte\./);
  });

  test("sur un téléphone, un panneau à la fois", () => {
    assert.match(ecran, /const legendeOuverte = \(legendeVoulue \?\? large\) && \(large \|\| !tiroirOuvert\);/);
  });

  test("le tiroir ne se pose ni sur la légende, ni sous le bouton de l'assistant", () => {
    assert.match(ecran, /"sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-\[9\.5rem\] sm:max-h-\[calc\(100%-13\.5rem\)\] sm:w-80";/);
  });
});
