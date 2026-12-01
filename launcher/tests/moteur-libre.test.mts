import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import { rechercheAvecEtat, resultatsDeSearxng } from "@/lib/web-search";
import { rechercheMistralOuverte } from "@/lib/web/recherche-mistral";
import { DERNIERE_MISE_A_JOUR, SOUS_TRAITANTS } from "@/config/legal";

/**
 * Le moteur de recherche libre — sa demande du 14/10/2026 : « installe le moteur
 * libre ». DuckDuckGo et Yahoo, lus en direct, se fermaient dès la deuxième
 * recherche. SearXNG, sur le serveur, passe en premier ; eux ne servent plus que
 * de secours. Aucun réseau ici : `fetch` est simulé.
 */

describe("ce que rend le moteur libre", () => {
  test("ses résultats, dans la forme des autres moteurs — sans doublon, sans titre vide, sans lien qui n'est pas du web", () => {
    const r = resultatsDeSearxng({
      results: [
        { url: "https://www.hydrotec.example/", title: "Hydrotec &amp; Cie", content: "Machines spéciales à Bayeux", engine: "google" },
        { url: "https://www.hydrotec.example", title: "Hydrotec (le même)", content: "" },
        { url: "javascript:alert(1)", title: "piège" },
        { url: "https://www.agrinor.example/contact", title: "", content: "sans titre" },
      ],
      unresponsive_engines: [],
    });
    assert.deepEqual(r, {
      resultats: [{ title: "Hydrotec & Cie", snippet: "Machines spéciales à Bayeux", url: "https://www.hydrotec.example/" }],
      repondu: true,
    });
  });

  test("« rien trouvé » quand ses moteurs ont répondu ; « pas répondu » quand rien ET des moteurs muets, ou pas sa réponse", () => {
    assert.deepEqual(resultatsDeSearxng({ results: [], unresponsive_engines: [] }), { resultats: [], repondu: true });
    assert.deepEqual(resultatsDeSearxng({ results: [], unresponsive_engines: [["google", "CAPTCHA"]] }), { resultats: [], repondu: false });
    assert.deepEqual(resultatsDeSearxng("<html>erreur</html>"), { resultats: [], repondu: false });
  });
});

