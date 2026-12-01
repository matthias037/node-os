import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { METIERS } from "@/config/metiers";
import { CHAMPS_PERSONNALISES_ERP } from "@/config/erp-champs";
import {
  CATEGORIES,
  MODELES,
  categoriesProposees,
  conformiteDeCote,
  donneesVides,
  echapper,
  estUneCategorie,
  modelesPour,
  nomDeFichier,
  nomDuDocumentCree,
  numeroDeBorne,
  rendreDocument,
  tailleLisible,
  verdictDesCotes,
  type LigneCote,
} from "@/lib/erp/documents";

const cote = (o: Partial<LigneCote>): LigneCote => ({ caracteristique: "Ø20", nominal: "20", mini: "19,98", maxi: "20,02", mesure: "", ...o });

describe("les cotes d'un PV de contrôle", () => {
  test("dans la tolérance, hors tolérance, non jugeable", () => {
    assert.equal(conformiteDeCote(cote({ mesure: "20,01" })), true);
    assert.equal(conformiteDeCote(cote({ mesure: "19.98" })), true, "la borne est comprise");
    assert.equal(conformiteDeCote(cote({ mesure: "20,03" })), false);
    assert.equal(conformiteDeCote(cote({ mesure: "19,9" })), false);
    assert.equal(conformiteDeCote(cote({ mesure: "" })), null, "pas de mesure : on ne dit pas « conforme »");
    assert.equal(conformiteDeCote(cote({ mesure: "abc" })), null);
    assert.equal(conformiteDeCote(cote({ mini: "", maxi: "", mesure: "20" })), null, "sans tolérance, pas d'avis");
    assert.equal(conformiteDeCote(cote({ mini: "", maxi: "20,5", mesure: "20,4" })), true, "une seule borne suffit");
  });

  test("le verdict : une cote hors tolérance suffit ; une cote non jugée laisse « à compléter »", () => {
    assert.equal(verdictDesCotes([]), "vide");
    assert.equal(verdictDesCotes([cote({ caracteristique: "" })]), "vide");
    assert.equal(verdictDesCotes([cote({ mesure: "20" }), cote({ mesure: "20,01" })]), "conforme");
    assert.equal(verdictDesCotes([cote({ mesure: "20" }), cote({ mesure: "" })]), "incomplet");
    assert.equal(verdictDesCotes([cote({ mesure: "" }), cote({ mesure: "21" })]), "non-conforme");
  });
});

