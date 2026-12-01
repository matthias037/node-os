import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { etatDesCodes, heureDeChamp, motifDuCode, type SalarieLu } from "@/lib/pointage/etat-codes";

/**
 * L'écran du pointage, tel que Matthias l'a vu le 19/10/2026 sur son espace :
 *
 *   « Aucun salarié lisible. Vérifiez que des fiches existent dans le RH… »
 *   « Franck Pogu · Code à 6 chiffres · attribué le 05/09/2026 · activer l'assiduité »
 *   « DébutFinMettre à jour »
 *
 * Trois défauts, un seul symptôme : un écran qui se contredit. Ces tests figent
 * ce que l'écran doit dire de chaque code, et l'heure qu'il doit afficher.
 */

const salarie = (id: string, statut = "Active", rattache = false): SalarieLu => ({ id, nom: id, statut, rattache });

describe("l'état d'un code de pointage", () => {
  test("une fiche active dans la liste : la borne accepte", () => {
    assert.deepEqual(etatDesCodes([{ employe: "HR-EMP-1" }], [salarie("HR-EMP-1")], {}), { "HR-EMP-1": "actif" });
  });

  test("une fiche « Partie » : le code existe toujours, la borne refuse", () => {
    const etats = etatDesCodes([{ employe: "HR-EMP-1" }], [salarie("HR-EMP-1", "Left")], {});
    assert.equal(etats["HR-EMP-1"], "inactif");
    assert.match(motifDuCode("inactif", "Left")!, /« Parti »/);
    assert.match(motifDuCode("inactif", "Left")!, /la borne refuse/);
  });

  test("une fiche supprimée (404) n'est pas une fiche illisible", () => {
    const etats = etatDesCodes([{ employe: "HR-EMP-9" }], [], { "HR-EMP-9": "absente" });
    assert.equal(etats["HR-EMP-9"], "supprime");
  });

  test("une fiche d'une autre société (403) se dit comme telle", () => {
    const etats = etatDesCodes([{ employe: "HR-EMP-2" }], [salarie("HR-EMP-1")], { "HR-EMP-2": "refusee" });
    assert.equal(etats["HR-EMP-2"], "hors_droits");
    assert.match(motifDuCode("hors_droits")!, /autre société/);
  });

  test("sans sonde, on ne conclut rien", () => {
    assert.equal(etatDesCodes([{ employe: "X" }], [], {}).X, "inconnu");
  });

  test("un code actif n'a rien à dire", () => {
    assert.equal(motifDuCode("actif"), null);
    assert.equal(motifDuCode(undefined), null);
  });
});

describe("l'heure d'un champ Time de Frappe", () => {
  test("« 9:00:00 », sérialisé sans zéro de tête, devient « 09:00 »", () => {
    // Le défaut : `.slice(0, 5)` donnait « 9:00: », rejeté par <input type="time">.
    assert.equal(heureDeChamp("9:00:00"), "09:00");
    assert.equal(heureDeChamp("17:30:00"), "17:30");
    assert.equal(heureDeChamp("08:15"), "08:15");
  });

  test("une valeur vide ou illisible donne la chaîne vide (le défaut de l'écran s'applique)", () => {
    assert.equal(heureDeChamp(""), "");
    assert.equal(heureDeChamp(null), "");
    assert.equal(heureDeChamp("1 day, 2:00:00"), "");
    assert.equal(heureDeChamp("25:00:00"), "");
  });
});

describe("ce que l'écran et la route en font", () => {
  const ecran = readFileSync(new URL("../src/app/(shell)/settings/pointage/page.tsx", import.meta.url), "utf8");
  const route = readFileSync(new URL("../src/app/api/settings/pointage/route.ts", import.meta.url), "utf8");

  test("la phrase qui contredisait les codes a disparu", () => {
    assert.doesNotMatch(ecran, /Aucun salarié lisible/);
  });

  test("« activer l'assiduité » n'est offert que pour un code que la borne accepte", () => {
    assert.match(ecran, /horaire && etat === "actif"/);
  });

  test("seules les fiches actives reçoivent un code", () => {
    assert.match(ecran, /salaries\.filter\(\(s\) => s\.statut === "Active"\)/);
  });

  test("la route ne filtre plus le personnel sur « Active », et dit une lecture refusée", () => {
    assert.doesNotMatch(route, /filters: \{ status: "Active" \}/);
    assert.match(route, /personnelLu: personnel\.lu/);
  });
});
