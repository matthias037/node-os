import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { normaliserFiltres, nomDeChamp } from "@/lib/atelier/filtres";
import { structureDepuis } from "@/lib/atelier/outils/champs";
import { texteDuMorceau } from "@/lib/llm/egress";

/**
 * « Les entreprises à Bayeux » — la demande que l'assistant du CRM a ratée le
 * 14/10/2026 (12 crédits, 4 étapes en échec, rien rendu). Trois défauts, tous
 * de notre côté, relevés dans les appels enregistrés de la vraie conversation.
 */
describe("« les entreprises à Bayeux » : ce que l'assistant ratait", () => {
  test("⚠️  un nom de champ que le modèle entoure de guillemets ou de deux-points est ramené au nom", () => {
    // Les VRAIS arguments envoyés par Mistral ce jour-là.
    assert.deepEqual(normaliserFiltres({ 'city":': ["like", "%Bayeux%"] }), [["city", "like", "%Bayeux%"]]);
    assert.deepEqual(normaliserFiltres({ 'organization_name":': ["in", ["A", "B"]] }), [["organization_name", "in", ["A", "B"]]]);
    assert.deepEqual(normaliserFiltres([['"status"', "=", "Open"]]), [["status", "=", "Open"]]);
    assert.equal(nomDeChamp(' "nodeos_ville": '), "nodeos_ville");
  });

  test("…mais un nom qui reste illisible est toujours refusé — rien d'autre ne passe dans la requête", () => {
    for (const illisible of ["nodeos ville", "city); drop", "1city", "count(name)", ""]) {
      assert.throws(() => normaliserFiltres({ [illisible]: "x" }), /n'est pas un nom de champ/, illisible);
    }
  });

  test("⚠️  les champs que NØDE OS ajoute aux pistes sont décrits au modèle, même hors liste et hors filtre", () => {
    const structure = structureDepuis([
      { fieldname: "lead_name", fieldtype: "Data", label: "Nom", in_list_view: 1 },
      { fieldname: "nodeos_ville", fieldtype: "Data", label: "Ville" },
      { fieldname: "nodeos_code_postal", fieldtype: "Data", label: "Code postal" },
      { fieldname: "website", fieldtype: "Data", label: "Site web" },
    ] as Parameters<typeof structureDepuis>[0]);
    const cites = structure.utiles.map((c) => c.champ);
    assert.ok(cites.includes("nodeos_ville") && cites.includes("nodeos_code_postal"));
    assert.equal(cites.includes("website"), false, "un champ ordinaire hors liste reste tu, comme avant");
  });

  test("⚠️  une réponse en morceaux typés se lit pour son texte — jamais « [object Object] »", () => {
    assert.equal(texteDuMorceau("Bonjour"), "Bonjour");
    assert.equal(
      texteDuMorceau([
        { type: "thinking", thinking: [{ type: "text", text: "je réfléchis" }] },
        { type: "text", text: "Voici " },
        { type: "reference", reference_ids: [1] },
        { type: "text", text: "la liste." },
      ]),
      "Voici la liste.",
    );
    for (const rien of [null, undefined, 42, {}, [null, 3, { type: "text" }]]) assert.equal(texteDuMorceau(rien), "", String(rien));
    assert.equal(String([{}, {}]), "[object Object],[object Object]", "ce que l'addition à une chaîne écrivait");
  });
});
