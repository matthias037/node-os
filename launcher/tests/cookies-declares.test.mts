import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { COOKIES_NECESSAIRES, COOKIES_PAR_FINALITE } from "@/lib/rgpd/consentement";

/**
 * La page « Cookies » dit ce que le code pose — tout, et rien d'inventé.
 *
 * ── Le défaut constaté le 11/10/2026 ────────────────────────────────────────
 *
 * Un témoin de sécurité neuf (`nodeos_preuve`) est parti en production sans
 * figurer dans la liste que la page affiche. Rien ne cassait : la liste est
 * écrite à la main, à côté du code qui pose les témoins, et rien ne les
 * reliait. Une page légale qui oublie un témoin est fausse, même d'une ligne.
 *
 * Ce test relie les deux : toute constante du code qui NOMME un témoin de
 * NØDE OS doit avoir sa ligne sur la page.
 */

const SRC = path.resolve(import.meta.dirname, "..", "src");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return /\.(ts|tsx)$/.test(nom) ? [chemin] : [];
  });
}

/** Les témoins que le code nomme : `export const COOKIE_X = "nodeos_…"` ou `X_COOKIE = "nodeos_…"`. */
const nommes = new Map<string, string>();
for (const f of fichiers(SRC)) {
  const texte = readFileSync(f, "utf8");
  for (const m of texte.matchAll(/export const ((?:COOKIE_[A-Z_]+)|(?:[A-Z_]+_COOKIE)) = "([^"]+)"/g)) {
    nommes.set(m[2], `${path.relative(SRC, f)} (${m[1]})`);
  }
}

const declares = new Set(
  [...COOKIES_NECESSAIRES, ...Object.values(COOKIES_PAR_FINALITE).flat()].flatMap((c) => c.nom.split(",").map((n) => n.trim())),
);

describe("les témoins déclarés sur la page « Cookies »", () => {
  test("le code en nomme, et on sait les lire", () => {
    // Sans cette garde, un motif qui ne trouve plus rien ferait passer tout le reste.
    for (const attendu of ["nodeos_vu", "nodeos_oauth_state", "nodeos_onboarding", "nodeos_consentement", "nodeos_preuve"]) {
      assert.ok(nommes.has(attendu), `« ${attendu} » n'est plus nommé par une constante du code`);
    }
  });

  test("chaque témoin que le code nomme a sa ligne sur la page", () => {
    for (const [nom, origine] of nommes) {
      assert.ok(declares.has(nom), `« ${nom} » (${origine}) est posé par le code et absent de la page « Cookies »`);
    }
  });

  test("chaque ligne dit qui pose le témoin, à quoi il sert et combien de temps", () => {
    for (const c of [...COOKIES_NECESSAIRES, ...Object.values(COOKIES_PAR_FINALITE).flat()]) {
      assert.ok(c.emetteur.length > 0 && c.role.length > 20 && c.duree.length > 0, c.nom);
    }
  });

  test("le témoin de la preuve d'adresse est annoncé pour sa vraie durée", async () => {
    const { DUREE_PORTEUR_S, COOKIE_PREUVE } = await import("@/lib/auth/porteur-preuve");
    const ligne = COOKIES_NECESSAIRES.find((c) => c.nom === COOKIE_PREUVE);
    assert.ok(ligne, "le témoin de la preuve n'est pas déclaré");
    assert.equal(DUREE_PORTEUR_S, 3600);
    assert.equal(ligne.duree, "1 heure");
    // Nécessaire, pas soumis à choix : il protège l'inscription.
    assert.ok(!Object.values(COOKIES_PAR_FINALITE).flat().some((c) => c.nom === COOKIE_PREUVE));
  });
});