describe("les modèles", () => {
  test("cinq modèles, chacun rattaché à une catégorie qui existe", () => {
    assert.deepEqual(MODELES.map((m) => m.id), ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot", "document-libre"]);
    for (const m of MODELES) assert.ok(estUneCategorie(m.categorie), m.id);
  });

  test("proposés selon la fiche, ceux du métier d'abord", () => {
    assert.deepEqual(modelesPour("Work Order").map((m) => m.id), ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot", "document-libre"]);
    assert.deepEqual(modelesPour("Customer").map((m) => m.id), ["document-libre"]);
    assert.deepEqual(modelesPour("Job Card").map((m) => m.id), ["pv-controle", "document-libre"]);
    assert.equal(modelesPour("Work Order", ["etiquette-lot", "pv-controle"])[0].id, "etiquette-lot");
  });

  test("les modèles et documents des métiers existent", () => {
    for (const m of METIERS) {
      for (const d of m.industrie?.documents ?? []) assert.ok(estUneCategorie(d), `${m.id} : ${d}`);
      for (const id of m.industrie?.modeles ?? []) assert.ok(MODELES.some((x) => x.id === id), `${m.id} : ${id}`);
    }
  });

  test("les catégories du métier passent en tête, les autres restent", () => {
    const c = categoriesProposees(["certificat-matiere", "inconnue", "plan"]);
    assert.deepEqual(c.slice(0, 2), ["certificat-matiere", "plan"]);
    assert.equal(c.length, Object.keys(CATEGORIES).length);
  });
});

describe("le rendu", () => {
  test("tout ce qui vient d'une saisie est échappé", () => {
    const d = { ...donneesVides(), titre: "<script>alert(1)</script>", texte: 'a & b "c"' };
    const html = rendreDocument("document-libre", d);
    assert.ok(!html.includes("<script>alert"));
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(html.includes("a &amp; b &quot;c&quot;"));
    assert.equal(echapper("'"), "&#39;");
  });

  test("aucune ressource extérieure : Frappe les bloque, le PDF sortirait sans elles", () => {
    for (const m of MODELES) {
      const html = rendreDocument(m.id, { ...donneesVides(), cotes: [cote({ mesure: "20" })] });
      assert.ok(!/<link|<img|src=|url\(|@import/i.test(html), m.id);
      assert.match(html, /^<!doctype html>/);
    }
  });

  test("la fiche suiveuse donne le numéro à taper à la borne", () => {
    assert.equal(numeroDeBorne("PO-JOB00042"), "42");
    assert.equal(numeroDeBorne("PO-JOB00000"), "0");
    const html = rendreDocument("fiche-suiveuse", {
      ...donneesVides(),
      reference: "MFG-WO-2026-00041",
      operations: [{ fiche: "PO-JOB00042", operation: "Tournage", poste: "Tour", minutes: 90 }],
    });
    assert.match(html, /class="borne">42</);
    assert.match(html, /1 h 30/);
  });

  test("le PV dit son verdict, et chaque cote son avis", () => {
    const html = rendreDocument("pv-controle", { ...donneesVides(), cotes: [cote({ mesure: "20" }), cote({ caracteristique: "Longueur", mini: "49,9", maxi: "50,1", mesure: "50,3" })] });
    assert.match(html, /NON CONFORME/);
    assert.match(html, /Hors tolérance/);
  });
});

describe("noms et tailles", () => {
  test("un nom de fichier sans caractère refusé", () => {
    assert.equal(nomDeFichier('PV / lot "12"?'), "PV lot 12.pdf");
    assert.equal(nomDeFichier(""), "document.pdf");
    assert.equal(nomDuDocumentCree(MODELES[0], { ...donneesVides(), reference: "OF-1", date: "16/10/2026" }), "Fiche suiveuse OF-1 16 10 2026.pdf");
  });

  test("tailles lisibles", () => {
    assert.equal(tailleLisible(500), "500 o");
    assert.equal(tailleLisible(2048), "2 Ko");
    assert.equal(tailleLisible(3.5 * 1024 * 1024), "3,5 Mo");
  });
});

describe("les champs maison de l'ERP", () => {
  test("dix champs, sur cinq doctypes, aucun obligatoire", () => {
    assert.deepEqual(CHAMPS_PERSONNALISES_ERP.map((c) => `${c.dt}.${c.fieldname}`), [
      "Workstation.nodeos_sous_traitance",
      "Workstation.nodeos_delai_jours",
      "Workstation.nodeos_maintenance",
      "Workstation.nodeos_plan",
      "Project.nodeos_immatriculation",
      "Project.nodeos_etape",
      "Project.nodeos_carrosserie",
      "Company.nodeos_taux_carrosserie",
      "Item.nodeos_fournisseur",
      "File.nodeos_categorie",
    ]);
    // Les JSON (carnet, plan 3D, dossier de carrosserie, taux) sont cachés du
    // bureau Frappe : seuls nos écrans les écrivent.
    assert.deepEqual(CHAMPS_PERSONNALISES_ERP.filter((c) => c.hidden === 1).map((c) => c.fieldname), [
      "nodeos_maintenance",
      "nodeos_plan",
      "nodeos_carrosserie",
      "nodeos_taux_carrosserie",
    ]);
  });

  test("la route qui les pose ne lit rien du navigateur", () => {
    const route = readFileSync(new URL("../src/app/api/erp/champs/route.ts", import.meta.url), "utf8");
    assert.match(route, /ensureErpFields\(await resolveTenantTarget\(tenantId\)\)/);
    assert.doesNotMatch(route, /request\.json|searchParams/);
  });

  test("le panneau Documents est sur toutes les fiches de l'ERP", () => {
    const fiche = readFileSync(new URL("../src/components/erp/document-view.tsx", import.meta.url), "utf8");
    assert.match(fiche, /ressource\.base === "erp" && !ressource\.sansDocuments/);
  });
});
