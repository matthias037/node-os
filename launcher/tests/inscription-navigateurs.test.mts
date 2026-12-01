import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * L'inscription face aux défauts des navigateurs.
 *
 * Le 24/09/2026, un visiteur sous Linux a vu Brave se FERMER en tapant le nom
 * de son entreprise. Cause : défaut connu de Brave 1.95 / Chromium 153
 * (github.com/brave/brave-browser/issues/59220) — les suggestions d'adresse
 * « pendant la frappe » font échouer une vérification du remplissage
 * automatique dans le processus principal du navigateur. Ces tests gardent la
 * parade, pour qu'une « amélioration » ne rouvre pas la porte.
 */
describe("l'inscription et le remplissage automatique", () => {
  const source = readFileSync(new URL("../src/components/auth/inscription.tsx", import.meta.url), "utf8");
  const champs = [...source.matchAll(/<input\b[\s\S]*?\/>/g)].map((m) => m[0]);

  test("le champ entreprise porte autoComplete=\"off\" — pas \"organization\", qui ne ferme pas le défaut", () => {
    const entreprise = champs.find((c) => /value=\{entreprise\}/.test(c));
    assert.ok(entreprise, "le champ entreprise a disparu du formulaire");
    assert.match(entreprise!, /autoComplete="off"/);
  });

  test("aucun champ texte du formulaire n'est laissé sans attribut autocomplete", () => {
    // Un champ sans attribut est ouvert aux suggestions « pendant la frappe » :
    // c'est exactement ce qui a fermé le navigateur du visiteur.
    for (const c of champs.filter((c) => !/type="(checkbox|radio|hidden|submit)"/.test(c))) {
      assert.match(c, /autoComplete=/, c.slice(0, 80));
    }
  });
});
