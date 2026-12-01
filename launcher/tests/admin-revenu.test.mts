import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { revenuDuParc, tarifMensuelCents, type LigneDeRevenu } from "@/lib/admin/revenu";
import { TOUR_TYPE, coutDuTourCentimes, margesParNiveau, valeurDuCreditCentimes } from "@/lib/admin/marge-ia";
import { PRICING_UPDATED_AT, computeCost, coutAudio, coutPages, priceOf, pricedModels } from "@/config/llm-pricing";
import { CREDITS_PAR_TOUR, MODELES, candidats } from "@/config/modeles-ia";
import { prixMensuelCents } from "@/config/plans";

/**
 * Ce que l'espace d'exploitation AFFICHE : le revenu, les tarifs, la marge.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 04/10/2026, à la demande de Matthias (« vérifie les prix, revenus et modèles
 * de la page admin »), le relevé a trouvé :
 *
 *   • 643 € de revenu mensuel sur une carte, 675 € sur la courbe de la même
 *     page — et AUCUN abonnement dans le parc : deux forfaits accordés ;
 *   • un tableau de tarifs où six lignes sur sept étaient fausses, dont les deux
 *     qui décident du niveau « Expert » — inversées ;
 *   • la transcription des réunions absente du coût de l'IA.
 *
 * Aucun de ces défauts ne lève d'erreur : l'écran affiche un nombre, et le
 * nombre est faux. Chaque cas ci-dessous fixe celui qui est juste.
 */

const ligne = (plan: LigneDeRevenu["plan"], sieges: number, avecAbonnement: boolean, periodicite: LigneDeRevenu["periodicite"] = "month"): LigneDeRevenu => ({
  plan,
  sieges,
  periodicite,
  avecAbonnement,
});

describe("ce qu'une entreprise paie par mois", () => {
  test("la grille par tranches se lit PAR ENTREPRISE", () => {
    // Grille du 18/10/2026. Starter : 69,90 € la première place, 59,90 € de la 2ᵉ
    // à la 4ᵉ, 49,90 € de la 5ᵉ à la 9ᵉ.
    assert.equal(tarifMensuelCents("starter", 1, "month"), 6_990);
    assert.equal(tarifMensuelCents("starter", 2, "month"), 6_990 + 5_990);
    assert.equal(tarifMensuelCents("starter", 7, "month"), 6_990 + 3 * 5_990 + 3 * 4_990);
    // Pro Business : 129,90 €, puis 107,90 €, puis 89,90 €, puis 77,90 € à partir de la 10ᵉ.
    assert.equal(tarifMensuelCents("pro_business", 10, "month"), 12_990 + 3 * 10_790 + 5 * 8_990 + 7_790);
    assert.equal(tarifMensuelCents("pro_business", 10, "month"), prixMensuelCents("pro_business", 10));
  });

  test("⚠️  un abonnement ANNUEL paie dix mois : ramené au mois, dix douzièmes", () => {
    assert.equal(tarifMensuelCents("starter", 1, "year"), 5_825); // 699 € par an
    assert.equal(tarifMensuelCents("pro_business", 1, "year"), Math.round((12_990 * 10) / 12));
    assert.ok(tarifMensuelCents("starter", 3, "year") < tarifMensuelCents("starter", 3, "month"));
  });

  test("Essentiel rapporte 24,90 € par ENTREPRISE, qu'elle soit une ou deux personnes", () => {
    assert.equal(tarifMensuelCents("essentiel", 1, "month"), 2_490);
    assert.equal(tarifMensuelCents("essentiel", 2, "month"), 2_490);
  });

  test("le gratuit ne rapporte rien, le sur-devis n'a pas de prix à inventer", () => {
    assert.equal(tarifMensuelCents("freemium", 2, "month"), 0);
    assert.equal(tarifMensuelCents("en_attente", 2, "month"), 0, "un espace sans forfait ne vaut rien");
    assert.equal(tarifMensuelCents("enterprise", 40, "month"), 0);
    assert.equal(tarifMensuelCents("starter", 0, "month"), 0);
    assert.equal(tarifMensuelCents("starter", -3, "month"), 0);
  });
});

