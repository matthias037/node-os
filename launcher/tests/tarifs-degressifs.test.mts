import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  GRILLES,
  PLANS,
  estPayant,
  prixDuSiegeCents,
  prixMensuelCents,
  prixPlancherCents,
  prixPremierSiegeCents,
  tranchesAffichees,
  tranchesPourPeriodicite,
  type PlanId,
} from "@/config/plans";
import {
  eurosDe,
  forfaitConseille,
  grilleEnPhrase,
  lignesDeGrille,
  placesMaxEnLigne,
  rang,
  repartition,
} from "@/lib/billing/grille";
import { ecartDePrix, type PrixStripeLu } from "@/lib/billing/tranches-stripe";
import { intervalForPrice, planForPrice } from "@/lib/billing/stripe";

/**
 * Les prix dégressifs par tranches (29/09/2026).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. Une facture qui BAISSE quand l'équipe grandit. C'est ce que produirait
 *      une grille « par paliers » (volume) : neuf places à 28 € = 252 €, dix à
 *      24 € = 240 €. Le client le verrait, et aurait raison de s'en étonner.
 *
 *   2. Une caisse qui ouvre un paiement sur un prix Stripe dont la grille n'est
 *      pas celle que la page affiche — en particulier l'ANCIEN prix unique,
 *      encore dans le `.env` du serveur entre le déploiement et la pose des
 *      nouveaux identifiants.
 *
 *   3. Un abonné à l'ancien prix unique qui cesse d'être reconnu par le webhook
 *      quand les variables `STRIPE_PRICE_*` changent : son prochain événement
 *      répondrait « prix non reconnu » et plus aucun changement de forfait ne
 *      s'appliquerait, en silence.
 */

const PAYANTS = ["starter", "pro_business"] as const;
const NBSP = " ";

describe("la grille", () => {
  test("est bien formée : bornes croissantes, dernière tranche sans limite, prix entiers positifs", () => {
    for (const plan of PAYANTS) {
      const grille = GRILLES[plan];
      assert.ok(grille.length >= 2, plan);
      assert.equal(grille[grille.length - 1].jusqua, null, `${plan} : Stripe exige une dernière tranche sans limite`);
      for (let i = 0; i < grille.length; i++) {
        assert.ok(Number.isInteger(grille[i].cents) && grille[i].cents > 0, `${plan} tranche ${i + 1}`);
        if (i < grille.length - 1) {
          const borne = grille[i].jusqua;
          assert.ok(borne !== null && Number.isInteger(borne) && borne >= 1, `${plan} tranche ${i + 1}`);
          if (i > 0) assert.ok(borne > (grille[i - 1].jusqua as number), `${plan} : bornes croissantes`);
        }
      }
    }
  });

  test("est la grille des forfaits payants, et d'eux seuls", () => {
    assert.equal(PLANS.starter.tranches, GRILLES.starter);
    assert.equal(PLANS.pro_business.tranches, GRILLES.pro_business);
    assert.equal(estPayant("freemium"), false);
    assert.equal(estPayant("enterprise"), false);
    assert.equal(estPayant("starter"), true);
    assert.equal(estPayant("pro_business"), true);
    assert.equal(prixMensuelCents("enterprise", 5), null, "le sur-devis n'a pas de prix public");
    assert.equal(prixMensuelCents("freemium", 2), 0);
  });

  test("totaux attendus, place par place", () => {
    const attendus: Record<(typeof PAYANTS)[number], Array<[number, number]>> = {
      // Grille du 18/10/2026 : Starter 69,90 · 59,90 · 49,90 · 42,90, Pro 129,90 · 107,90 · 89,90 · 77,90.
      starter: [[1, 6990], [2, 12980], [3, 18970], [4, 24960], [5, 29950], [7, 39930]],
      pro_business: [[1, 12990], [3, 34570], [4, 45360], [5, 54350], [9, 90310], [10, 98100], [20, 176000]],
    };
    for (const plan of PAYANTS) {
      for (const [sieges, cents] of attendus[plan]) {
        assert.equal(prixMensuelCents(plan, sieges), cents, `${plan} × ${sieges}`);
      }
    }
  });

  test("la hausse du 18/10/2026 garde la forme de la grille : chaque tranche monte comme la première", () => {
    // Décision de Matthias : « le starter à 69,90 et le pro à 129,90, et garde les
    // prix dégressifs ». Chaque tranche monte dans la proportion de la première
    // (+43 % en Starter, +31 % en Pro), arrondie à 0,90 €.
    const AVANT = {
      starter: [4900, 4200, 3500, 3000],
      pro_business: [9900, 8200, 6900, 5900],
    } as const;
    const BORNES = { starter: [1.42, 1.43], pro_business: [1.3, 1.325] } as const;
    for (const plan of PAYANTS) {
      GRILLES[plan].forEach((tranche, i) => {
        const hausse = tranche.cents / AVANT[plan][i];
        assert.ok(hausse >= BORNES[plan][0] && hausse <= BORNES[plan][1], `${plan} tranche ${i + 1} : ×${hausse.toFixed(3)}`);
        assert.equal(tranche.cents % 100, 90, "à 0,90 €");
      });
    }
    assert.equal(prixPremierSiegeCents("starter"), 6990);
    assert.equal(prixPremierSiegeCents("pro_business"), 12990);
    // 3 personnes en Starter : 189,70 € (133 € avant).
    assert.equal(prixMensuelCents("starter", 3), 18970);
  });
});

