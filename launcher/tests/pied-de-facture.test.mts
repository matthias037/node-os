import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MENTION_FRANCHISE_TVA, piedDeFacture, type IdentiteEditeur } from "@/config/legal";

const vide: IdentiteEditeur = {
  denomination: "", enseigne: "", formeJuridique: "", responsable: "", siteWeb: "", capital: "",
  siret: "", rcs: "", tvaIntracom: "", adresse: "", email: "", telephone: "", directeurPublication: "", contactRgpd: "",
};

describe("le pied des factures (18/10/2026)", () => {
  test("EI, adresse, SIRET lisible, 293 B, pénalités et 40 €", () => {
    const p = piedDeFacture({
      ...vide,
      responsable: "Matthias Vandewalle",
      denomination: "NODE-TECH",
      adresse: "58 rue de Nesmond, 14400 Bayeux, France",
      siret: "10634882400017",
    });
    const [identite, tva, retard] = p.split("\n");
    assert.equal(identite, "Matthias Vandewalle, entrepreneur individuel (EI) · NODE-TECH · 58 rue de Nesmond, 14400 Bayeux · SIRET 106 348 824 00017");
    assert.equal(tva, MENTION_FRANCHISE_TVA);
    assert.match(retard, /trois fois le taux d'intérêt légal/);
    assert.match(retard, /40 € pour frais de recouvrement \(art\. L441-10 du Code de commerce\)/);
  });

  test("rien d'inventé : sans identité, la mention et les pénalités seules", () => {
    const p = piedDeFacture(vide);
    assert.equal(p.split("\n")[0], MENTION_FRANCHISE_TVA);
    assert.doesNotMatch(p, /SIRET|EI\)/);
  });

  test("la recharge de crédits porte le pied complet, pas la seule mention", () => {
    const route = readFileSync(new URL("../src/app/api/stripe/credits-checkout/route.ts", import.meta.url), "utf8");
    assert.match(route, /invoice_data: \{ footer: piedDeFacture\(\) \}/);
  });
});
