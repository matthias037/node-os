import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { RESSOURCES_ERP } from "@/config/erp";
import {
  RECHERCHE_DOCUMENTS,
  ajouterRecent,
  correspond,
  creations,
  estActif,
  filtresDeRecherche,
  groupeDe,
  lireListeRecents,
  menuErp,
  normaliser,
} from "@/config/erp-navigation";
import { A_FAIRE, ranger, tuileAFaire } from "@/lib/erp/a-faire";

const AUCUN = new Set<string>();

describe("menu de l'ERP", () => {
  test("chaque écran de l'ERP est dans un groupe, une seule fois", () => {
    const hrefs = menuErp(AUCUN).flatMap((g) => g.entrees.map((e) => e.href));
    assert.equal(new Set(hrefs).size, hrefs.length);
    for (const r of RESSOURCES_ERP.filter((x) => x.base === "erp")) assert.ok(hrefs.includes(`/erp/${r.slug}`), r.slug);
  });
  test("cinq groupes rangés comme le trajet d'une affaire, aucun « Autres »", () => {
    assert.deepEqual(menuErp(AUCUN).map((g) => g.id), ["ventes", "achats", "stock", "atelier", "comptes"]);
  });
  test("un écran retiré disparaît, un groupe vide aussi", () => {
    const retires = new Set(["erp/articles", "erp/mouvements-stock", "erp/entrepots"]);
    const g = menuErp(retires);
    assert.ok(!g.some((x) => x.id === "stock"));
  });
  test("le pilotage d'atelier seulement là où l'on fabrique", () => {
    const sans = menuErp(new Set(["erp/ordres-fabrication"]));
    assert.ok(!sans.flatMap((g) => g.entrees).some((e) => e.href === "/erp/atelier"));
    assert.ok(menuErp(AUCUN).flatMap((g) => g.entrees).some((e) => e.href === "/erp/rendement"));
  });
  test("l'entrée allumée s'arrête au « / »", () => {
    assert.ok(estActif("/erp/commandes/SO-1", "/erp/commandes"));
    assert.ok(!estActif("/erp/commandes-fournisseur", "/erp/commandes"));
    assert.ok(!estActif("/erp/atelier-3d", "/erp/atelier"));
    assert.equal(groupeDe("/erp/factures-vente/FV-1", menuErp(AUCUN)), "ventes");
    assert.equal(groupeDe("/erp", menuErp(AUCUN)), null);
  });
});

describe("créer et chercher", () => {
  test("les créations mènent au formulaire de chaque écran", () => {
    const c = creations(AUCUN);
    assert.equal(c[0].href, "/erp/devis/nouveau");
    assert.ok(!creations(new Set(["erp/devis"])).some((x) => x.slug === "devis"));
  });
  test("la recherche ignore accents, casse et ordre des mots", () => {
    assert.equal(normaliser(" Écritures "), "ecritures");
    assert.ok(correspond("facture vente", "Factures de vente"));
    assert.ok(correspond("ecri", "Écritures comptables"));
    assert.ok(!correspond("", "Factures"));
    assert.ok(!correspond("devis zzz", "Devis"));
  });
  test("les documents cherchés sont des écrans de l'ERP, en « ou » et sans joker injecté", () => {
    for (const r of RECHERCHE_DOCUMENTS) {
      const res = RESSOURCES_ERP.find((x) => x.slug === r.slug);
      assert.equal(res?.doctype, r.doctype, r.slug);
    }
    assert.deepEqual(filtresDeRecherche(RECHERCHE_DOCUMENTS[0], " cor%nu_ "), [
      ["name", "like", "%cornu%"],
      ["customer_name", "like", "%cornu%"],
    ]);
  });
  test("les récents : le dernier en tête, sans doublon, huit au plus", () => {
    let l: ReturnType<typeof ajouterRecent> = [];
    for (let i = 0; i < 10; i++) l = ajouterRecent(l, { href: `/erp/devis/D-${i}`, titre: `D-${i}`, genre: "devis", slug: "devis" });
    l = ajouterRecent(l, { href: "/erp/devis/D-5", titre: "D-5", genre: "devis", slug: "devis" });
    assert.equal(l.length, 8);
    assert.equal(l[0].href, "/erp/devis/D-5");
    assert.equal(l.filter((d) => d.href === "/erp/devis/D-5").length, 1);
    assert.deepEqual(lireListeRecents([{ href: "https://ailleurs", titre: "x" }, "n'importe quoi", null]), []);
  });
});

describe("à faire", () => {
  test("chaque tuile ouvre un onglet qui existe, et compte des états qu'il montre", () => {
    for (const d of A_FAIRE) {
      const r = RESSOURCES_ERP.find((x) => x.slug === d.slug);
      assert.equal(r?.doctype, d.doctype, d.id);
      const onglet = r?.filtreEtat?.onglets.find((o) => o.cle === d.onglet);
      assert.ok(onglet, `${d.id} : onglet ${d.onglet}`);
      // L'onglet des commandes réunit vente et achat (« à livrer » / « à
      // recevoir ») : la tuile n'en compte qu'une partie, jamais au-delà.
      for (const e of d.etats) assert.ok(onglet?.valeurs?.includes(e), `${d.id} : ${e}`);
    }
  });
  test("nombre, montant, libellé accordé, et lien vers l'onglet", () => {
    const t = tuileAFaire(A_FAIRE[0], [{ outstanding_amount: 100 }, { outstanding_amount: 23.5 }]);
    assert.equal(t.nombre, 2);
    assert.equal(t.montant, 123.5);
    assert.equal(t.libelle, "factures en retard");
    assert.equal(t.href, "/erp/factures-vente?onglet=retard");
    assert.equal(tuileAFaire(A_FAIRE[0], [{}]).libelle, "facture en retard");
    const { aFaire, aJour } = ranger([t, tuileAFaire(A_FAIRE[1], [])]);
    assert.equal(aFaire.length, 1);
    assert.equal(aJour.length, 1);
  });
});