describe("⚠️  le moteur libre d'abord, DuckDuckGo et Yahoo en secours", () => {
  const fetchDOrigine = globalThis.fetch;
  const urlDOrigine = process.env.SEARXNG_URL;
  let appels: string[] = [];
  let searxng: "repond" | "en_panne" = "repond";

  beforeEach(() => {
    appels = [];
    globalThis.fetch = (async (adresse: string | URL | Request) => {
      const url = String(adresse instanceof Request ? adresse.url : adresse);
      appels.push(new URL(url).hostname);
      if (url.startsWith("http://searxng.essai:8080/search")) {
        if (searxng === "en_panne") throw new TypeError("fetch failed");
        return new Response(JSON.stringify({ results: [{ url: "https://www.agrinor.example/", title: "Agrinor", content: "Agroalimentaire" }], unresponsive_engines: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      // Les moteurs de secours, fermés comme le 14/10.
      return new Response("<html>anomalie</html>", { status: 503 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
    if (urlDOrigine === undefined) delete process.env.SEARXNG_URL;
    else process.env.SEARXNG_URL = urlDOrigine;
  });

  test("il répond : sa réponse suffit, les moteurs de secours ne sont pas sollicités", async () => {
    process.env.SEARXNG_URL = "http://searxng.essai:8080";
    searxng = "repond";
    const r = await rechercheAvecEtat("Agrinor Saint-Exemple essai 1");
    assert.deepEqual(r, { resultats: [{ title: "Agrinor", snippet: "Agroalimentaire", url: "https://www.agrinor.example/" }], refuse: false });
    assert.deepEqual(appels, ["searxng.essai"]);
  });

  test("il est en panne : les moteurs de secours prennent le relais — et leur refus se dit", async () => {
    process.env.SEARXNG_URL = "http://searxng.essai:8080";
    searxng = "en_panne";
    const r = await rechercheAvecEtat("Agrinor Saint-Exemple essai 2");
    assert.deepEqual(r, { resultats: [], refuse: true });
    assert.equal(appels[0], "searxng.essai");
    assert.ok(appels.length > 1, "les moteurs de secours ont été interrogés");
  });

  test("sans adresse du moteur libre (en développement), il n'est jamais appelé", async () => {
    delete process.env.SEARXNG_URL;
    await rechercheAvecEtat("Agrinor Saint-Exemple essai 3");
    assert.equal(appels.includes("searxng.essai"), false);
  });
});

describe("⚠️  les pages légales disent où partent les mots cherchés — les quatre moteurs, et eux seuls", () => {
  test("Google, Microsoft (Bing), DuckDuckGo et Yahoo sont dans la liste des sous-traitants, pour la recherche", () => {
    const role = (debut: string) => SOUS_TRAITANTS.find((s) => s.nom.startsWith(debut))?.role ?? "";
    assert.match(role("Google Ireland"), /recherche sur le web — interrogé par le moteur de recherche de NØDE OS/);
    assert.match(role("Microsoft Ireland Operations Limited (Bing)"), /Recherche sur le web, interrogé par le moteur de recherche de NØDE OS/);
    assert.match(role("Duck Duck Go"), /interrogé par le moteur de recherche de NØDE OS, et directement quand il ne répond pas/);
    assert.match(role("Yahoo"), /interrogé par le moteur de recherche de NØDE OS, et directement quand il ne répond pas/);
    for (const nom of ["Microsoft Ireland Operations Limited (Bing)", "Duck Duck Go, Inc.", "Yahoo EMEA Limited"]) {
      assert.equal(SOUS_TRAITANTS.find((s) => s.nom === nom)?.horsUe, true, nom);
    }
  });

  test("la date des pages légales est celle de ce changement", () => {
    // ⚠️  Celle de la MISE EN LIGNE, pas de l'écriture : le secours de Mistral
    //     a été publié le 15, donc elle bouge avec lui.
    //     Le 16/10, les conditions générales (forfait Essentiel) l'ont avancée
    //     encore : une date PLUS RÉCENTE ne dément pas celle-ci. Le 18/10, le
    //     planning d'équipe (politique de confidentialité) aussi.
    assert.ok(["15 octobre 2026", "16 octobre 2026", "18 octobre 2026", "19 octobre 2026", "23 octobre 2026"].includes(DERNIERE_MISE_A_JOUR), DERNIERE_MISE_A_JOUR);
  });
});

describe("⚠️  le dernier secours (Brave, en direct ou par Mistral) est dit AUX TROIS ENDROITS, et éteint par défaut", () => {
  const confidentialite = readFileSync(
    new URL("../src/app/(legal)/politique-confidentialite/page.tsx", import.meta.url),
    "utf8",
  );
  const faitsDeNodeIa = readFileSync(
    new URL("../src/lib/orchestrator/response-synthesizer.ts", import.meta.url),
    "utf8",
  );

  test("il ne part pas sans le drapeau du serveur", () => {
    // Le code vit en production bien avant que la fonction soit ouverte : c'est
    // ce qui a permis de publier les phrases et le code dans le même mouvement,
    // sans qu'un seul mot cherché parte avant son oui.
    delete process.env.RECHERCHE_MISTRAL;
    assert.equal(rechercheMistralOuverte(), false);
    process.env.RECHERCHE_MISTRAL = "0";
    assert.equal(rechercheMistralOuverte(), false);
    process.env.RECHERCHE_MISTRAL = "1";
    assert.equal(rechercheMistralOuverte(), true);
    delete process.env.RECHERCHE_MISTRAL;
  });

  test("Brave est inscrit aux sous-traitants, hors UE, et ne reçoit que les mots", () => {
    const brave = SOUS_TRAITANTS.find((s) => s.nom.startsWith("Brave Software"));
    assert.ok(brave, "Brave exécute la recherche : il est un destinataire, donc il est sur la page");
    assert.match(brave.role, /en dernier recours, directement ou lorsqu'elle est confiée à Mistral AI/);
    assert.match(brave.donnees, /mots de la recherche/);
    assert.equal(brave.horsUe, true, "États-Unis");
  });

  test("la politique de confidentialité le dit, et nomme les deux", () => {
    assert.match(confidentialite, /la recherche peut être confiée\s*\n?\s*à Brave Search, directement ou par l&apos;intermédiaire de Mistral AI/);
  });

  test("⚠️  et NØDE IA dit la même chose de lui-même", () => {
    // Sans cette ligne, l'assistant interrogé sur ses propres données
    // répondrait « Google, Bing, DuckDuckGo et Yahoo » — une réponse devenue
    // fausse, et c'est lui qu'on croirait.
    assert.match(faitsDeNodeIa, /confiée à Brave Search, directement ou par l'intermédiaire de Mistral AI/);
  });
});
