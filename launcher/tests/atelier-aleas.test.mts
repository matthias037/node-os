import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  CAUSES_D_ALEA,
  calculerRendement,
  dureeLisible,
  estCause,
  minutesParPieceDe,
  niveauDeTrs,
  reunir,
} from "@/lib/erp/aleas";

const H = 3_600_000;
const T0 = Date.parse("2026-10-26T06:00:00Z");

describe("aléas : les causes", () => {
  test("sept causes, codes uniques, dont les trois demandées", () => {
    const codes = CAUSES_D_ALEA.map((c) => c.code);
    assert.equal(new Set(codes).size, codes.length);
    for (const c of ["attente_matiere", "reglage", "panne"]) assert.ok(estCause(c));
    assert.ok(!estCause("n'importe quoi"));
    assert.ok(!estCause(undefined));
  });
});

describe("aléas : les intervalles", () => {
  test("deux opérateurs sur la même fiche ne doublent pas le temps", () => {
    assert.deepEqual(reunir([{ debut: 0, fin: 10 }, { debut: 5, fin: 20 }, { debut: 30, fin: 40 }]), [
      { debut: 0, fin: 20 },
      { debut: 30, fin: 40 },
    ]);
  });
});

describe("aléas : le TRS", () => {
  const fiches = [{ nom: "JC-1", poste: "Tour", minutesParPiece: 6 }];

  test("8 h engagées, 1 h d'attente matière, 60 bonnes et 5 rebutées à 6 min", () => {
    const r = calculerRendement({
      temps: [{ poste: "Tour", fiche: "JC-1", debut: T0, fin: T0 + 8 * H, bonnes: 60 }],
      aleas: [{ id: "a", poste: "Tour", fiche: "JC-1", cause: "attente_matiere", debut: T0 + 2 * H, fin: T0 + 3 * H, par: "Luc" }],
      fiches,
      rebutsParFiche: new Map([["JC-1", 5]]),
      debut: T0 - 24 * H,
      fin: T0 + 24 * H,
    });
    const p = r.postes[0];
    assert.equal(p.poste, "Tour");
    assert.equal(p.engage, 8);
    assert.equal(p.arrets, 1);
    assert.equal(p.marche, 7);
    assert.ok(Math.abs((p.disponibilite ?? 0) - 7 / 8) < 1e-9);
    // 65 pièces × 6 min = 6,5 h sur 7 h de marche.
    assert.ok(Math.abs((p.performance ?? 0) - 6.5 / 7) < 1e-9);
    assert.ok(Math.abs((p.qualite ?? 0) - 60 / 65) < 1e-9);
    assert.ok(Math.abs((p.trs ?? 0) - (7 / 8) * (6.5 / 7) * (60 / 65)) < 1e-9);
    assert.deepEqual(p.parCause, [{ cause: "attente_matiere", heures: 1 }]);
    assert.equal(r.atelier.trs, p.trs);
  });

  test("sans temps prévu, le TRS est inconnu, jamais 100 %", () => {
    const r = calculerRendement({
      temps: [{ poste: "Fraiseuse", fiche: "JC-2", debut: T0, fin: T0 + H, bonnes: 10 }],
      aleas: [],
      fiches: [{ nom: "JC-2", poste: "Fraiseuse", minutesParPiece: null }],
      rebutsParFiche: new Map(),
      debut: T0 - H,
      fin: T0 + 2 * H,
    });
    assert.equal(r.postes[0].trs, null);
    assert.equal(r.postes[0].performance, null);
    assert.equal(r.postes[0].tempsPrevuManquant, true);
    assert.equal(r.postes[0].disponibilite, 1);
  });

  test("un temps prévu trop large est signalé, et plafonné dans le TRS", () => {
    const r = calculerRendement({
      temps: [{ poste: "Tour", fiche: "JC-1", debut: T0, fin: T0 + H, bonnes: 20 }],
      aleas: [],
      fiches,
      rebutsParFiche: new Map(),
      debut: T0 - H,
      fin: T0 + 2 * H,
    });
    assert.equal(r.postes[0].performance, 2);
    assert.equal(r.postes[0].tempsPrevuTropLarge, true);
    assert.equal(r.postes[0].trs, 1);
  });

  test("un aléa en cours compte jusqu'à la fin de la période, et se signale", () => {
    const r = calculerRendement({
      temps: [{ poste: "Tour", fiche: "JC-1", debut: T0, fin: null, bonnes: 0 }],
      aleas: [{ id: "p", poste: "Tour", fiche: "JC-1", cause: "panne", debut: T0 + H, fin: null, par: "Luc" }],
      fiches,
      rebutsParFiche: new Map(),
      debut: T0,
      fin: T0 + 3 * H,
    });
    const p = r.postes[0];
    assert.equal(p.engage, 3);
    assert.equal(p.arrets, 2);
    assert.equal(p.enCours?.cause, "panne");
    assert.equal(p.qualite, null);
    assert.equal(p.trs, null);
  });

  test("ce qui sort de la période ne compte pas", () => {
    const r = calculerRendement({
      temps: [{ poste: "Tour", fiche: "JC-1", debut: T0 - 10 * H, fin: T0 - 9 * H, bonnes: 10 }],
      aleas: [],
      fiches,
      rebutsParFiche: new Map(),
      debut: T0,
      fin: T0 + H,
    });
    assert.equal(r.postes[0].engage, 0);
    assert.equal(r.postes[0].bonnes, 0);
    assert.equal(r.postes[0].disponibilite, null);
  });

  test("l'atelier pondère par le temps engagé", () => {
    const r = calculerRendement({
      temps: [
        { poste: "A", fiche: "JC-1", debut: T0, fin: T0 + 3 * H, bonnes: 30 },
        { poste: "B", fiche: "JC-3", debut: T0, fin: T0 + H, bonnes: 5 },
      ],
      aleas: [],
      fiches: [
        { nom: "JC-1", poste: "A", minutesParPiece: 6 },
        { nom: "JC-3", poste: "B", minutesParPiece: 6 },
      ],
      rebutsParFiche: new Map(),
      debut: T0,
      fin: T0 + 4 * H,
    });
    // A : 1 (30 × 6 min = 3 h) ; B : 0,5. Pondéré 3:1 → 0,875.
    assert.ok(Math.abs((r.atelier.trs ?? 0) - 0.875) < 1e-9);
  });
});

describe("aléas : lectures", () => {
  test("minutes par pièce depuis une fiche ERPNext", () => {
    assert.equal(minutesParPieceDe({ for_quantity: 10, time_required: 60 }), 6);
    assert.equal(minutesParPieceDe({ for_quantity: 0, time_required: 60 }), null);
    assert.equal(minutesParPieceDe({}), null);
  });
  test("niveaux et durées", () => {
    assert.equal(niveauDeTrs(0.9), "bon");
    assert.equal(niveauDeTrs(0.7), "moyen");
    assert.equal(niveauDeTrs(0.3), "faible");
    assert.equal(niveauDeTrs(null), "inconnu");
    assert.equal(dureeLisible(0.5), "30 min");
    assert.equal(dureeLisible(1.25), "1 h 15");
    assert.equal(dureeLisible(2), "2 h");
  });
});
