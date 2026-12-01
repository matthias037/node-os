import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { OUTILS } from "@/config/outils";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";
import sitemap from "@/app/sitemap";
import { documentPourLesModeles } from "@/app/llms.txt/route";
import { bilan, mentionsApplicables, MENTIONS, type Situation } from "@/lib/outils/mentions-facture";
import { depuisHt, depuisTtc, tauxDesTravaux, MENTION_10, MENTION_5_5 } from "@/lib/outils/tva-batiment";
import {
  DERNIERE_LIGNE,
  PREMIERE_LIGNE,
  fabriquerModeleDevis,
} from "@/lib/outils/modele-devis";

/**
 * Les outils gratuits (20/10/2026).
 *
 * Ils parlent de droit fiscal à des inconnus : ce qui compte, c'est qu'ils ne
 * se trompent pas, et qu'ils ne promettent jamais plus qu'ils ne savent.
 */

const PME: Situation = {
  franchise: false,
  categorie: "services",
  livraisonAilleurs: false,
  optionDebits: false,
  bonDeCommande: false,
  taille: "pme",
};

describe("vérifier sa facture", () => {
  test("les quatre mentions de la réforme existent, et seulement elles sont « nouvelles »", () => {
    const nouvelles = MENTIONS.filter((m) => m.nouvelle).map((m) => m.id).sort();
    assert.deepEqual(nouvelles, ["categorie", "debits", "livraison", "siren-client"]);
  });

  test("les dates : 2027 pour une PME, 2026 pour une ETI", () => {
    assert.equal(bilan(PME, new Set()).dateNouvelles, "2027-09-01");
    assert.equal(bilan({ ...PME, taille: "eti" }, new Set()).dateNouvelles, "2026-09-01");
  });

  test("franchise en base : la mention 293 B, ni TVA ni numéro de TVA", () => {
    const ids = mentionsApplicables({ ...PME, franchise: true, optionDebits: true }).map((m) => m.id);
    assert.ok(ids.includes("franchise"));
    for (const absente of ["taux-tva", "tva-vendeur", "totaux", "debits"]) {
      assert.ok(!ids.includes(absente), absente);
    }
  });

  test("adresse de livraison : seulement pour des biens livrés ailleurs", () => {
    const ids = (s: Partial<Situation>) => mentionsApplicables({ ...PME, ...s }).map((m) => m.id);
    assert.ok(!ids({ categorie: "services", livraisonAilleurs: true }).includes("livraison"));
    assert.ok(ids({ categorie: "biens", livraisonAilleurs: true }).includes("livraison"));
    assert.ok(!ids({ categorie: "biens", livraisonAilleurs: false }).includes("livraison"));
  });

  test("option débits : seulement pour des services", () => {
    const ids = (s: Partial<Situation>) => mentionsApplicables({ ...PME, ...s }).map((m) => m.id);
    assert.ok(ids({ categorie: "services", optionDebits: true }).includes("debits"));
    assert.ok(!ids({ categorie: "biens", optionDebits: true }).includes("debits"));
  });

  test("le bilan compte ce qui manque, et l'amende à 15 € par mention", () => {
    const toutes = new Set(mentionsApplicables(PME).map((m) => m.id));
    assert.equal(bilan(PME, toutes).manquantes.length, 0);
    toutes.delete("siren-client");
    toutes.delete("echeance");
    const b = bilan(PME, toutes);
    assert.equal(b.manquantes.length, 2);
    assert.equal(b.manquantesNouvelles.length, 1);
    assert.equal(b.amendeParFacture, 30);
  });
});

describe("TVA des travaux", () => {
  test("les trois taux, selon le chantier", () => {
    const t = (c: Parameters<typeof tauxDesTravaux>[0]) => tauxDesTravaux(c).taux;
    assert.equal(t({ local: "logement", age: "plus-de-2-ans", nature: "renovation" }), 10);
    assert.equal(t({ local: "logement", age: "plus-de-2-ans", nature: "energie" }), 5.5);
    assert.equal(t({ local: "logement", age: "plus-de-2-ans", nature: "neuf" }), 20);
    assert.equal(t({ local: "logement", age: "plus-de-2-ans", nature: "fourniture" }), 20);
    assert.equal(t({ local: "logement", age: "moins-de-2-ans", nature: "energie" }), 20);
    assert.equal(t({ local: "autre", age: "plus-de-2-ans", nature: "renovation" }), 20);
  });

  test("une mention seulement quand un taux réduit s'applique", () => {
    assert.equal(tauxDesTravaux({ local: "logement", age: "plus-de-2-ans", nature: "renovation" }).mention, MENTION_10);
    assert.equal(tauxDesTravaux({ local: "logement", age: "plus-de-2-ans", nature: "energie" }).mention, MENTION_5_5);
    assert.equal(tauxDesTravaux({ local: "autre", age: "plus-de-2-ans", nature: "renovation" }).mention, null);
  });

  test("les articles cités sont les bons", () => {
    assert.match(MENTION_10, /279-0 bis/);
    assert.match(MENTION_5_5, /278-0 bis A/);
  });

  test("le calcul tombe au centime, dans les deux sens", () => {
    assert.deepEqual(depuisHt(1000, 10), { ht: 1000, tva: 100, ttc: 1100 });
    assert.deepEqual(depuisHt(1920, 5.5), { ht: 1920, tva: 105.6, ttc: 2025.6 });
    assert.deepEqual(depuisTtc(1200, 20), { ht: 1000, tva: 200, ttc: 1200 });
    const r = depuisTtc(999.99, 5.5);
    assert.equal(Math.round((r.ht + r.tva) * 100), 99999, "HT + TVA retombe sur le TTC");
  });
});