describe("le revenu du parc", () => {
  test("⚠️  le parc du 04/10/2026 : deux forfaits accordés, trois gratuits — ZÉRO revenu", () => {
    const parc = [
      ligne("freemium", 1, false),
      ligne("freemium", 1, false),
      ligne("freemium", 1, false),
      ligne("pro_business", 10, false),
      ligne("pro_business", 1, false),
    ];
    const r = revenuDuParc(parc);
    // La page annonçait 643 € ici, 675 € là. Personne ne payait.
    assert.equal(r.mrrCents, 0);
    assert.equal(r.clientsPayants, 0);
    // Ce que valent ces forfaits au tarif public est dit À PART, entreprise par
    // entreprise — 675 € à la grille du 04/10, 848 € à celle du 16/10/2026, 1 110,90 € à
    // celle du 18/10 —
    // et jamais places additionnées.
    assert.deepEqual(r.accordes, { entreprises: 2, valeurCents: 98_100 + 12_990 });
  });

  test("⚠️  les places ne s'additionnent pas d'une entreprise à l'autre", () => {
    const parc = [ligne("starter", 2, true), ligne("starter", 2, true), ligne("starter", 2, true)];
    const r = revenuDuParc(parc);
    assert.equal(r.mrrCents, 3 * (6_990 + 5_990), "trois fois 129,80 €");
    // Six places additionnées puis tarifées auraient mis la 5ᵉ et la 6ᵉ au prix de la troisième tranche.
    assert.notEqual(r.mrrCents, prixMensuelCents("starter", 6));
    assert.equal(r.clientsPayants, 3, "trois ENTREPRISES — pas « un forfait »");
  });

  test("abonnés et accordés se comptent séparément ; les annuels sont dits", () => {
    const r = revenuDuParc([
      ligne("starter", 3, true),
      ligne("pro_business", 4, true, "year"),
      ligne("pro_business", 2, false),
      ligne("enterprise", 60, true),
      ligne("freemium", 2, false),
    ]);
    const starter = 6_990 + 2 * 5_990;
    const proAnnuel = Math.round(((12_990 + 3 * 10_790) * 10) / 12);
    assert.equal(r.mrrCents, starter + proAnnuel);
    assert.equal(r.clientsPayants, 2);
    assert.equal(r.clientsAnnuels, 1);
    assert.deepEqual(r.accordes, { entreprises: 1, valeurCents: 12_990 + 10_790 });
    assert.equal(r.surDevis, 1, "un forfait sans prix public est compté, jamais chiffré");
  });

  test("un parc vide ne rapporte rien, et ne lève rien", () => {
    assert.deepEqual(revenuDuParc([]), { mrrCents: 0, clientsPayants: 0, clientsAnnuels: 0, accordes: { entreprises: 0, valeurCents: 0 }, surDevis: 0 });
  });
});

describe("les tarifs du fournisseur", () => {
  test("les prix en dollars relevés le 04/10/2026 — confirmés ligne à ligne par le relevé de coûts du 13/10/2026", () => {
    // La date affichée à côté des coûts est celle du dernier RAPPROCHEMENT avec une
    // facture (`tests/tarifs-ia.test.mts`) : les prix en dollars, eux, n'ont pas bougé.
    assert.equal(PRICING_UPDATED_AT, "2026-10-13");
    const prix = (m: string) => {
      const p = priceOf(m);
      return p ? [p.inputUsdPerMillion, p.outputUsdPerMillion] : null;
    };
    // ⚠️  Les deux lignes qui étaient INVERSÉES : Large coûtait 2 $ / 6 $, Medium 0,40 $ / 2 $.
    assert.deepEqual(prix("mistral-large-2512"), [0.5, 1.5]);
    assert.deepEqual(prix("mistral-medium-2604"), [1.5, 7.5]);
    assert.deepEqual(prix("mistral-small-2603"), [0.15, 0.6]);
    assert.deepEqual(prix("ministral-14b-2512"), [0.2, 0.2]);
    assert.deepEqual(prix("ministral-8b-2512"), [0.15, 0.15]);
    assert.deepEqual(prix("ministral-3b-2512"), [0.1, 0.1]);
    assert.deepEqual(prix("codestral-2508"), [0.3, 0.9]);
  });

  test("⚠️  le nom sous lequel le fournisseur SIGNE sa réponse a un tarif, lui aussi", () => {
    // Un appel à `mistral-medium-2508` revient signé « mistral-medium-3-5 » : sans
    // tarif, l'appel le plus cher du produit était compté pour zéro.
    for (const nom of ["mistral-medium-3-5", "mistral-medium-3.5", "mistral-medium", "mistral-medium-latest"]) {
      assert.deepEqual(priceOf(nom), priceOf("mistral-medium-2604"), nom);
    }
    assert.equal(priceOf("modele-inconnu"), null, "un modèle absent coûte un montant INCONNU, pas zéro");
  });

  test("aucun modèle du catalogue n'est servi sans tarif", () => {
    for (const m of MODELES) assert.ok(priceOf(m.id), `${m.id} n'a pas de tarif : son coût serait compté pour zéro`);
    assert.ok(pricedModels().length >= 7);
  });

  test("le coût d'un appel, au micro-euro", () => {
    // 13 000 jetons envoyés, 500 reçus, par Mistral Large 3 : 0,00725 $, soit 0,00616 €
    // au rapport de la grille en euros du fournisseur (0,85 — il était compté à 0,92).
    assert.deepEqual(computeCost("mistral-large-2512", 13_000, 500), { costMicros: 6_163, priceKnown: true });
    assert.deepEqual(computeCost("modele-inconnu", 1_000, 1_000), { costMicros: 0, priceKnown: false });
  });

  test("⚠️  une heure de réunion et un PDF de dix pages ont un coût, eux aussi", () => {
    // 0,003 $ la minute : une heure vaut 0,18 $, soit 0,153 €.
    assert.deepEqual(coutAudio("voxtral-mini-latest", 3_600), { costMicros: 153_000, priceKnown: true });
    // 4 $ les mille pages : dix pages valent 0,04 $, soit 0,034 €.
    assert.deepEqual(coutPages("mistral-ocr-latest", 10), { costMicros: 34_000, priceKnown: true });
    // Un service sans tarif est dit sans tarif — jamais gratuit.
    assert.equal(coutAudio("autre-modele", 60).priceKnown, false);
    assert.equal(coutPages("autre-modele", 3).priceKnown, false);
    assert.equal(coutAudio("voxtral-mini-latest", Number.NaN).priceKnown, false);
  });
});

