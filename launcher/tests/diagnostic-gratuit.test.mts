import { test } from "node:test";
import assert from "node:assert/strict";

import { DIAGNOSTIC } from "@/config/vitrine";

// Le diagnostic gratuit (20/10/2026) : gratuit, puis sur devis. Aucune
// réduction n'est annoncée — il n'existe aucun prix de référence pratiqué
// (art. L121-2 du code de la consommation).
test("le diagnostic est gratuit, la suite sur devis, et aucune réduction n'est annoncée", () => {
  const texte = [DIAGNOSTIC.pour, DIAGNOSTIC.titre, DIAGNOSTIC.texte, DIAGNOSTIC.ensuite, DIAGNOSTIC.lien.libelle].join(" ");
  assert.match(texte, /gratuit/);
  assert.match(texte, /sur devis/);
  assert.doesNotMatch(texte, /réduit|remise|rabais|promo|offert|%|€/i);
  assert.equal(new URL(DIAGNOSTIC.lien.href).hostname, "node-tech.eu");
});