describe("la facture ne baisse jamais quand l'équipe grandit", () => {
  // Au-delà du plafond aussi : la grille Stripe couvre toutes les quantités, et
  // relever un plafond un jour ne doit rien casser.
  const JUSQUA = 40;

  test("le total croît à chaque place ajoutée", () => {
    for (const plan of PAYANTS) {
      for (let n = 1; n < JUSQUA; n++) {
        const ici = prixMensuelCents(plan, n) as number;
        const suivant = prixMensuelCents(plan, n + 1) as number;
        assert.ok(suivant > ici, `${plan} : ${n + 1} places (${suivant}) ≤ ${n} places (${ici})`);
      }
    }
  });

  test("chaque place coûte au plus autant que la précédente", () => {
    for (const plan of PAYANTS) {
      for (let n = 1; n < JUSQUA; n++) {
        assert.ok(
          (prixDuSiegeCents(plan, n + 1) as number) <= (prixDuSiegeCents(plan, n) as number),
          `${plan} : la place ${n + 1} coûte plus que la ${n}`,
        );
      }
    }
  });

  test("le prix moyen par personne baisse avec la taille de l'équipe", () => {
    for (const plan of PAYANTS) {
      for (let n = 1; n < JUSQUA; n++) {
        const moyenIci = (prixMensuelCents(plan, n) as number) / n;
        const moyenSuivant = (prixMensuelCents(plan, n + 1) as number) / (n + 1);
        assert.ok(moyenSuivant <= moyenIci, `${plan} : moyenne en hausse à ${n + 1} places`);
      }
    }
  });

  test("la première place est la plus chère, la dernière sous le plafond la moins chère", () => {
    for (const plan of PAYANTS) {
      const max = PLANS[plan].maxSeats;
      for (let n = 1; n <= max; n++) {
        const p = prixDuSiegeCents(plan, n) as number;
        assert.ok(p <= (prixPremierSiegeCents(plan) as number), `${plan} place ${n}`);
        assert.ok(p >= (prixPlancherCents(plan) as number), `${plan} place ${n}`);
      }
    }
  });
});

describe("la grille affichée", () => {
  test("s'arrête au plafond de places du forfait", () => {
    assert.deepEqual(tranchesAffichees("starter"), [
      { de: 1, a: 1, cents: 6990 },
      { de: 2, a: 4, cents: 5990 },
      { de: 5, a: 7, cents: 4990 },
    ]);
    assert.deepEqual(tranchesAffichees("pro_business"), [
      { de: 1, a: 1, cents: 12990 },
      { de: 2, a: 4, cents: 10790 },
      { de: 5, a: 9, cents: 8990 },
      { de: 10, a: 20, cents: 7790 },
    ]);
    assert.deepEqual(tranchesAffichees("enterprise"), []);
  });

  test("dit le même total que la facture, au plafond", () => {
    for (const plan of PAYANTS) {
      const somme = tranchesAffichees(plan).reduce((s, t) => s + (t.a - t.de + 1) * t.cents, 0);
      assert.equal(somme, prixMensuelCents(plan, PLANS[plan].maxSeats), plan);
    }
  });

  test("se dit en une phrase française, sans euro orphelin en fin de ligne", () => {
    assert.equal(
      grilleEnPhrase(tranchesAffichees("starter")),
      `69,90${NBSP}€ pour la 1re personne, 59,90${NBSP}€ de la 2e à la 4e, 49,90${NBSP}€ de la 5e à la 7e`,
    );
    assert.equal(
      grilleEnPhrase([{ de: 1, a: 3, cents: 3900 }, { de: 4, a: 4, cents: 2800 }]),
      `39${NBSP}€ de la 1re à la 3e personne, 28${NBSP}€ pour la 4e`,
    );
    assert.equal(grilleEnPhrase([]), null);
  });

  test("se dit aussi en lignes, une tranche par ligne, pour les cartes de la page publique", () => {
    // En phrase, la grille du Pro Business passait sur trois lignes dans une
    // carte étroite et débordait de sa hauteur réservée (29/09/2026).
    assert.deepEqual(lignesDeGrille(tranchesAffichees("pro_business").slice(1)), [
      { places: "de la 2e à la 4e", prix: `107,90${NBSP}€` },
      { places: "de la 5e à la 9e", prix: `89,90${NBSP}€` },
      { places: "de la 10e à la 20e", prix: `77,90${NBSP}€` },
    ]);
    assert.deepEqual(lignesDeGrille([{ de: 5, a: 5, cents: 2800 }]), [{ places: "la 5e", prix: `28${NBSP}€` }]);
  });

  test("écrit les montants à la française", () => {
    assert.equal(eurosDe(3900), `39${NBSP}€`);
    assert.equal(eurosDe(2850), `28,50${NBSP}€`);
    assert.match(eurosDe(106600), new RegExp(`^1\\s066${NBSP}€$`, "u"));
    assert.equal(rang(1), "1re");
    assert.equal(rang(2), "2e");
  });
});