describe("ce que coûte et rapporte un tour d'agent", () => {
  test("un crédit vaut de 0,67 à 1 centime, selon la recharge", () => {
    const v = valeurDuCreditCentimes();
    assert.equal(v.max, 1);
    assert.ok(Math.abs(v.min - 200 / 300) < 1e-9, "200 € les 30 000 crédits");
  });

  test("le tour type : treize mille jetons envoyés, cinq cents reçus", () => {
    assert.deepEqual(TOUR_TYPE, { jetonsEntree: 13_000, jetonsSortie: 500 });
    const large = coutDuTourCentimes("mistral-large-2512") ?? 0;
    const medium = coutDuTourCentimes("mistral-medium-2604") ?? 0;
    // Sans aucun jeton en cache : le tour type est le cas le PLUS cher, à dessein.
    assert.ok(Math.abs(large - 0.616) < 0.001, `Large 3 : ${large} c€`);
    assert.ok(Math.abs(medium - 1.976) < 0.001, `Medium 3.5 : ${medium} c€`);
    assert.equal(coutDuTourCentimes("modele-inconnu"), null);
  });

  test("⚠️  AUCUN niveau n'est servi à perte par son modèle de tête", () => {
    // C'est la garde : l'ordre des modèles avait été décidé sur un tarif périmé,
    // et le niveau « Expert » se serait vendu sous son coût.
    const tetes = margesParNiveau().filter((l) => l.tete);
    assert.deepEqual(tetes.map((l) => [l.niveau, l.modele]), [
      ["moyen", candidats("moyen", true)[0].id],
      ["fort", candidats("fort", true)[0].id],
    ]);
    for (const l of tetes) {
      assert.ok(l.coutCentimes !== null, `${l.modele} : tarif inconnu`);
      assert.ok((l.margePctMin ?? -1) > 0, `${l.libelle} servi par ${l.modele} : marge de ${l.margePctMin} % sur la plus grosse recharge`);
      assert.equal(l.credits, CREDITS_PAR_TOUR[l.niveau]);
    }
  });

  test("le modèle « sur demande » est montré pour ce qu'il coûterait : à perte, au mieux à l'équilibre", () => {
    const medium = margesParNiveau().find((l) => l.modele === "mistral-medium-2604");
    assert.ok(medium && !medium.tete);
    assert.equal(medium.niveau, "fort");
    assert.ok((medium.margePctMin ?? 0) < 0, "deux crédits ne couvrent pas un tour de Medium 3.5");
    // Au rapport réel de la grille en euros (13/10/2026), la plus petite recharge —
    // le crédit le plus cher — couvre tout juste le tour : 1,98 c€ pour 2,00 c€.
    // Ce n'est pas une marge : il reste « sur demande ».
    assert.ok((medium.margePctMax ?? 100) <= 2, `au mieux l'équilibre : ${medium.margePctMax} %`);
  });
});
