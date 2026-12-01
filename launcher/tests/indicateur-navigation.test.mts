import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * L'attente entre deux pages publiques (23/10/2026) : les règles que
 * l'indicateur doit tenir, lues dans sa source (un composant client, sans
 * navigateur dans les essais).
 */

const source = readFileSync(new URL("../src/components/vitrine/indicateur-navigation.tsx", import.meta.url), "utf8");
const entete = readFileSync(new URL("../src/components/vitrine/entete.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

describe("l'indicateur de navigation", () => {
  test("il vit dans l'en-tête des pages publiques, donc sur toutes", () => {
    assert.match(entete, /<IndicateurNavigation \/>/);
  });

  test("le clic est lu en phase de capture : <Link> l'annule pour naviguer lui-même", () => {
    assert.match(source, /addEventListener\("click", clic, \{ capture: true \}\)/);
  });

  test("rien à la première visite : seul un clic l'arme, et l'état de départ est le repos", () => {
    assert.match(source, /useState<Etat>\(\{ phase: "repos" \}\)/);
    assert.match(source, /if \(etat\.phase === "repos"\) return null/);
  });

  test("ni lien externe, ni nouvel onglet, ni ancre de la même page", () => {
    assert.match(source, /url\.origin !== window\.location\.origin/);
    assert.match(source, /a\.target && a\.target !== "_self"/);
    assert.match(source, /url\.pathname === window\.location\.pathname/);
    assert.match(source, /e\.metaKey \|\| e\.ctrlKey/);
  });

  test("la pastille attend 400 ms, et tout se retire au bout de dix secondes", () => {
    assert.match(source, /DELAI_PASTILLE = 400/);
    assert.match(source, /ABANDON = 10_000/);
  });

  test("moins de mouvement : barre et pastille immobiles", () => {
    assert.match(source, /prefers-reduced-motion: reduce/);
    assert.match(css, /\.nav-pastille, \.nav-points i \{ animation: none; \}/);
  });

  test("la pastille s'annonce aux lecteurs d'écran, la barre non", () => {
    assert.match(source, /role="status"/);
    assert.match(source, /aria-hidden className="pointer-events-none fixed inset-x-0 top-0/);
  });
});
