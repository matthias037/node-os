import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { heureLisible, nomLivre, nomsLivresCorrespondant } from "@/lib/erp/lexique";

describe("noms livrés par ERPNext, lus en français (17/10/2026)", () => {
  test("unité, famille, entrepôt : traduits, suffixe de société gardé", () => {
    assert.equal(nomLivre("UOM", "Unit"), "Pièce");
    assert.equal(nomLivre("UOM", "Meter"), "Mètre");
    assert.equal(nomLivre("Item Group", "All Item Groups"), "Toutes les familles");
    assert.equal(nomLivre("Warehouse", "Finished Goods - NT"), "Produits finis - NT");
    assert.equal(nomLivre("Warehouse", "Stores - ABC12"), "Magasins - ABC12");
  });

  test("un nom créé par le client, ou un autre type, reste tel quel", () => {
    assert.equal(nomLivre("Warehouse", "Dépôt Sud - NT"), "Dépôt Sud - NT");
    assert.equal(nomLivre("Item Group", "Visserie"), "Visserie");
    assert.equal(nomLivre("Customer", "Unit"), "Unit", "un client nommé Unit n'est pas une unité");
    assert.equal(nomLivre(undefined, "Unit"), "Unit");
  });

  test("« mètre » cherche aussi Meter, sans accent ni casse ; une saisie trop courte, rien", () => {
    assert.ok(nomsLivresCorrespondant("UOM", "metre").includes("Meter"));
    assert.ok(nomsLivresCorrespondant("UOM", "Pièce").includes("Unit"));
    assert.deepEqual(nomsLivresCorrespondant("Warehouse", "produits finis"), ["Finished Goods"]);
    assert.deepEqual(nomsLivresCorrespondant("UOM", "m"), []);
    assert.ok(nomsLivresCorrespondant("UOM", "metre").length <= 4);
    assert.deepEqual(nomsLivresCorrespondant("Customer", "client"), []);
  });

  test("une heure de Frappe se lit hh:mm, tout autre texte reste", () => {
    assert.equal(heureLisible("8:00:00"), "08:00");
    assert.equal(heureLisible("13:30:00.000000"), "13:30");
    assert.equal(heureLisible("08:00"), "08:00");
    assert.equal(heureLisible("Réglage tour"), "Réglage tour");
  });
});

describe("une quantité avec son unité", () => {
  test("6 m, 2,5 kg ; à la pièce, × 6", async () => {
    const { quantiteAvecUnite } = await import("@/lib/erp/lexique");
    assert.equal(quantiteAvecUnite("6", "Meter"), "6 m");
    assert.equal(quantiteAvecUnite("2,5", "Kg"), "2,5 kg");
    assert.equal(quantiteAvecUnite("6", "Unit"), "× 6");
    assert.equal(quantiteAvecUnite("6", undefined), "× 6");
    assert.equal(quantiteAvecUnite("3", "Pair"), "3 paire");
    assert.equal(quantiteAvecUnite("3", "Barre de 6 m"), "3 barre de 6 m");
  });
});
