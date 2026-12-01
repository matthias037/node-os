import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  GRILLES,
  PLANS,
  PLANS_PROPOSES,
  PREMIER_MOIS_ESSENTIEL_CENTS,
  REMISE_PREMIER_MOIS,
  economieAnnuelleCents,
  estPayant,
  estPropose,
  forfaitApresAbonnement,
  planAllows,
  planMeets,
  planRank,
  prixMensuelCents,
  prixPourPeriodiciteCents,
  tranchesAffichees,
  tranchesPourPeriodicite,
} from "@/config/plans";
import { OFFRE_ESSENTIEL, forfaitConseille, grilleEnPhrase, prixDEntreprise } from "@/lib/billing/grille";
import { ecartDeRemise, premierMoisOffert, type RemiseStripeLue } from "@/lib/billing/premier-mois";
import { planForPrice, planForPriceId, priceIdForPlan } from "@/lib/billing/stripe";
import { monteeDepuis } from "@/lib/billing/sieges";

/**
 * Le forfait Essentiel et la fin du gratuit (16/10/2026).
 *
 * Décision de Matthias : « le freemium soit 1 mois à un euro et après 10 euros,
 * le starter passe aux alentours de 50 euros et le pro aux alentours de 100 » —
 * pour les NOUVEAUX clients ; « les entreprises déjà là ne changent pas ».
 *
 * Ce que ces tests tiennent :
 *   1. un nouvel inscrit n'a RIEN avant de payer (ni logiciel, ni crédit, ni
 *      rôle) — et un client dont l'abonnement finit retombe là, pas au gratuit ;
 *   2. Essentiel coûte 10 € à l'entreprise, une ou deux personnes, au mois
 *      seulement ; le premier mois 1 €, une seule fois ;
 *   3. la caisse refuse une remise qui ne dit pas « 9 €, une fois ».
 */

const racine = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(racine, relatif), "utf8");
const NBSP = "\u00a0";

describe("l'état « sans forfait »", () => {
  test("n'ouvre rien : aucun logiciel, aucun crédit", () => {
    assert.deepEqual(PLANS.en_attente.features, []);
    assert.equal(PLANS.en_attente.monthlyCredits, 0);
    for (const f of ["crm", "conversation", "erp", "mail"] as const) assert.equal(planAllows("en_attente", f), false, f);
    assert.equal(estPayant("en_attente"), false);
  });

  test("est sous tous les forfaits : aucun rôle du catalogue ne lui revient", () => {
    assert.ok(planRank("en_attente") < planRank("freemium"));
    assert.equal(planMeets("en_attente", "freemium"), false, "pas même le rôle « Commercial » du CRM");
  });

  test("n'est pas une offre : ni lui ni le Freemium ne se choisissent", () => {
    assert.deepEqual([...PLANS_PROPOSES], ["essentiel", "starter", "pro_business", "enterprise"]);
    assert.equal(estPropose("en_attente"), false);
    assert.equal(estPropose("freemium"), false);
    assert.equal(estPropose("essentiel"), true);
    assert.equal(estPropose("n'importe quoi"), false);
  });

  test("est où retombe un client dont l'abonnement finit — sauf ceux d'avant, qui gardent leur gratuit", () => {
    assert.equal(forfaitApresAbonnement(false), "en_attente");
    assert.equal(forfaitApresAbonnement(true), "freemium");
  });

  test("la montée proposée part de lui vers Essentiel, jamais vers le Freemium", () => {
    assert.equal(monteeDepuis("en_attente")?.plan, "essentiel");
    assert.equal(monteeDepuis("freemium")?.plan, "starter");
    assert.equal(monteeDepuis("essentiel")?.plan, "starter");
  });
});

