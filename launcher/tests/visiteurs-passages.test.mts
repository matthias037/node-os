import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ECART_MAX,
  RANG_MAX,
  finDeVie,
  lirePassages,
  passageDuJour,
  visiteursDeLaPeriode,
  type LigneVisiteurs,
} from "@/lib/audience/passages";
import { COOKIES_PAR_FINALITE } from "@/lib/rgpd/consentement";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const midi = (jour: string) => Date.parse(`${jour}T12:00:00Z`);

describe("le témoin des passages : un nombre et deux dates, jamais un identifiant", () => {
  test("première visite : rang 1, écart 0, treize mois à vivre", () => {
    const p = passageDuJour(null, "2026-10-29", midi("2026-10-29"));
    assert.deepEqual(p.ligne, { rang: 1, ecart: 0 });
    assert.equal(p.cookie, "1.2026-10-29.2026-10-29");
    assert.equal(finDeVie("2026-10-29"), "2027-11-29");
    assert.ok(p.maxAgeSecondes > 395 * 86_400 && p.maxAgeSecondes < 397 * 86_400);
  });

  test("revenir un autre jour monte le rang et mesure l'écart ; la durée de vie n'est jamais prolongée", () => {
    const avant = lirePassages("1.2026-10-29.2026-10-29", "2026-11-05");
    const p = passageDuJour(avant, "2026-11-05", midi("2026-11-05"));
    assert.deepEqual(p.ligne, { rang: 2, ecart: 7 });
    assert.equal(p.cookie, "2.2026-11-05.2026-10-29");
    const premier = passageDuJour(null, "2026-10-29", midi("2026-10-29"));
    assert.ok(p.maxAgeSecondes < premier.maxAgeSecondes, "la fin reste celle du premier passage");
  });

  test("le même jour, le même navigateur ne compte pas deux fois", () => {
    const p = passageDuJour(lirePassages("3.2026-10-29.2026-10-01", "2026-10-29"), "2026-10-29", midi("2026-10-29"));
    assert.equal(p.ligne, null);
    assert.equal(p.cookie, "3.2026-10-29.2026-10-01");
  });

  test("rang et écart sont plafonnés dans la table", () => {
    const p = passageDuJour(lirePassages("42.2025-10-20.2025-10-20", "2026-10-29"), "2026-10-29", midi("2026-10-29"));
    assert.deepEqual(p.ligne, { rang: RANG_MAX, ecart: 374 });
    assert.equal(p.cookie.split(".")[0], "43", "le témoin garde le vrai nombre");
    const loin = passageDuJour({ rang: 2, dernier: "2025-01-01", premier: "2025-01-01" }, "2026-10-29", midi("2026-10-29"));
    assert.equal(loin.ligne?.ecart, ECART_MAX);
  });

  test("un témoin abîmé, venu du futur ou expiré est ignoré", () => {
    for (const v of [undefined, "", "abc", "0.2026-10-01.2026-10-01", "2.2026-10-01", "2.2026-13-01.2026-10-01", "2.2026-10-01.2026-10-05", "2.2026-11-30.2026-10-01"]) {
      assert.equal(lirePassages(v, "2026-10-29"), null, String(v));
    }
    assert.equal(lirePassages("5.2026-10-01.2025-09-01", "2026-10-29"), null, "plus de 13 mois après le premier passage");
    assert.deepEqual(lirePassages("5.2026-10-01.2025-10-01", "2026-10-29"), { rang: 5, dernier: "2026-10-01", premier: "2025-10-01" });
  });
});

describe("visiteurs différents d'une période, sans identifiant", () => {
  // A : nouveau le 01, revenu le 03 et le 10. B : déjà venu en septembre, passe le 02 et le 04. C : nouveau le 05.
  const lignes: LigneVisiteurs[] = [
    { jour: "2026-10-01", rang: 1, ecart: 0, visites: 1 },
    { jour: "2026-10-03", rang: 2, ecart: 2, visites: 1 },
    { jour: "2026-10-10", rang: 3, ecart: 7, visites: 1 },
    { jour: "2026-10-02", rang: 5, ecart: 40, visites: 1 },
    { jour: "2026-10-04", rang: 6, ecart: 2, visites: 1 },
    { jour: "2026-10-05", rang: 1, ecart: 0, visites: 1 },
  ];

  test("sur toute la période : 6 visites, 3 visiteurs, dont 2 nouveaux et 1 nouveau revenu", () => {
    const v = visiteursDeLaPeriode(lignes, "2026-10-01");
    assert.equal(v.visites, 6);
    assert.equal(v.visiteurs, 3);
    assert.equal(v.nouveaux, 2);
    assert.equal(v.nouveauxRevenus, 1);
    assert.equal(v.anciensRevenus, 1);
    assert.deepEqual(v.parRang, { premiere: 2, deuxieme: 1, troisACinq: 2, sixEtPlus: 1 });
  });

  test("une période qui commence le 03 : A et B y sont des anciens qui reviennent", () => {
    const v = visiteursDeLaPeriode(lignes, "2026-10-03");
    assert.equal(v.visites, 4);
    assert.equal(v.visiteurs, 3);
    assert.equal(v.nouveaux, 1);
    assert.equal(v.nouveauxRevenus, 0);
    assert.equal(v.anciensRevenus, 2);
  });
});

describe("ce qui part en base et ce que la page « Cookies » en dit", () => {
  test("la table ne porte que des compteurs", () => {
    const migration = lire("../migrations/102_audience_visiteurs.up.sql");
    const colonnes = [...migration.matchAll(/^\s{2}(\w+)\s+(date|smallint|integer|text|varchar|uuid)/gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ["jour", "rang", "ecart", "visites"]);
  });

  test("le témoin est posé une fois par jour, HttpOnly, pour la durée qui lui reste", () => {
    const route = lire("../src/app/api/telemetrie/visite/route.ts");
    assert.match(route, /reponse\.cookies\.set\(COOKIE_PASSAGES, passage\.cookie, \{[\s\S]*?maxAge: passage\.maxAgeSecondes,[\s\S]*?httpOnly: true/);
    assert.match(route, /if \(!dejaVu\) \{\n\s+const passage = passageDuJour/);
  });

  test("la page « Cookies » l'annonce pour sa vraie durée", () => {
    const ligne = COOKIES_PAR_FINALITE.mesureInterne.find((c) => c.nom === "nodeos_passages");
    assert.ok(ligne);
    assert.equal(ligne.duree, "13 mois après la première visite, sans prolongation");
  });
});
