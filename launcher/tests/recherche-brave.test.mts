import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { coutRecherches } from "@/config/llm-pricing";
import { chercherParBrave, cleBrave, resultatsDeBrave } from "@/lib/web/recherche-brave";

/**
 * « Oui, passe à Brave » — le propriétaire, 16/10/2026, après avoir vu que le
 * connecteur de Mistral (qui interroge Brave) coûtait près de 3 centimes la
 * recherche.
 *
 * Ce que ces tests tiennent : la forme de la requête, telle que la
 * documentation de Brave la décrit (le service lui-même n'a jamais été joint —
 * la clé est à créer) ; ce qu'on garde de la réponse ; et qu'aucun appel ne
 * part sans clé, ni au-delà de la bride.
 */

const REPONSE = {
  type: "search",
  query: { original: "menuiserie Bayeux", more_results_available: true },
  web: {
    type: "search",
    results: [
      { title: "Menuiserie <strong>Martin</strong> &amp; Fils", url: "https://menuiserie-martin.example/", description: "Escaliers en chêne à <strong>Bayeux</strong> depuis 1987." },
      { title: "Doublon", url: "https://menuiserie-martin.example/", description: "Même page." },
      { title: "Pas une page", url: "javascript:alert(1)", description: "" },
      { title: "", url: "http://annuaire.example/menuiseries-bayeux", description: null },
      null,
    ],
  },
};

describe("ce qu'on garde d'une réponse de Brave", () => {
  test("titre et extrait sans balises, adresses http(s) seulement, sans doublon", () => {
    assert.deepEqual(resultatsDeBrave(REPONSE), [
      { title: "Menuiserie Martin & Fils", snippet: "Escaliers en chêne à Bayeux depuis 1987.", url: "https://menuiserie-martin.example/" },
      { title: "http://annuaire.example/menuiseries-bayeux", snippet: "", url: "http://annuaire.example/menuiseries-bayeux" },
    ]);
  });

  test("une réponse sans résultats web ne rend rien", () => {
    for (const corps of [null, {}, { web: {} }, { web: { results: "x" } }, "texte"]) assert.deepEqual(resultatsDeBrave(corps), []);
  });

  test("douze résultats au plus", () => {
    const beaucoup = { web: { results: Array.from({ length: 20 }, (_, i) => ({ title: `R${i}`, url: `https://exemple.fr/${i}`, description: "" })) } };
    assert.equal(resultatsDeBrave(beaucoup).length, 12);
  });

  test("son prix entre dans la marge : 5 $ les 1 000", () => {
    assert.deepEqual(coutRecherches("brave-web-search", 1), { costMicros: 4_250, priceKnown: true });
  });
});

describe("l'appel", () => {
  let n = 0;
  const imputation = () => ({ tenantId: `essai-brave-${++n}`, userId: "marie" });

  async function avecFetch<T>(reponse: () => Response, essai: (appels: { url: string; init?: RequestInit }[]) => Promise<T>): Promise<T> {
    const appels: { url: string; init?: RequestInit }[] = [];
    const avant = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      appels.push({ url: String(url), init });
      return reponse();
    }) as typeof fetch;
    try {
      return await essai(appels);
    } finally {
      globalThis.fetch = avant;
    }
  }

  async function avecCle<T>(cle: string | undefined, essai: () => Promise<T>): Promise<T> {
    const avant = process.env.BRAVE_SEARCH_API_KEY;
    if (cle === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
    else process.env.BRAVE_SEARCH_API_KEY = cle;
    try {
      return await essai();
    } finally {
      if (avant === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
      else process.env.BRAVE_SEARCH_API_KEY = avant;
    }
  }

  test("⚠️  sans clé posée, rien ne part", async () => {
    await avecCle(undefined, () =>
      avecFetch(
        () => new Response("{}"),
        async (appels) => {
          assert.equal(cleBrave(), null);
          assert.deepEqual(await chercherParBrave("menuiserie Bayeux", imputation()), { repondu: false, resultats: [] });
          assert.equal(appels.length, 0);
        },
      ),
    );
    await avecCle("   ", async () => assert.equal(cleBrave(), null));
  });

  test("la requête : l'adresse de Brave, la clé dans son en-tête, la France et le français", async () => {
    await avecCle("cle-d-essai", () =>
      avecFetch(
        () => new Response(JSON.stringify(REPONSE), { status: 200 }),
        async (appels) => {
          const r = await chercherParBrave("menuiserie Bayeux", imputation());
          assert.equal(r.repondu, true);
          assert.equal(r.resultats.length, 2);
          const url = new URL(appels[0].url);
          assert.equal(url.origin + url.pathname, "https://api.search.brave.com/res/v1/web/search");
          assert.equal(url.searchParams.get("q"), "menuiserie Bayeux");
          assert.equal(url.searchParams.get("country"), "FR");
          assert.equal(url.searchParams.get("search_lang"), "fr");
          assert.equal((appels[0].init?.headers as Record<string, string>)["X-Subscription-Token"], "cle-d-essai");
        },
      ),
    );
  });

  test("un refus de Brave : « pas répondu », jamais « rien trouvé »", async () => {
    await avecCle("cle-d-essai", () =>
      avecFetch(
        () => new Response("{}", { status: 429 }),
        async () => assert.deepEqual(await chercherParBrave("menuiserie Bayeux", imputation()), { repondu: false, resultats: [] }),
      ),
    );
  });

  test("⚠️  la bride vaut pour Brave : une recherche payante par personne toutes les cinq minutes", async () => {
    await avecCle("cle-d-essai", () =>
      avecFetch(
        () => new Response(JSON.stringify(REPONSE), { status: 200 }),
        async (appels) => {
          const qui = imputation();
          assert.equal((await chercherParBrave("première", qui)).repondu, true);
          assert.equal((await chercherParBrave("deuxième", qui)).repondu, false);
          assert.equal(appels.length, 1);
        },
      ),
    );
  });
});