describe("Essentiel", () => {
  test("ouvre ce qu'ouvrait le Freemium, avec 800 crédits CHAQUE mois, pour deux personnes", () => {
    assert.deepEqual(PLANS.essentiel.features, PLANS.freemium.features);
    assert.equal(PLANS.essentiel.monthlyCredits, 800);
    assert.equal(PLANS.essentiel.maxSeats, 2);
    assert.equal(planAllows("essentiel", "erp"), false);
    assert.equal(planRank("essentiel"), planRank("freemium"), "mêmes rôles que le Freemium");
  });

  test("coûte 24,90 € à l'entreprise, qu'elle soit une ou deux personnes", () => {
    assert.deepEqual(GRILLES.essentiel, [
      { jusqua: 1, cents: 2490 },
      { jusqua: null, cents: 0 },
    ]);
    assert.equal(prixMensuelCents("essentiel", 1), 2490);
    assert.equal(prixMensuelCents("essentiel", 2), 2490);
    assert.equal(estPayant("essentiel"), true);
    assert.equal(prixDEntreprise(tranchesAffichees("essentiel")), true);
    assert.equal(prixDEntreprise(tranchesAffichees("starter")), false);
    // Seule la PREMIÈRE place se paie : une grille dont une place plus loin
    // redevient payante n'est pas un prix d'entreprise.
    assert.equal(
      prixDEntreprise([{ de: 1, a: 1, cents: 1000 }, { de: 2, a: 2, cents: 0 }, { de: 3, a: 5, cents: 500 }]),
      false,
    );
  });

  test("se dit comme un prix d'entreprise, jamais « 0 € pour la 2e »", () => {
    assert.equal(
      grilleEnPhrase(tranchesAffichees("essentiel")),
      `24,90${NBSP}€ pour l'entreprise, jusqu'à 2 personnes`,
    );
  });

  test("se paie au mois seulement : aucun prix annuel, aucune « économie »", () => {
    assert.equal(PLANS.essentiel.mensuelSeulement, true);
    assert.equal(tranchesPourPeriodicite("essentiel", "year"), null);
    assert.equal(prixPourPeriodiciteCents("essentiel", 1, "year"), null);
    assert.equal(economieAnnuelleCents("essentiel", 2), 0);
    assert.ok(tranchesPourPeriodicite("essentiel", "month"));
    assert.ok(tranchesPourPeriodicite("starter", "year"), "le Starter garde son annuel");
  });

  test("n'est jamais le forfait conseillé : il n'a ni devis ni factures", () => {
    assert.equal(forfaitConseille(1), "starter");
    assert.equal(forfaitConseille(2), "starter");
  });

  test("l'offre se dit d'après la grille et la remise, jamais écrite à la main", () => {
    assert.equal(OFFRE_ESSENTIEL.premierMois, `1${NBSP}€`);
    assert.equal(OFFRE_ESSENTIEL.parMois, `24,90${NBSP}€`);
    assert.equal(OFFRE_ESSENTIEL.places, 2);
  });
});

describe("le premier mois à 1 €", () => {
  const conforme = (): RemiseStripeLue => ({
    valid: true,
    amount_off: 2390,
    percent_off: null,
    currency: "eur",
    duration: "once",
  });

  test("la remise vaut le prix moins 1 €, une fois", () => {
    assert.equal(PREMIER_MOIS_ESSENTIEL_CENTS, 100);
    assert.equal(REMISE_PREMIER_MOIS.remiseCents, 2390);
    assert.equal(ecartDeRemise(conforme()), null);
  });

  test("toute autre remise ferme la caisse", () => {
    const variantes: Array<[string, (r: RemiseStripeLue) => void]> = [
      ["expirée", (r) => { r.valid = false; }],
      ["autre montant", (r) => { r.amount_off = 900; }],
      ["en pourcentage", (r) => { r.amount_off = null; r.percent_off = 90; }],
      ["un pourcentage EN PLUS du montant", (r) => { r.percent_off = 50; }],
      ["chaque mois", (r) => { r.duration = "forever"; }],
      ["plusieurs mois", (r) => { r.duration = "repeating"; }],
      ["autre devise", (r) => { r.currency = "usd"; }],
    ];
    for (const [cas, alterer] of variantes) {
      const remise = conforme();
      alterer(remise);
      assert.notEqual(ecartDeRemise(remise), null, cas);
    }
  });

  test("une fois par entreprise, et pour Essentiel seulement", () => {
    assert.equal(premierMoisOffert("essentiel", false), true);
    assert.equal(premierMoisOffert("essentiel", true), false, "résilier puis revenir ne redonne pas le mois à 1 €");
    assert.equal(premierMoisOffert("starter", false), false);
    assert.equal(premierMoisOffert("pro_business", false), false);
  });
});

describe("Stripe reconnaît le prix d'Essentiel", () => {
  const avant = process.env.STRIPE_PRICE_ESSENTIEL;
  after(() => {
    if (avant === undefined) delete process.env.STRIPE_PRICE_ESSENTIEL;
    else process.env.STRIPE_PRICE_ESSENTIEL = avant;
  });

  test("par la variable du serveur, et par l'étiquette posée sur le prix", () => {
    process.env.STRIPE_PRICE_ESSENTIEL = "price_essaiEssentiel";
    assert.equal(planForPriceId("price_essaiEssentiel"), "essentiel");
    assert.equal(priceIdForPlan("essentiel", "month"), "price_essaiEssentiel");
    assert.equal(priceIdForPlan("essentiel", "year"), null, "jamais le mensuel en repli");
    assert.equal(planForPrice({ id: "price_ancien", metadata: { nodeos_id: "plan_essentiel" } }), "essentiel");
  });
});

