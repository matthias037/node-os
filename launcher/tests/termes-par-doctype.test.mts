import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { TOUTES_RESSOURCES } from "@/config/ressources";
import { LEXIQUE_PAR_DOCTYPE, traduireTerme } from "@/lib/erp/lexique";

// Vu le 20/10/2026 dans l'espace de démo : « Lost » dans la liste des affaires,
// « Open » dans celle des congés. Les deux mots manquaient au lexique, parce
// qu'ils changent de sens d'un type de document à l'autre.
describe("un terme qui change de sens selon le document", () => {
  test("une affaire perdue est « Perdue »", () => {
    assert.equal(traduireTerme("Lost", "CRM Deal"), "Perdue");
  });

  test("une demande de congé ouverte est « À statuer », comme son onglet", () => {
    assert.equal(traduireTerme("Open", "Leave Application"), "À statuer");
    assert.equal(traduireTerme("Cancelled", "Leave Application"), "Annulée");
  });

  test("le même « Open » : projet en cours, tâche à faire", () => {
    assert.equal(traduireTerme("Open", "Project"), "En cours");
    assert.equal(traduireTerme("Open", "Task"), "À faire");
    assert.equal(traduireTerme("Draft", "Expense Claim"), "À statuer");
  });

  test("sans type connu, le mot reste tel quel — jamais deviné", () => {
    assert.equal(traduireTerme("Open"), "Open");
    assert.equal(traduireTerme("Lost"), "Lost");
    assert.equal(traduireTerme("Open", "Doctype inconnu"), "Open");
  });

  test("la table générale répond encore quand le type n'a rien de propre", () => {
    assert.equal(traduireTerme("Won", "CRM Deal"), "Gagnée");
    assert.equal(traduireTerme("Approved", "Leave Application"), "Approuvée");
  });

  test("chaque type de la table existe dans un registre", () => {
    const doctypes = new Set(TOUTES_RESSOURCES.map((r) => r.doctype));
    for (const d of Object.keys(LEXIQUE_PAR_DOCTYPE)) assert.ok(doctypes.has(d), d);
  });
});

// La garde générale : un onglet d'état propose des valeurs d'ERPNext ; si la
// colonne « État » les rend par le lexique, chacune doit y avoir son mot —
// sinon la liste affiche l'anglais que l'onglet, lui, a traduit.
// Les mots qui s'écrivent pareil dans les deux langues.
const IDENTIQUES = new Set(["Absent", "Qualification"]);

describe("les états d'une liste sont tous en français", () => {
  for (const r of TOUTES_RESSOURCES) {
    const filtre = r.filtreEtat;
    if (!filtre) continue;
    const colonne = r.colonnes.find((c) => c.nom === filtre.champ);
    if (colonne?.type !== "terme") continue;
    test(`${r.base}/${r.slug}`, () => {
      for (const o of filtre.onglets) {
        for (const v of o.valeurs ?? []) {
          if (IDENTIQUES.has(v)) continue;
          assert.notEqual(traduireTerme(v, r.doctype), v, `« ${v} » reste en anglais dans ${r.base}/${r.slug}`);
        }
      }
    });
  }
});