describe("le curseur « Combien êtes-vous ? » de la page publique", () => {
  const lire = (relatif: string) => readFileSync(path.join(path.resolve(import.meta.dirname, ".."), relatif), "utf8");

  test("répartit l'équipe entre les tranches, saturées au plafond", () => {
    assert.deepEqual(repartition(tranchesAffichees("starter"), 1), [1, 0, 0]);
    assert.deepEqual(repartition(tranchesAffichees("starter"), 5), [1, 3, 1]);
    assert.deepEqual(repartition(tranchesAffichees("pro_business"), 12), [1, 3, 5, 3]);
    assert.deepEqual(repartition(tranchesAffichees("starter"), 30), [1, 3, 3]);
  });

  test("les lignes « 3 × 33 € » redonnent exactement le total facturé", () => {
    for (const plan of PAYANTS) {
      const tranches = tranchesAffichees(plan);
      for (let n = 1; n <= PLANS[plan].maxSeats; n++) {
        const somme = repartition(tranches, n).reduce((s, nb, i) => s + nb * tranches[i].cents, 0);
        assert.equal(somme, prixMensuelCents(plan, n), `${plan} × ${n}`);
      }
    }
  });

  test("conseille le premier forfait payant qui accueille l'équipe, l'Enterprise au-delà", () => {
    assert.equal(placesMaxEnLigne(), PLANS.pro_business.maxSeats);
    assert.equal(forfaitConseille(1), "starter");
    assert.equal(forfaitConseille(PLANS.starter.maxSeats), "starter");
    assert.equal(forfaitConseille(PLANS.starter.maxSeats + 1), "pro_business");
    assert.equal(forfaitConseille(PLANS.pro_business.maxSeats), "pro_business");
    assert.equal(forfaitConseille(PLANS.pro_business.maxSeats + 1), "enterprise");
  });

  test("le bouton du curseur a la même largeur dans le CSS et dans le calcul de position", () => {
    // Sinon le remplissage de la piste se décale du bouton vers les bords.
    const largeur = /const LARGEUR_BOUTON_REM = ([\d.]+);/.exec(lire("src/components/vitrine/tarifs.tsx"))?.[1];
    assert.ok(largeur, "LARGEUR_BOUTON_REM introuvable dans tarifs.tsx");
    const css = lire("src/app/globals.css");
    for (const moteur of ["-webkit-slider-thumb", "-moz-range-thumb"]) {
      const lue = new RegExp(`\\.curseur-equipe::${moteur} \\{[^}]*?\\bwidth: ([\\d.]+)rem;`).exec(css)?.[1];
      assert.equal(lue, largeur, moteur);
    }
  });
});

