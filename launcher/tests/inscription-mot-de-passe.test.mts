import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Le mot de passe choisi à l'inscription face à la politique de Frappe.
 *
 * Le 24/09/2026, un client (espace « client-c ») a choisi un mot de passe que notre
 * règle acceptait et que Frappe a refusé APRÈS l'écran « espace créé » : son
 * compte n'a jamais existé sur son site, il ne pouvait plus se connecter, et
 * l'espace est resté « Provisionnement inachevé ». Trois gardes, tenues ici.
 */
const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("le mot de passe et la politique de Frappe", () => {
  const route = lire("../src/app/api/auth/register/route.ts");
  const worker = lire("../src/lib/frappe-sync/worker.ts");
  const queue = lire("../src/lib/frappe-sync/queue.ts");

  test("l'inscription pose à Frappe sa propre question AVANT de consommer la preuve d'adresse", () => {
    assert.match(route, /frappe\.core\.doctype\.user\.user\.test_password_strength/);
    assert.match(route, /password_policy_validation_passed !== false/);
    const controle = route.indexOf("await refusParFrappe(");
    const preuve = route.indexOf("consommerPreuve(email)");
    assert.ok(controle > 0 && preuve > controle, "le contrôle doit précéder la consommation de la preuve");
  });

  test("si Frappe refuse quand même le mot de passe, le compte est créé SANS — pour le Dirigeant comme pour l'invité", () => {
    assert.match(worker, /function refusDeMotDePasse/);
    assert.match(worker, /upsertFrappeUser\(target, \{ \.\.\.spec, password: undefined \}\)/);
    // Les deux créations de compte passent par le repli, plus aucune en direct.
    assert.equal((worker.match(/await upsertAvecRepli\(/g) ?? []).length, 2);
    assert.equal((worker.match(/await upsertFrappeUser\(target, \{\n/g) ?? []).length, 0);
  });

  test("un mot de passe ne reste pas dans la file une fois l'opération aboutie", () => {
    const markDone = queue.slice(queue.indexOf("export async function markDone"));
    assert.match(markDone.slice(0, 1500), /payload = payload #- '\{manager,password\}' #- '\{password\}'/);
  });
});