describe("le modèle de devis", () => {
  test("il se rouvre, et ses formules sont celles d'un devis", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const classeur = new ExcelJS.Workbook();
    await classeur.xlsx.load(new Uint8Array(await fabriquerModeleDevis()).buffer);
    const f = classeur.getWorksheet("Devis");
    assert.ok(f, "onglet Devis");
    assert.ok(classeur.getWorksheet("Mode d'emploi"), "onglet Mode d'emploi");

    const formule = (adr: string) => (f.getCell(adr).value as { formula?: string })?.formula ?? "";
    assert.equal(formule(`F${PREMIERE_LIGNE}`), `IF(B${PREMIERE_LIGNE}="","",B${PREMIERE_LIGNE}*D${PREMIERE_LIGNE})`);

    // Une ligne de TVA par taux, puis le TTC qui les additionne.
    const toutes: string[] = [];
    f.eachRow((ligne) => ligne.eachCell((c) => {
      const v = c.value as { formula?: string };
      if (v && typeof v === "object" && v.formula) toutes.push(v.formula);
    }));
    for (const taux of [5.5, 10, 20]) {
      assert.ok(
        toutes.some((x) => x.startsWith(`SUMIF(E${PREMIERE_LIGNE}:E${DERNIERE_LIGNE},${taux},`)),
        `TVA à ${taux} %`,
      );
    }
  });

  test("il porte la mention de TVA réduite du calculateur, et aucune donnée réelle", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const classeur = new ExcelJS.Workbook();
    await classeur.xlsx.load(new Uint8Array(await fabriquerModeleDevis()).buffer);
    const textes: string[] = [];
    classeur.eachSheet((f) => f.eachRow((l) => l.eachCell((c) => {
      if (typeof c.value === "string") textes.push(c.value);
    })));
    const tout = textes.join("\n");
    assert.ok(tout.includes(MENTION_10));
    assert.ok(tout.includes(MENTION_5_5));
    for (const l of textes.filter((t) => /^Exemple/.test(t))) assert.match(l, /^Exemple — /);
  });
});

describe("ce que les outils disent, et ne disent jamais", () => {
  const sources = [
    "src/config/outils.ts",
    "src/components/outils/verificateur-facture.tsx",
    "src/components/outils/calculateur-tva.tsx",
    "src/components/outils/cadre-outil.tsx",
    "src/app/outils/modele-devis-batiment/page.tsx",
    "src/lib/outils/modele-devis.ts",
  ].map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));

  test("ni « conforme » promis, ni NØDE OS « agréé » ou « certifié »", () => {
    for (const s of sources) {
      assert.doesNotMatch(s, /votre facture est conforme/i);
      assert.doesNotMatch(s, /NØDE OS (est )?(agréé|certifié)/i);
      assert.doesNotMatch(s, /taux garanti/i);
    }
  });

  test("les descriptions tiennent dans ce que Google affiche", () => {
    for (const o of OUTILS) assert.ok(o.description.length <= 160, `${o.slug} : ${o.description.length}`);
  });

  test("chaque outil est compté, au plan du site et dans /llms.txt", () => {
    const plan = sitemap();
    const doc = documentPourLesModeles();
    assert.ok(CHEMINS_PUBLICS.has("/outils"));
    for (const o of OUTILS) {
      const chemin = `/outils/${o.slug}`;
      assert.ok(CHEMINS_PUBLICS.has(chemin), `${chemin} n'est pas compté`);
      assert.ok(LIBELLES_CHEMINS[chemin], `${chemin} sans libellé`);
      assert.ok(plan.some((e) => e.url.endsWith(chemin)), `${chemin} absent du plan`);
      assert.ok(doc.includes(chemin), `${chemin} absent de /llms.txt`);
    }
  });
});
