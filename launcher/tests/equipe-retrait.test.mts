import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Retirer un collaborateur depuis les paramètres.
 *
 * Le geste existait, et il ne marchait pas pour une raison qu'aucun typage ne
 * voit : la confirmation s'ouvrait AU-DESSUS de la liste, le message de résultat
 * EN TÊTE de la carte. Avec dix collaborateurs, la ligne cliquée est plusieurs
 * écrans plus bas — « Retirer » semblait ne rien faire, et aucun retrait n'était
 * enregistré en production au 11/09/2026.
 *
 * `npm test` n'a pas de navigateur : ces tests lisent la structure du composant.
 */

const lire = (relatif: string) =>
  readFileSync(path.resolve(import.meta.dirname, "..", relatif), "utf8");

const carte = lire("src/components/settings/team-roles-card.tsx");

describe("retirer un collaborateur", () => {
  test("la confirmation s'ouvre dans la ligne de la personne, pas au-dessus de la liste", () => {
    const liste = carte.indexOf("team.members.map(");
    const confirmation = carte.indexOf('role="alertdialog"');
    assert.ok(liste > 0, "liste des membres introuvable");
    assert.ok(confirmation > liste, "la confirmation est rendue avant la liste des membres");
    assert.equal(carte.split('role="alertdialog"').length - 1, 1, "une seule confirmation");
    assert.match(carte, /aRetirer\?\.id === member\.id/);
  });

  test("le résultat d'un geste reste à l'écran, où que l'on soit dans la liste", () => {
    const debut = carte.indexOf("{feedback &&");
    assert.ok(debut > 0, "message de résultat introuvable");
    const bloc = carte.slice(debut, debut + 600);
    assert.match(bloc, /createPortal\(/);
    assert.match(bloc, /\bfixed\b/);
    // Plus aucun second affichage du même message en tête de carte.
    assert.equal(carte.split("{feedback &&").length - 1, 1);
  });

  test("retirer exige un Dirigeant et ne supprime aucune ligne", () => {
    const route = lire("src/app/api/tenant/team/membres/[id]/route.ts");
    assert.match(route, /export async function DELETE/);
    assert.match(route, /requireManager\(\)/);
    const metier = lire("src/lib/tenancy/collaborateurs.ts");
    assert.match(metier, /SET deactivated_at = now\(\)/);
    assert.ok(!/DELETE FROM users/.test(metier));
  });
});
