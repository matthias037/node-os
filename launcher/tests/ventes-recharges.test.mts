import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { montantsPayes, nomDePack, type SessionPayee } from "@/lib/billing/ventes-recharges";
import { libelleDePack } from "@/lib/admin/recharges";
import { CREDIT_PACKS } from "@/config/credit-packs";

/**
 * Les recharges de crédits vendues (12/10/2026).
 *
 * Le défaut d'origine : une recharge payée la veille n'apparaissait nulle part
 * dans l'écran d'exploitation, qui ne lisait que les abonnements — et la base
 * ne gardait même pas le montant. Ces essais fixent ce qui le ferme : le
 * montant est LU SUR LE PAIEMENT, écrit une fois, et montré à part du revenu
 * des abonnements. La base elle-même est éprouvée par
 * `ESSAIS=recharges ./ops/essai-connecteurs.sh`.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const session = (s: Partial<SessionPayee>): SessionPayee => ({
  payment_status: "paid",
  amount_total: 1000,
  total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
  currency: "eur",
  ...s,
});

describe("ce qui a été payé", () => {
  test("en franchise de TVA, le hors-taxes est ce qui a été réglé", () => {
    assert.deepEqual(montantsPayes(session({})), { htCents: 1000, ttcCents: 1000, devise: "eur" });
  });

  test("la taxe est déduite du revenu, pas de ce que le client a réglé", () => {
    assert.deepEqual(
      montantsPayes(session({ amount_total: 4200, total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 700 } })),
      { htCents: 3500, ttcCents: 4200, devise: "eur" },
    );
  });

  test("une remise est déjà dans le total : le revenu est ce qui reste", () => {
    // Recharge à 35 €, code de réduction de 5 € : Stripe annonce 30 €.
    assert.deepEqual(
      montantsPayes(session({ amount_total: 3000, total_details: { amount_discount: 500, amount_shipping: 0, amount_tax: 0 } })),
      { htCents: 3000, ttcCents: 3000, devise: "eur" },
    );
  });

  test("⚠️  un paiement qui n'est pas acquis n'est pas une vente", () => {
    assert.equal(montantsPayes(session({ payment_status: "unpaid" })), null);
  });

  test("rien de payé n'est pas une vente : ni « aucun paiement demandé », ni un total nul", () => {
    assert.equal(montantsPayes(session({ payment_status: "no_payment_required", amount_total: 0 })), null);
    assert.equal(montantsPayes(session({ payment_status: "no_payment_required" })), null);
    // ⚠️  La documentation de Stripe ne dit pas quel état porte une commande à
    //     coût zéro : arrivée « paid », elle écrivait une vente à 0 €.
    assert.equal(montantsPayes(session({ amount_total: 0 })), null);
    assert.equal(montantsPayes(session({ amount_total: 0, total_details: null })), null);
    // Un centime payé, lui, est une vente.
    assert.deepEqual(montantsPayes(session({ amount_total: 1 })), { htCents: 1, ttcCents: 1, devise: "eur" });
  });

  test("sans montant lisible, rien n'est inventé", () => {
    assert.equal(montantsPayes(session({ amount_total: null })), null);
    assert.equal(montantsPayes(session({ amount_total: -5 })), null);
    assert.equal(montantsPayes(session({ amount_total: 10.5 })), null);
  });

  test("sans détail de taxe, le total fait foi", () => {
    assert.deepEqual(montantsPayes(session({ total_details: null })), { htCents: 1000, ttcCents: 1000, devise: "eur" });
  });

  test("une taxe plus grande que le total est une donnée fausse : pas de vente à moins de zéro", () => {
    assert.equal(
      montantsPayes(session({ amount_total: 100, total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 500 } })),
      null,
    );
  });

  test("la monnaie est écrite comme la base l'attend, ou la vente n'est pas lue", () => {
    assert.equal(montantsPayes(session({ currency: "EUR" }))?.devise, "eur");
    assert.equal(montantsPayes(session({ currency: "usd" }))?.devise, "usd");
    assert.equal(montantsPayes(session({ currency: null })), null);
    assert.equal(montantsPayes(session({ currency: "euro" })), null);
  });
});

describe("le nom de la recharge", () => {
  test("chaque recharge du catalogue a un nom que la base admet", () => {
    for (const id of Object.keys(CREDIT_PACKS)) assert.equal(nomDePack(id), id);
    // Le repli du webhook quand la métadonnée manque.
    assert.equal(nomDePack("credit_pack"), "credit_pack");
  });

  test("un nom que la base refuserait devient « inconnu » — la vente ne doit pas échouer à s'écrire", () => {
    assert.equal(nomDePack("Pack Bizarre !"), "inconnu");
    assert.equal(nomDePack(""), "inconnu");
    assert.equal(nomDePack(null), "inconnu");
    assert.equal(nomDePack(undefined), "inconnu");
    assert.equal(nomDePack("x"), "inconnu");
    assert.equal(nomDePack("a".repeat(33)), "inconnu");
    assert.equal(nomDePack("pack-1k"), "inconnu");
  });

  test("la règle du code est celle de la base", () => {
    assert.match(lire("src/lib/billing/ventes-recharges.ts"), /const NOM_DE_PACK = \/\^\[a-z\]\[a-z0-9_\]\{1,31\}\$\/;/);
    assert.match(lire("migrations/073_ventes_recharges.up.sql"), /CHECK \(pack ~ '\^\[a-z\]\[a-z0-9_\]\{1,31\}\$'\)/);
    assert.equal(nomDePack("inconnu"), "inconnu", "le repli lui-même doit passer la règle");
  });

  test("l'écran d'exploitation montre le nom que le client a vu", () => {
    assert.equal(libelleDePack("pack_1k"), "Pack Découverte");
    assert.equal(libelleDePack("pack_30k"), "Pack Enterprise");
    assert.equal(libelleDePack("inconnu"), "inconnu");
  });
});

describe("la reprise des achats d'avant", () => {
  const migration = lire("migrations/073_ventes_recharges.up.sql");

  test("les prix repris sont ceux du catalogue, recharge par recharge", () => {
    for (const pack of Object.values(CREDIT_PACKS)) {
      const ligne = new RegExp(`\\('${pack.id}',\\s+${pack.credits},\\s+${pack.priceEur * 100}\\)`);
      assert.match(migration, ligne, `${pack.id} : ${pack.credits} crédits pour ${pack.priceEur} €`);
    }
    assert.equal((migration.match(/\('pack_[a-z0-9]+',/g) ?? []).length, Object.keys(CREDIT_PACKS).length);
  });

  test("le libellé relu est celui que le webhook écrit", () => {
    assert.match(lire("src/app/api/stripe/webhook/route.ts"), /reason: `Achat recharge Stripe \(\$\{packId\}: \+/);
    assert.match(migration, /substring\(c\.reason from '\^Achat recharge Stripe \\\(\(pack_\[a-z0-9\]\+\):'\)/);
  });

  test("⚠️  elle pose l'entreprise courante avant de lire, et repart de la table sans cloisonnement", () => {
    assert.match(migration, /FROM stripe_events\s+WHERE type = 'checkout\.session\.completed'\s+AND status = 'done'\s+AND tenant_id IS NOT NULL/);
    assert.match(migration, /PERFORM set_config\('app\.current_tenant_id', achat\.tenant_id::text, true\);\s+INSERT INTO ventes_recharges/);
    assert.match(migration, /END LOOP;\s+PERFORM set_config\('app\.current_tenant_id', '', true\);/);
  });

  test("un montant repris est marqué comme tel, et un nombre de crédits qui ne colle pas n'est pas repris", () => {
    assert.match(migration, /'eur', 'catalogue', c\.ref, c\.created_at/);
    assert.match(migration, /AND p\.credits = c\.delta/);
    assert.match(migration, /ON CONFLICT \(tenant_id, ref\) DO NOTHING;/);
  });

  test("la reprise reste balisée : l'essai sur une vraie base la relit dans ce fichier", () => {
    assert.match(migration, /-- <reprise>\nDO \$\$[\s\S]+\$\$;\n-- <\/reprise>/);
  });

  test("la table est cloisonnée de force, et l'application n'y retouche rien", () => {
    assert.match(migration, /ALTER TABLE ventes_recharges FORCE ROW LEVEL SECURITY;/);
    assert.match(migration, /^GRANT SELECT, INSERT ON ventes_recharges TO nodeos_app;$/m);
    assert.doesNotMatch(migration, /GRANT[^;]*(UPDATE|DELETE|TRUNCATE)[^;]*ON ventes_recharges/);
  });
});

describe("le paiement Stripe", () => {
  const webhook = lire("src/app/api/stripe/webhook/route.ts");
  // La livraison d'une recharge a sa fonction : deux événements y mènent
  // (cf. `tests/paiements-stripe.test.mts`).
  const debut = webhook.indexOf("async function traiterRecharge(");
  const branche = webhook.slice(debut, webhook.indexOf("export async function POST("));

  test("les crédits d'abord, la vente ensuite, et l'événement n'est clos qu'après les deux", () => {
    assert.ok(debut > 0, "la livraison d'une recharge a disparu du webhook");
    const credits = branche.indexOf("await addCredits({");
    const vente = branche.indexOf("await enregistrerVenteRecharge({");
    const aboutie = branche.lastIndexOf("return true;");
    assert.ok(credits > 0 && vente > credits && aboutie > vente, "le client est servi d'abord ; un échec de la vente laisse l'événement à reprendre");
    // Une fois les crédits livrés, une seule sortie : la dernière ligne. Une
    // sortie anticipée clorait l'événement sans sa vente.
    assert.equal((branche.slice(credits).match(/\breturn\b/g) ?? []).length, 1);
    // L'événement n'est clos que par l'appelant, et seulement si la livraison
    // est allée au bout.
    assert.doesNotMatch(branche, /markDone/);
    assert.match(webhook, /if \(await traiterRecharge\(event, checkout, tenantId\)\) \{\s+await markDone\(tenantId\);\s+\}\s+break;/);
  });

  test("le montant vient du paiement, jamais du catalogue", () => {
    assert.match(branche, /const montants = montantsPayes\(checkout\);/);
    assert.doesNotMatch(branche, /priceEur|CREDIT_PACKS|getCreditPack/);
  });

  test("la vente porte la même référence que les crédits, et la date du paiement", () => {
    // Une référence, calculée une fois, donnée aux deux écritures.
    assert.equal((branche.match(/^ {2}const ref = /gm) ?? []).length, 1);
    assert.match(branche, /await addCredits\(\{[\s\S]+?\n {4}ref,\n {2}\}\);/);
    assert.match(branche, /await enregistrerVenteRecharge\(\{[\s\S]+?\n {6}ref,\n {6}le: new Date\(event\.created \* 1000\),\n {4}\}\);/);
  });

  test("une recharge livrée sans paiement constaté est écrite au journal, pas dans les ventes", () => {
    assert.match(branche, /if \(montants\) \{\s+await enregistrerVenteRecharge\(/);
    assert.match(branche, /\} else \{\s+(?:\/\/[^\n]*\s+)*console\.warn\(/);
  });

  test("l'écriture ne remplace jamais une vente déjà écrite", () => {
    const ecriture = lire("src/lib/billing/ventes-recharges.ts");
    assert.match(ecriture, /ON CONFLICT \(tenant_id, ref\) DO NOTHING/);
    assert.match(ecriture, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, 'stripe', \$7, \$8\)/);
    assert.match(ecriture, /return withTenant\(vente\.tenantId, async \(tx\) => \{/);
  });
});

describe("l'écran d'exploitation", () => {
  const lecture = lire("src/lib/admin/recharges.ts");
  const vue = lire("src/lib/admin/overview.ts");
  const carte = lire("src/components/admin/recharges-vendues.tsx");

  test("les sommes ne mélangent pas les monnaies", () => {
    assert.match(lecture, /coalesce\(sum\(montant_ht_cents\) FILTER \(WHERE devise = 'eur'\), 0\)\s+AS cents,/);
    assert.match(lecture, /count\(\*\) FILTER \(WHERE devise <> 'eur'\)\s+AS hors_euro/);
    assert.match(lecture, /WHERE v\.devise = 'eur'\s+ORDER BY v\.le DESC\s+LIMIT 10/);
  });

  test("le revenu est le hors-taxes, sur trente jours glissants et depuis le début", () => {
    assert.match(lecture, /FILTER \(WHERE devise = 'eur' AND le >= now\(\) - interval '30 days'\), 0\) AS cents_30j/);
    assert.doesNotMatch(lecture, /montant_ttc_cents/);
  });

  test("les recharges ont leur bloc à elles : jamais ajoutées au revenu des abonnements", () => {
    assert.match(vue, /const recharges = await lireRecharges\(tx\);/);
    assert.match(vue, /\n      recharges,\n/);
    assert.doesNotMatch(vue, /mrrCents[^\n]*recharges|recharges[^\n]*mrrCents/);
  });

  test("la carte dit que c'est mesuré, hors taxes, et signale un montant repris du catalogue", () => {
    assert.match(carte, /nature=\{recharges\.nature\}/);
    assert.match(carte, /sur 30 jours, hors taxes/);
    assert.match(carte, /\{v\.reconstitue \? \(/);
    assert.match(carte, /prix du catalogue/);
  });

  test("elle figure sur la page des revenus et sur la vue d'ensemble", () => {
    assert.match(lire("src/components/admin/revenus-panneau.tsx"), /<RechargesVenduesCarte recharges=\{recharges\}/);
    const ensemble = lire("src/components/admin/vue-ensemble.tsx");
    assert.match(ensemble, /<RechargesVenduesCarte\s+recharges=\{recharges\}[\s\S]{0,200}resume\s+\/>/);
    assert.match(ensemble, /action=\{<Lien href="\/admin\/revenus" \/>\}\s+resume/);
  });

  test("sur la vue d'ensemble, seule la dernière vente est rappelée", () => {
    assert.match(carte, /const lignes = resume \? dernieres\.slice\(0, 1\) : dernieres;/);
  });
});