describe("la caisse compare la grille Stripe à celle du code", () => {
  const conforme = (plan: (typeof PAYANTS)[number], interval: "month" | "year"): PrixStripeLu => ({
    currency: "eur",
    active: true,
    billing_scheme: "tiered",
    tiers_mode: "graduated",
    recurring: { interval },
    // Stripe rend `up_to: null` pour la dernière tranche (créée avec « inf »).
    tiers: (tranchesPourPeriodicite(plan, interval) ?? []).map((t) => ({
      up_to: t.jusqua,
      unit_amount: t.cents,
      flat_amount: null,
    })),
  });

  test("un prix conforme passe, au mois comme à l'année", () => {
    for (const plan of PAYANTS) {
      for (const interval of ["month", "year"] as const) {
        assert.equal(ecartDePrix(conforme(plan, interval), tranchesPourPeriodicite(plan, interval), interval), null);
      }
    }
  });

  test("l'ANCIEN prix unique est refusé — la caisse reste fermée jusqu'à la pose des nouveaux prix", () => {
    const ancien: PrixStripeLu = {
      currency: "eur",
      active: true,
      billing_scheme: "per_unit",
      tiers_mode: null,
      recurring: { interval: "month" },
      tiers: null,
    };
    assert.notEqual(ecartDePrix(ancien, tranchesPourPeriodicite("starter", "month"), "month"), null);
  });

  test("tout écart de grille est refusé", () => {
    const attendu = tranchesPourPeriodicite("starter", "month");
    const variantes: Array<[string, (p: PrixStripeLu) => void]> = [
      ["paliers (volume) au lieu de tranches", (p) => { p.tiers_mode = "volume"; }],
      ["montant d'une tranche", (p) => { p.tiers![1].unit_amount = 3200; }],
      ["borne d'une tranche", (p) => { p.tiers![1].up_to = 5; }],
      ["tranche manquante", (p) => { p.tiers!.pop(); }],
      ["montant forfaitaire ajouté", (p) => { p.tiers![0].flat_amount = 500; }],
      ["prix archivé", (p) => { p.active = false; }],
      ["autre devise", (p) => { p.currency = "usd"; }],
      ["autre périodicité", (p) => { p.recurring = { interval: "year" }; }],
    ];
    for (const [cas, alterer] of variantes) {
      const prix = conforme("starter", "month");
      alterer(prix);
      assert.notEqual(ecartDePrix(prix, attendu, "month"), null, cas);
    }
  });

  test("la grille annuelle d'un prix mensuel est refusée, et inversement", () => {
    const mensuel = conforme("pro_business", "month");
    mensuel.recurring = { interval: "year" };
    assert.notEqual(ecartDePrix(mensuel, tranchesPourPeriodicite("pro_business", "year"), "year"), null);
  });

  test("un forfait sans grille n'ouvre aucun paiement", () => {
    assert.notEqual(ecartDePrix(conforme("starter", "month"), null, "month"), null);
  });
});

describe("le webhook reconnaît les abonnés à l'ancien prix", () => {
  const VARIABLES = [
    "STRIPE_PRICE_STARTER",
    "STRIPE_PRICE_STARTER_ANNUEL",
    "STRIPE_PRICE_PRO_BUSINESS",
    "STRIPE_PRICE_PRO_BUSINESS_ANNUEL",
  ];
  const avant = new Map(VARIABLES.map((v) => [v, process.env[v]]));
  after(() => {
    for (const [v, valeur] of avant) {
      if (valeur === undefined) delete process.env[v];
      else process.env[v] = valeur;
    }
  });
  process.env.STRIPE_PRICE_STARTER = "price_grille_starter";
  process.env.STRIPE_PRICE_STARTER_ANNUEL = "price_grille_starter_an";
  process.env.STRIPE_PRICE_PRO_BUSINESS = "price_grille_pro";
  process.env.STRIPE_PRICE_PRO_BUSINESS_ANNUEL = "price_grille_pro_an";

  test("le catalogue du serveur d'abord", () => {
    assert.equal(planForPrice({ id: "price_grille_pro_an" }), "pro_business");
    assert.equal(intervalForPrice({ id: "price_grille_pro_an" }), "year");
    assert.equal(planForPrice({ id: "price_grille_starter", metadata: {} }), "starter");
  });

  test("puis l'étiquette que notre script pose sur chaque prix", () => {
    const anciens: Array<[string, PlanId, "month" | "year"]> = [
      ["plan_starter", "starter", "month"],
      ["plan_starter_annuel", "starter", "year"],
      ["plan_pro_business", "pro_business", "month"],
      ["plan_pro_business_annuel", "pro_business", "year"],
    ];
    for (const [nodeosId, plan, interval] of anciens) {
      const prix = { id: `price_ancien_${nodeosId}`, metadata: { nodeos_id: nodeosId } };
      assert.equal(planForPrice(prix), plan, nodeosId);
      assert.equal(intervalForPrice(prix), interval, nodeosId);
    }
  });

  test("une étiquette étrangère aux forfaits ne donne aucun forfait", () => {
    for (const nodeosId of ["pack_1k", "plan_enterprise", "plan_freemium", "plan_starter_mensuel", "", "PLAN_STARTER"]) {
      const prix = { id: "price_inconnu", metadata: { nodeos_id: nodeosId } };
      assert.equal(planForPrice(prix), null, nodeosId);
      assert.equal(intervalForPrice(prix), null, nodeosId);
    }
    assert.equal(planForPrice({ id: "price_inconnu" }), null);
    assert.equal(planForPrice({ id: "price_inconnu", metadata: null }), null);
  });
});
