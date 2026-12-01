import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  COTES_MINI,
  LIGNES_DE_SUIVI,
  cotesDuModele,
  feuilleDeControle,
  feuilleDePreparation,
  feuilleDeSuivi,
  legendeDesCauses,
} from "@/lib/erp/feuilles";
import { CAUSES_D_ALEA } from "@/lib/erp/aleas";

const entete = {
  entreprise: "Atelier Durand",
  date: "26/10/2026",
  ordre: "MFG-WO-2026-00012",
  article: "AXE-12",
  designation: "Axe Ø12 <inox>",
  quantite: 200,
  client: "Cornu",
  livraison: "30/10/2026",
};

describe("feuille de suivi des pièces", () => {
  const html = feuilleDeSuivi(entete, [
    { fiche: "PO-JOB00041", operation: "Tournage", poste: "Tour CN", quantite: 200, minutesParPiece: 4 },
    { fiche: "PO-JOB00042", operation: "Fraisage", poste: "Fraiseuse", quantite: 200, minutesParPiece: null },
  ]);

  test("le numéro à taper à la borne, en gros, pour chaque fiche", () => {
    assert.match(html, /class="gros">41</);
    assert.match(html, /class="gros">42</);
  });
  test("une page par fiche", () => {
    assert.equal((html.match(/class="saut"/g) ?? []).length, 1);
  });
  test("les colonnes suivent la borne : bonnes, rebutées, arrêt", () => {
    for (const c of ["Bonnes", "Rebutées", "Arrêt n°"]) assert.ok(html.includes(`<th>${c}</th>`), c);
    assert.equal((html.match(/<tr>(<td><\/td>){8}<\/tr>/g) ?? []).length, LIGNES_DE_SUIVI * 2);
  });
  test("les causes numérotées dans l'ordre des tuiles de la borne", () => {
    const l = legendeDesCauses();
    CAUSES_D_ALEA.forEach((c, i) => assert.ok(l.includes(`<b>${i + 1}</b>${c.libelle}`), c.libelle));
  });
  test("tout est échappé", () => {
    assert.ok(html.includes("Axe Ø12 &lt;inox&gt;"));
    assert.ok(!html.includes("<inox>"));
  });
  test("sans temps prévu : un tiret, pas un chiffre inventé", () => {
    assert.match(html, /Temps prévu par pièce<\/td><td>—</);
  });
  test("un ordre sans fiche le dit", () => {
    assert.match(feuilleDeSuivi(entete, []), /pas encore de fiches de travail/);
  });
});

describe("bon de préparation matière", () => {
  test("une case par ligne, quantité et magasin", () => {
    const html = feuilleDePreparation(entete, [
      { article: "INOX-12", designation: "Barre inox Ø12", quantite: 12.5, unite: "m", magasin: "Matières - AD" },
    ]);
    assert.match(html, /class="case"/);
    assert.ok(html.includes("12,5"));
    assert.ok(html.includes("Matières - AD"));
  });
  test("rien à sortir : dit", () => {
    assert.match(feuilleDePreparation(entete, []), /pas de matière à sortir/);
  });
});

describe("fiche de contrôle", () => {
  test("les cotes du modèle, puis des lignes vides jusqu'au minimum", () => {
    const cotes = cotesDuModele([
      { specification: "Diamètre", numeric: 1, min_value: 11.98, max_value: 12.02 },
      { specification: "Aspect", numeric: 0, value: "Sans bavure" },
      { specification: "", numeric: 1 },
    ]);
    assert.deepEqual(cotes[0], { caracteristique: "Diamètre", nominal: "12", mini: "11,98", maxi: "12,02" });
    assert.deepEqual(cotes[1], { caracteristique: "Aspect", nominal: "Sans bavure", mini: "", maxi: "" });
    assert.equal(cotes.length, 2);
    const html = feuilleDeControle(entete, { operation: "Tournage", fiche: "PO-JOB00041" }, cotes);
    assert.equal((html.match(/<tr><td>/g) ?? []).length, COTES_MINI);
    assert.ok(html.includes("<th>P5</th>"));
  });
});
