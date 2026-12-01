import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { modeleTvaParDefaut } from "@/lib/facturation-electronique/societe";

/**
 * La TVA par défaut d'un devis suit le régime de l'entreprise (14/10/2026) :
 * l'espace du propriétaire, en franchise en base, partait à « TVA 20 % ».
 */
const MODELES = (defaut: string) =>
  ["Exonéré de TVA - NT", "TVA 10 % - NT", "TVA 2,1 % - NT", "TVA 20 % - NT", "TVA 5,5 % - NT"].map((nom) => ({ nom, parDefaut: nom === defaut }));

describe("⚠️  la TVA par défaut suit le régime de TVA", () => {
  test("en franchise en base, « Exonéré de TVA » devient le défaut", () => {
    assert.equal(modeleTvaParDefaut("Franchise en base", MODELES("TVA 20 % - NT")), "Exonéré de TVA - NT");
    assert.equal(modeleTvaParDefaut("Franchise en base", MODELES("Exonéré de TVA - NT")), null, "déjà bon : rien à écrire");
  });

  test("au réel, le choix de l'entreprise n'est pas touché — sauf s'il est resté « Exonéré »", () => {
    assert.equal(modeleTvaParDefaut("Réel simplifié", MODELES("TVA 10 % - NT")), null, "un artisan au 10 % garde son 10 %");
    assert.equal(modeleTvaParDefaut("Réel normal mensuel", MODELES("TVA 20 % - NT")), null);
    assert.equal(modeleTvaParDefaut("Réel simplifié", MODELES("Exonéré de TVA - NT")), "TVA 20 % - NT", "la même erreur à l'envers");
  });

  test("régime pas encore précisé, ou modèles absents : rien", () => {
    for (const regime of ["", null, undefined]) assert.equal(modeleTvaParDefaut(regime, MODELES("TVA 20 % - NT")), null);
    assert.equal(modeleTvaParDefaut("Franchise en base", [{ nom: "TVA 20 % - NT", parDefaut: true }]), null, "sans modèle exonéré, on n'invente rien");
  });

  test("l'enregistrement de l'entreprise l'applique, sans défaire le reste en cas d'échec", () => {
    const route = readFileSync("src/app/api/settings/entreprise/route.ts", "utf8");
    const enregistre = route.indexOf("await modifierEntreprise(actuelle.nom, {");
    const aligne = route.indexOf("await alignerTvaParDefaut(actuelle.nom, regimeTva).catch(");
    assert.ok(enregistre > 0 && aligne > enregistre, "après l'enregistrement du régime");
    assert.match(route, /if \(actuelle\.facturationPrete && corps\.regimeTva !== undefined\) \{/);
  });
});
