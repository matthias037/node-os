import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Le titre des pages : le suffixe « — NØDE OS » est posé UNE fois, par le
 * gabarit de `app/layout.tsx` (`template: "%s — NØDE OS"`).
 *
 * ── Le défaut constaté le 11/09/2026 ────────────────────────────────────────
 *
 * Trente-quatre titres écrivaient déjà le suffixe eux-mêmes. Le gabarit
 * l'ajoutait une seconde fois : « Connexion — NØDE OS — NØDE OS » dans l'onglet
 * du navigateur. Personne ne le remarquait — jusqu'à ce que l'application de
 * bureau affiche ce titre comme NOM DE SA FENÊTRE.
 *
 * ⚠️  Le gabarit ne s'applique qu'au titre de la page. Les titres `openGraph`
 *     et `twitter`, et les noms des données structurées, gardent leur suffixe
 *     écrit en toutes lettres : c'est pourquoi seules les chaînes entre
 *     guillemets droits, forme de tous les cas fautifs, sont contrôlées.
 *
 * Une page qui veut un titre complet, sans gabarit, le déclare en
 * `title: { absolute: … }` — c'est ce que font la vitrine, /confiance et
 * /telecharger.
 */

const APP = path.resolve(import.meta.dirname, "..", "src", "app");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((entree) => {
    const chemin = path.join(dossier, entree.name);
    if (entree.isDirectory()) return fichiers(chemin);
    return /\.tsx?$/.test(entree.name) ? [chemin] : [];
  });
}

test("aucun titre de page ne répète le suffixe que le gabarit ajoute déjà", () => {
  const fautifs: string[] = [];
  for (const fichier of fichiers(APP)) {
    if (path.relative(APP, fichier) === "layout.tsx") continue;
    readFileSync(fichier, "utf8")
      .split("\n")
      .forEach((ligne, i) => {
        if (/absolute|openGraph|twitter/.test(ligne)) return;
        if (/title:\s*"[^"]*— NØDE OS"/.test(ligne) || /: "[^"]*— NØDE OS" \}/.test(ligne)) {
          fautifs.push(`${path.relative(APP, fichier)}:${i + 1}`);
        }
      });
  }
  assert.deepEqual(fautifs, [], `suffixe doublé dans : ${fautifs.join(", ")}`);
});

test("le gabarit est bien celui qui pose le suffixe", () => {
  assert.match(readFileSync(path.join(APP, "layout.tsx"), "utf8"), /template: "%s — NØDE OS"/);
});