describe("le code tient ce que la décision dit", () => {
  const migration = lire("migrations/083_forfait_essentiel.up.sql");
  const provisioning = lire("src/lib/tenancy/provisioning.ts");
  const webhook = lire("src/app/api/stripe/webhook/route.ts");
  const caisse = lire("src/app/api/stripe/checkout/route.ts");
  const setup = lire("scripts/stripe-setup.mjs");
  const accueil = lire("src/app/(shell)/apps/page.tsx");

  test("⚠️  les entreprises d'avant gardent leur gratuit : posé par le DÉFAUT de la colonne, pas par un UPDATE", () => {
    // Le rôle de migration ne voit aucune ligne (RLS forcée) : un UPDATE
    // n'aurait rien changé, sans erreur.
    assert.match(migration, /ADD COLUMN gratuit_garanti BOOLEAN NOT NULL DEFAULT true;\s+ALTER TABLE tenants ALTER COLUMN gratuit_garanti SET DEFAULT false;/);
    assert.doesNotMatch(migration, /^\s*UPDATE tenants/m);
    assert.match(migration, /ALTER COLUMN plan SET DEFAULT 'en_attente'/);
    assert.match(migration, /CHECK \(plan IN \('en_attente', 'freemium', 'essentiel', 'starter', 'pro_business', 'enterprise'\)\)/);
    assert.match(migration, /CHECK \(requested_plan IN \('freemium', 'essentiel', 'starter', 'pro_business', 'enterprise'\)\)/);
  });

  test("un nouvel espace naît sans forfait, et son choix par défaut est Essentiel", () => {
    assert.match(provisioning, /const plan: PlanId = "en_attente";/);
    assert.match(provisioning, /estPropose\(params\.requestedPlan\) \? params\.requestedPlan : "essentiel"/);
  });

  test("la fin d'un abonnement lit `gratuit_garanti` pour choisir où retomber", () => {
    assert.match(webhook, /cible: forfaitApresAbonnement\(rows\[0\]\?\.gratuit_garanti === true\)/);
    assert.match(webhook, /plan: cible,/);
  });

  test("la caisse ne pose la remise qu'après l'avoir relue, et seulement à la première souscription", () => {
    assert.match(caisse, /plan === "freemium" \|\| plan === "en_attente"/);
    assert.match(caisse, /interval === "year" && planOf\(plan\)\.mensuelSeulement/);
    assert.match(caisse, /subscriptions\.list\(\{ customer: existant\.stripe_customer_id, status: "all", limit: 1 \}\)/);
    assert.match(caisse, /ecartDeRemise\(await stripe\(\)\.coupons\.retrieve\(REMISE_PREMIER_MOIS\.id\)\)/);
    const garde = caisse.indexOf("coupons.retrieve");
    assert.ok(garde > 0 && garde < caisse.indexOf("checkout.sessions.create"), "la remise est relue AVANT d'ouvrir le paiement");
    assert.match(caisse, /\.\.\.\(remise \? \{ discounts: \[remise\] \} : \{\}\)/);
    assert.match(caisse, /if \(premierMoisOffert\(plan, dejaAbonne\)\) \{/);
  });

  test("le script Stripe crée le prix d'Essentiel, mensuel seulement, et la même remise que le code", () => {
    const m = /const GRILLE_ESSENTIEL = (\[[\s\S]*?\]);/.exec(setup);
    assert.ok(m, "GRILLE_ESSENTIEL introuvable dans stripe-setup.mjs");
    assert.deepEqual(new Function(`return ${m![1]};`)(), GRILLES.essentiel.map((t) => ({ ...t })));
    assert.match(setup, /nodeosId: "plan_essentiel",[\s\S]{0,300}?tranches: GRILLE_ESSENTIEL,/);
    assert.doesNotMatch(setup, /plan_essentiel_annuel/);
    assert.match(setup, new RegExp(`id: "${REMISE_PREMIER_MOIS.id}"`));
    assert.match(setup, new RegExp(`const PREMIER_MOIS_CENTS = ${PREMIER_MOIS_ESSENTIEL_CENTS};`));
    assert.match(setup, /duration: "once",/);
  });

  test("la facturation ne propose pas l'annuel à un abonné Essentiel", () => {
    const facturation = lire("src/components/settings/billing-view.tsx");
    assert.match(facturation, /estPayant\(plan\) && !planOf\(plan\)\.mensuelSeulement/);
    assert.match(facturation, /plan === "en_attente" && stripeConfigured \? \(\s*<ChoixDuForfait/);
  });

  test("l'accueil d'un espace sans forfait propose de choisir, au lieu de logiciels fermés", () => {
    assert.match(accueil, /if \(plan === "en_attente"\) \{[\s\S]{0,400}?<ChoixDuForfait/);
    assert.match(accueil, /session\?\.plan \?\? "en_attente"/);
  });
});
