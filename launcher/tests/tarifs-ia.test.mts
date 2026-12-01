import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { computeCost, priceOf, PART_DU_CACHE, PRICING_UPDATED_AT, USD_TO_EUR } from "@/config/llm-pricing";
import { jetonsEnCache } from "@/lib/llm/egress";

/**
 * Le tarif du produit, rapproché d'un VRAI relevé du fournisseur.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 13/10/2026, le propriétaire a collé le relevé de coûts de son compte chez
 * le fournisseur — 4,30 €, avec pour chaque modèle l'usage, le prix unitaire et
 * le coût — en demandant « si tout est à jour ».
 *
 * Les prix en dollars du catalogue l'étaient. Le calcul, non : passé par
 * `computeCost`, le même usage donnait 6,60 €. Deux causes :
 *
 *   1. le fournisseur facture en euros au prix en dollars × 0,85, et nous
 *      appliquions 0,92 ;
 *   2. 43 % des jetons d'entrée du relevé étaient « en cache », facturés à 10 %
 *      du prix — nous ne lisions pas ce compte, tout partait au prix plein.
 *
 * Le relevé est recopié ci-dessous tel qu'il a été donné. Tant que ces tests
 * passent, ce que l'espace d'exploitation annonce est ce que la facture dira.
 */

/** Une famille du relevé : jetons en MILLIONS, coûts en euros, prix en euros par million. */
interface Ligne {
  modele: string;
  /** Entrée facturée au prix plein — HORS cache. */
  entree: number;
  cache: number;
  sortie: number;
  prix: { entree: number; cache: number; sortie: number };
  cout: { entree: number; cache: number; sortie: number };
}

// Le relevé du 13/10/2026, ligne pour ligne.
const RELEVE: Ligne[] = [
  { modele: "ministral-14b-2512", entree: 10.91, cache: 6.44, sortie: 0.23938, prix: { entree: 0.17, cache: 0.02, sortie: 0.17 }, cout: { entree: 1.85, cache: 0.11, sortie: 0.04 } },
  { modele: "mistral-medium-2604", entree: 1.2, cache: 0.11827, sortie: 0.0136, prix: { entree: 1.28, cache: 0.13, sortie: 6.38 }, cout: { entree: 1.53, cache: 0.02, sortie: 0.09 } },
  { modele: "mistral-large-2512", entree: 0.65359, cache: 0.66534, sortie: 0.02558, prix: { entree: 0.43, cache: 0.04, sortie: 1.28 }, cout: { entree: 0.28, cache: 0.03, sortie: 0.03 } },
  { modele: "ministral-8b-2512", entree: 1.78, cache: 2.69, sortie: 0.05715, prix: { entree: 0.13, cache: 0.01, sortie: 0.13 }, cout: { entree: 0.23, cache: 0.03, sortie: 0.01 } },
  { modele: "mistral-small-2603", entree: 0.10677, cache: 1.27, sortie: 0.01283, prix: { entree: 0.13, cache: 0.01, sortie: 0.51 }, cout: { entree: 0.01, cache: 0.02, sortie: 0.01 } },
];
/** Le total du relevé, et ce qu'y pèse le seul modèle qui n'est pas du catalogue (« zai-glm-5-3 »). */
const TOTAL_DU_RELEVE = 4.3;
const HORS_CATALOGUE = 0.02;

const M = 1_000_000;
const euros = (micros: number) => micros / M;
const centimes = (e: number) => Math.round(e * 100) / 100;
/** Le coût d'une ligne, comme le produit le calcule : l'API rend l'entrée CACHE COMPRIS. */
const coutDe = (l: Ligne, avecCache = true) =>
  euros(computeCost(l.modele, Math.round((l.entree + l.cache) * M), Math.round(l.sortie * M), avecCache ? Math.round(l.cache * M) : 0).costMicros);

