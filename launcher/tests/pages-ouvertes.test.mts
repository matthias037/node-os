import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

import { proxy } from "@/proxy";

/**
 * Les pages qu'on doit pouvoir lire AVEC session comme SANS.
 *
 * ── Le même défaut, commis deux fois ────────────────────────────────────────
 *
 * `PUBLIC_PATHS` fait deux choses : elle ouvre la page aux visiteurs, et elle
 * renvoie vers /apps quiconque est connecté. Y ranger une page destinée AUSSI
 * aux clients la leur ferme — sans erreur, sans trace, et sans que personne ne
 * s'en aperçoive puisqu'on navigue toujours connecté.
 *
 *   • `/telecharger`, mesuré le 11/09/2026 : 307 vers /apps dès qu'une session
 *     existait. La page de l'application, fermée à ceux qui ont un compte.
 *   • les pages légales, mesuré le 12/09/2026 : mêmes 307. Un client ne pouvait
 *     lire ni les conditions qu'il a acceptées, ni la politique qui décrit le
 *     traitement de ses données, ni la page cookies vers laquelle sa propre
 *     bannière de consentement le renvoie.
 *
 * ⚠️  Ces tests exécutent le VRAI proxy. Vérifier la présence d'un chemin dans
 *     une liste ne prouverait rien : le défaut ne venait pas du contenu des
 *     listes, mais de ce que l'une d'elles FAIT des gens connectés.
 */

const OUVERTES = [
  // Les guides (16/10/2026) : écrits pour qui ne nous connaît pas, mais un
  // client doit pouvoir les lire aussi — c'est exactement le cas où la liste
  // `PUBLIC_PATHS` aurait fermé la page à ceux qui paient.
  "/guides",
  "/guides/facture-electronique-2026-2027",
  // Les outils gratuits (20/10/2026) : même règle que les guides.
  "/outils",
  "/outils/verifier-facture",
  "/outils/tva-travaux",
  "/outils/modele-devis-batiment",
  "/outils/modele-devis-batiment/telecharger",
  // Les métiers et la facture électronique (20/10/2026).
  "/metiers",
  "/metiers/logiciel-gestion-carrosserie-automobile",
  "/facture-electronique",
  // Les nouveautés (16/10/2026) : ce qui vient de changer se lit aussi, et
  // surtout, une fois client.
  "/nouveautes",
  "/nouveautes/carte-du-crm",
  "/telecharger",
  // NØDE CAD (24/10/2026).
  "/cad",
  "/mentions-legales",
  "/politique-confidentialite",
  "/conditions-generales",
  "/cookies",
  "/sous-traitants",
  "/confiance",
];

/** Là où renvoyer une personne connectée vers son hub reste juste. */
const RESERVEES_AUX_VISITEURS = ["/login", "/register", "/mot-de-passe-oublie"];

const SESSION = "sid=session-ouverte";

function demander(chemin: string, cookie?: string) {
  return proxy(
    new NextRequest(`https://node-os.fr${chemin}`, { headers: cookie ? { cookie } : {} }),
  );
}

describe("les pages ouvertes à tous", () => {
  test("elles s'ouvrent sans session", () => {
    for (const chemin of OUVERTES) {
      assert.equal(demander(chemin).headers.get("x-middleware-next"), "1", chemin);
    }
  });

  test("elles s'ouvrent AUSSI une fois connecté", () => {
    for (const chemin of OUVERTES) {
      const reponse = demander(chemin, SESSION);
      assert.equal(
        reponse.headers.get("x-middleware-next"),
        "1",
        `${chemin} renvoie vers ${reponse.headers.get("location") ?? "?"}`,
      );
    }
  });

  test("leurs sous-chemins suivent la même règle", () => {
    assert.equal(demander("/cookies/detail", SESSION).headers.get("x-middleware-next"), "1");
  });
});

describe("ce que la correction ne doit pas emporter", () => {
  test("les pages de connexion renvoient toujours une session vers le hub", () => {
    for (const chemin of RESERVEES_AUX_VISITEURS) {
      const reponse = demander(chemin, SESSION);
      assert.equal(reponse.status, 307, chemin);
      assert.equal(new URL(reponse.headers.get("location") ?? "").pathname, "/apps", chemin);
    }
  });

  test("un écran du logiciel reste fermé sans session", () => {
    const reponse = demander("/apps");
    assert.equal(reponse.status, 307);
    const cible = new URL(reponse.headers.get("location") ?? "");
    assert.equal(cible.pathname, "/login");
    assert.equal(cible.searchParams.get("from"), "/apps");
  });
});