describe("⚠️  le relevé du fournisseur du 13/10/2026, rejoué par le calcul du produit", () => {
  test("chaque prix unitaire du relevé — entrée, cache, sortie — est celui que le produit applique", () => {
    for (const l of RELEVE) {
      const entree = euros(computeCost(l.modele, M, 0).costMicros);
      const cache = euros(computeCost(l.modele, M, 0, M).costMicros);
      const sortie = euros(computeCost(l.modele, 0, M).costMicros);
      // Le relevé arrondit au centime ; un demi-centime se lit dans un sens ou dans l'autre
      // (0,0425 € y est écrit « 0,04 », 0,425 € « 0,43 ») : un centime de marge, pas plus.
      assert.ok(Math.abs(entree - l.prix.entree) <= 0.0051, `${l.modele} entrée : ${entree} contre ${l.prix.entree}`);
      assert.ok(Math.abs(cache - l.prix.cache) <= 0.0051, `${l.modele} cache : ${cache} contre ${l.prix.cache}`);
      assert.ok(Math.abs(sortie - l.prix.sortie) <= 0.0051, `${l.modele} sortie : ${sortie} contre ${l.prix.sortie}`);
    }
  });

  test("chaque modèle coûte ce que le relevé lui compte, au centime et demi près", () => {
    for (const l of RELEVE) {
      const attendu = l.cout.entree + l.cout.cache + l.cout.sortie;
      // Trois lignes arrondies chacune au centime : un centime et demi d'écart possible.
      assert.ok(Math.abs(coutDe(l) - attendu) <= 0.016, `${l.modele} : ${coutDe(l).toFixed(4)} € contre ${attendu.toFixed(2)} € au relevé`);
    }
  });

  test("⚠️  le TOTAL : 4,28 € calculés pour 4,30 € facturés — l'écart est le modèle hors catalogue", () => {
    const total = RELEVE.reduce((s, l) => s + coutDe(l), 0);
    assert.equal(centimes(total), centimes(TOTAL_DU_RELEVE - HORS_CATALOGUE));
  });

  test("⚠️  sans le compte du cache, le même usage serait surestimé de plus d'un tiers", () => {
    const sansCache = RELEVE.reduce((s, l) => s + coutDe(l, false), 0);
    assert.ok(sansCache > 6, `${sansCache.toFixed(2)} €`);
    // Et le cache pesait bien 43 % des jetons d'entrée de ce relevé.
    const cache = RELEVE.reduce((s, l) => s + l.cache, 0);
    const entree = RELEVE.reduce((s, l) => s + l.entree + l.cache, 0);
    assert.equal(Math.round((cache / entree) * 100), 43);
  });

  test("le rapport euro/dollar est celui de la grille du fournisseur, pas un cours de change", () => {
    assert.equal(USD_TO_EUR, 0.85);
    assert.equal(PART_DU_CACHE, 0.1);
    // 0,20 $ → 0,17 € ; 1,50 $ → 1,275 € (« 1,28 ») ; 7,50 $ → 6,375 € (« 6,38 »).
    assert.equal(computeCost("ministral-14b-2512", M, 0).costMicros, 170_000);
    assert.equal(computeCost("mistral-medium-2604", M, 0).costMicros, 1_275_000);
    assert.equal(computeCost("mistral-medium-2604", 0, M).costMicros, 6_375_000);
    assert.ok(PRICING_UPDATED_AT >= "2026-10-13", "la date affichée à côté des coûts est celle du dernier rapprochement");
  });
});

describe("les noms sous lesquels le relevé facture", () => {
  test("tout nom du relevé qui est un modèle du catalogue a un tarif — daté, alias, ou autre nom", () => {
    const noms = [
      "ministral-14b-2512", "mistral-medium-2604", "mistral-large-2512", "ministral-8b-2512", "mistral-small-2603",
      "mistral-medium-3-5", "mistral-medium-latest", "mistral-large-latest", "mistral-small-latest",
      "magistral-medium-latest", "magistral-small-latest",
    ];
    for (const nom of noms) assert.ok(priceOf(nom), `${nom} n'a pas de tarif`);
    // Les deux « magistral » sont facturés au prix de Medium 3.5 et de Small 4 : le relevé le dit.
    assert.deepEqual(priceOf("magistral-medium-latest"), priceOf("mistral-medium-2604"));
    assert.deepEqual(priceOf("magistral-small-latest"), priceOf("mistral-small-2603"));
  });

  test("⚠️  un modèle qui n'est pas du catalogue reste SANS tarif : son coût est inconnu, pas nul ni deviné", () => {
    assert.equal(priceOf("zai-glm-5-3"), null);
    assert.deepEqual(computeCost("zai-glm-5-3", 7_540, 1_640, 0), { costMicros: 0, priceKnown: false });
  });
});

describe("le compte du cache ne peut ni offrir une remise imaginaire, ni rendre un coût négatif", () => {
  const plein = computeCost("ministral-14b-2512", 10_000, 0).costMicros;

  test("aucun cache : le prix plein, comme avant", () => {
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, 0).costMicros, plein);
    assert.equal(plein, 1_700);
  });

  test("la part en cache est à 10 %, le reste au prix plein", () => {
    // 8 000 en cache sur 10 000 : 2 000 × 0,17 + 8 000 × 0,017 = 340 + 136 micro-euros… par millier.
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, 8_000).costMicros, 476);
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, 10_000).costMicros, 170);
  });

  test("⚠️  un compte plus grand que l'entrée, négatif ou illisible : borné, jamais en dessous de l'entrée tout en cache", () => {
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, 50_000).costMicros, 170);
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, -5_000).costMicros, plein);
    assert.equal(computeCost("ministral-14b-2512", 10_000, 0, Number.NaN).costMicros, plein);
    assert.equal(computeCost("ministral-14b-2512", 0, 500, 9_000).costMicros, 85, "la sortie n'a pas de cache");
  });
});

describe("le compte du cache, lu dans la réponse du fournisseur", () => {
  test("il est dans « usage.prompt_tokens_details.cached_tokens »", () => {
    assert.equal(jetonsEnCache({ prompt_tokens: 1013, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 1008 } }), 1008);
  });

  test("absent, nul, mal formé : zéro — un décompte illisible n'offre pas de remise", () => {
    assert.equal(jetonsEnCache(undefined), 0);
    assert.equal(jetonsEnCache(null), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100 }), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100, prompt_tokens_details: null }), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100, prompt_tokens_details: {} }), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: -64 } }), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: "64" as unknown as number } }), 0);
    assert.equal(jetonsEnCache({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 64.9 } }), 64);
  });
});

describe("⚠️  du fournisseur jusqu'au coût enregistré : le compte du cache ne se perd pas en route", () => {
  const source = (f: string) => readFileSync(path.join(import.meta.dirname, "..", "src", f), "utf8");
  const sortie = source("lib/llm/egress.ts");
  const enregistreur = source("lib/llm/usage-recorder.ts");

  test("la sortie unique lit le compte du cache aux DEUX endroits où le fournisseur rend son décompte", () => {
    // En flux (la boucle des assistants) et hors flux (tout le reste).
    assert.match(sortie, /cachedTokens = jetonsEnCache\(evenement\.usage\) \|\| cachedTokens;/);
    assert.match(sortie, /const cachedTokens = jetonsEnCache\(data\.usage\);/);
  });

  test("…et le passe à l'enregistrement, pour les deux", () => {
    // Deux enregistrements portent le décompte RÉEL du fournisseur ; le troisième, quand le
    // flux est coupé, ne porte qu'une estimation — sans compte de cache, donc au prix plein.
    const avecCache = sortie.match(/promptTokens,\n\s+completionTokens,\n\s+cachedTokens,\n\s+latencyMs: Date\.now\(\) - startedAt,/g) ?? [];
    assert.equal(avecCache.length, 2);
  });

  test("l'enregistrement calcule le coût AVEC le compte du cache", () => {
    assert.match(enregistreur, /computeCost\(\s*record\.model,\s*record\.promptTokens,\s*record\.completionTokens,\s*record\.cachedTokens \?\? 0,\s*\)/);
  });
});
