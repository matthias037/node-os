import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import Stripe from "stripe";

import {
  referenceDEvenement,
  referenceDeSession,
  suiteDeLaRecharge,
  type SuiteDeRecharge,
} from "@/lib/billing/livraison-recharge";
import {
  abonnementInconnuDeStripe,
  lienDeLEcheance,
  referenceDesCredits,
  suiteDeLaCaisse,
  suiteDuWebhook,
} from "@/lib/billing/abonnement";
import {
  clientInconnuDeStripe,
  concerneLAbonnementCourant,
  origineDeLaFacture,
  ouvrirPaiementAvecClient,
  taxOptions,
} from "@/lib/billing/stripe";

/**
 * Le chemin de paiement Stripe — trois défauts fermés le 12/10/2026.
 *
 *   1. Chaque recharge de crédits créait un NOUVEAU client chez Stripe, et
 *      aucune entreprise n'en gardait l'identifiant.
 *   2. Des événements entièrement appliqués restaient « en cours » pour
 *      toujours : renvoyés depuis Stripe, ils étaient retraités — un reçu
 *      repartait, une rétrogradation rejouait.
 *   3. Les crédits d'une recharge étaient livrés avant que l'argent soit
 *      acquis.
 *
 * Ces essais tiennent les règles et épinglent le code. Ce que la vraie route
 * FAIT d'un événement, dans une vraie base, est éprouvé par
 * `ESSAIS=paiements ./ops/essai-connecteurs.sh`.
 *
 * ⚠️  Aucun essai ne parle à Stripe. Les règles viennent de sa documentation,
 *     relue le 12/10/2026 ; ce que Stripe envoie vraiment n'est pas éprouvé.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const webhook = lire("src/app/api/stripe/webhook/route.ts");
const caisseDesRecharges = lire("src/app/api/stripe/credits-checkout/route.ts");
const caisseDesForfaits = lire("src/app/api/stripe/checkout/route.ts");

/** Le corps d'un `case` du webhook, de son étiquette à la suivante. */
function cas(etiquette: string, suivante: string): string {
  const debut = webhook.indexOf(etiquette);
  const fin = webhook.indexOf(suivante, debut + 1);
  assert.ok(debut > 0 && fin > debut, `le cas « ${etiquette} » est introuvable dans le webhook`);
  return webhook.slice(debut, fin);
}

const livraison = webhook.slice(
  webhook.indexOf("async function traiterRecharge("),
  webhook.indexOf("export async function POST("),
);

describe("défaut 3 — des crédits ne sont livrés que payés", () => {
  const session = (payment_status: string) => ({ payment_status }) as Pick<Stripe.Checkout.Session, "payment_status">;

  test("la suite donnée à chaque événement, selon l'état du paiement qu'il porte", () => {
    const table: [string, string, SuiteDeRecharge][] = [
      // La fin du parcours de paiement.
      ["checkout.session.completed", "paid", "livrer"],
      ["checkout.session.completed", "no_payment_required", "livrer"],
      ["checkout.session.completed", "unpaid", "attendre"],
      // L'issue d'un paiement différé.
      ["checkout.session.async_payment_succeeded", "paid", "livrer"],
      ["checkout.session.async_payment_succeeded", "no_payment_required", "livrer"],
      ["checkout.session.async_payment_failed", "unpaid", "abandonner"],
    ];
    for (const [type, etat, attendue] of table) {
      assert.equal(suiteDeLaRecharge(type, session(etat)), attendue, `${type} / ${etat}`);
    }
  });

  test("⚠️  « unpaid » ne livre jamais — c'était le défaut", () => {
    for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed"]) {
      assert.notEqual(suiteDeLaRecharge(type, session("unpaid")), "livrer", type);
    }
  });

  test("un paiement annoncé « abouti » sans paiement acquis est une anomalie, pas une livraison", () => {
    assert.equal(suiteDeLaRecharge("checkout.session.async_payment_succeeded", session("unpaid")), "anomalie");
  });

  test("un paiement échoué ne livre rien, quoi que porte l'événement", () => {
    assert.equal(suiteDeLaRecharge("checkout.session.async_payment_failed", session("paid")), "abandonner");
  });

  test("un état que Stripe ajouterait un jour ne livre pas : la liste est celle de ce qui est sûr", () => {
    assert.equal(suiteDeLaRecharge("checkout.session.completed", session("processing")), "anomalie");
    assert.equal(suiteDeLaRecharge("checkout.session.async_payment_succeeded", session("processing")), "anomalie");
  });

  test("un autre type d'événement ne livre jamais, même payé", () => {
    assert.equal(suiteDeLaRecharge("checkout.session.expired", session("paid")), "anomalie");
    assert.equal(suiteDeLaRecharge("invoice.paid", session("paid")), "anomalie");
  });

  test("une recharge ne se règle que par carte : aucun moyen de paiement différé n'y est proposé", () => {
    // Sans cette liste, Stripe propose ce qui est activé dans son tableau de
    // bord — un réglage que le code ne voit pas.
    const communs = caisseDesRecharges.slice(
      caisseDesRecharges.indexOf("const checkoutOptions: Stripe.Checkout.SessionCreateParams = {"),
      caisseDesRecharges.indexOf("if (stripePriceId) {"),
    );
    assert.match(communs, /^ {6}payment_method_types: \["card"\],$/m);
    assert.equal((caisseDesRecharges.match(/payment_method_types/g) ?? []).length, 1);
  });

  test("la caisse n'ouvre ni remise ni code de réduction : un total nul n'y est pas possible", () => {
    // La notice s'appuie dessus — et le jour où ce sera ouvert, relire ce que
    // Stripe annonce d'une commande à coût zéro avant de s'y fier.
    assert.doesNotMatch(caisseDesRecharges, /allow_promotion_codes|\bdiscounts\b/);
  });

  test("⚠️  la règle ne prête pas à Stripe ce que sa documentation ne dit pas", () => {
    const regle = lire("src/lib/billing/livraison-recharge.ts");
    // Lu le 12/10/2026 : `no_payment_required` y est décrit pour une session
    // sans paiement à cet instant, pas pour une remise de 100 %.
    assert.match(regle, /Ce code ne suppose PAS que `no_payment_required` veut dire « remise de\s+\*\s+100 % »/);
    assert.doesNotMatch(regle, /une remise de 100 %, où rien n'est dû/);
    assert.match(lire("src/lib/billing/ventes-recharges.ts"), /if \(ttc === 0\) return null;/);
  });

  test("le webhook écoute les deux issues d'un paiement différé", () => {
    const geres = /const HANDLED = new Set\(\[([\s\S]+?)\]\);/.exec(webhook)?.[1] ?? "";
    for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed"]) {
      assert.match(geres, new RegExp(`^  "${type.replaceAll(".", "\\.")}",$`, "m"), type);
    }
    assert.match(webhook, /case "checkout\.session\.completed":\s+case "checkout\.session\.async_payment_succeeded":\s+case "checkout\.session\.async_payment_failed": \{/);
  });

  test("la décision est prise AVANT toute écriture, et seule « livrer » va jusqu'aux crédits", () => {
    const decision = livraison.indexOf("const suite = suiteDeLaRecharge(event.type, checkout);");
    const credits = livraison.indexOf("await addCredits({");
    assert.ok(decision > 0 && credits > decision);
    const avantLesCredits = livraison.slice(decision, credits);
    for (const [suite, rendu] of [["attendre", "true"], ["abandonner", "true"], ["anomalie", "false"]]) {
      // ⚠️  Le bloc ne doit pas déborder sur le suivant : sans la borne
      //     `(?!\n  \})`, un `return` faux trouvait son pendant plus bas.
      const bloc = new RegExp(`if \\(suite === "${suite}"\\) \\{(?:(?!\\n  \\})[\\s\\S])*?\\n    return ${rendu};\\n  \\}`);
      assert.match(avantLesCredits, bloc, suite);
    }
    // Aucune écriture avant la décision ni entre elle et les crédits, hormis
    // la lecture qui choisit la référence.
    assert.doesNotMatch(avantLesCredits, /INSERT|UPDATE|enregistrerVenteRecharge/);
  });

  test("un paiement en attente et un paiement échoué closent l'événement ; une anomalie le laisse à regarder", () => {
    // `true` → `markDone`, `false` → la ligne reste `processing`.
    assert.match(webhook, /if \(await traiterRecharge\(event, checkout, tenantId\)\) \{\s+await markDone\(tenantId\);\s+\}\s+break;/);
  });

  test("une recharge ne retombe plus sur le cas des abonnements", () => {
    // Elle y retombait quand son nombre de crédits était illisible.
    const entree = cas('case "checkout.session.completed":', "// Cas 2 : Modification d'abonnement");
    assert.match(entree, /if \(checkout\.metadata\?\.type === "credit_pack"\) \{\s+if \(await traiterRecharge\(/);
    assert.match(livraison, /if \(isNaN\(creditsToAdd\) \|\| creditsToAdd <= 0\) \{(?:(?!\n {2}\})[\s\S])*?\n {4}return false;\n {2}\}/);
  });

  test("les deux issues d'un paiement différé ne mènent jamais au cas des abonnements", () => {
    const entree = cas('case "checkout.session.completed":', "// Cas 2 : Modification d'abonnement");
    const recharge = entree.indexOf('if (checkout.metadata?.type === "credit_pack")');
    const garde = entree.indexOf('if (event.type !== "checkout.session.completed") {');
    assert.ok(recharge > 0 && garde > recharge, "la garde doit suivre le cas des recharges et précéder celui des abonnements");
    assert.match(entree.slice(garde), /^if \(event\.type !== "checkout\.session\.completed"\) \{\s+await markDone\(tenantId\);\s+break;\s+\}/);
  });
});

describe("ce que le point de terminaison doit écouter, chez Stripe", () => {
  // Stripe n'envoie que les types cochés sur le point de terminaison : la
  // notice d'exploitation est ce qu'on recopie chez lui.
  const notice = lire("../ops/PAIEMENTS-STRIPE.md");

  test("la notice liste exactement les événements que le webhook traite", () => {
    const tableau = /<!-- evenements -->([\s\S]+?)<!-- \/evenements -->/.exec(notice)?.[1] ?? "";
    const dansLaNotice = [...tableau.matchAll(/^\| `([a-z_.]+)` \|/gm)].map((m) => m[1]).sort();
    const geres = [...(/const HANDLED = new Set\(\[([\s\S]+?)\]\);/.exec(webhook)?.[1] ?? "").matchAll(/^ {2}"([a-z_.]+)",$/gm)]
      .map((m) => m[1])
      .sort();
    assert.equal(geres.length, 7);
    assert.deepEqual(dansLaNotice, geres);
  });

  test("⚠️  elle dit que les deux issues d'un paiement différé se cochent AVANT de livrer — pas « un jour »", () => {
    // Une session ouverte par l'ancien code peut encore se finir en
    // prélèvement après la livraison : sans ces deux événements, la recharge
    // payée ne serait jamais livrée.
    assert.match(notice, /doivent être cochés chez Stripe AVANT de livrer ce correctif/);
    assert.match(notice, /Une\s+session de paiement vit 24 heures par défaut/);
    assert.doesNotMatch(notice, /AVANT d'ouvrir ce moyen de paiement/);
  });

  test("elle dit ce qui se contrôle chez Stripe avant de livrer, dans l'ordre", () => {
    const avant = notice.slice(notice.indexOf("## Avant de livrer ce correctif"), notice.indexOf("## Une recharge de crédits"));
    const un = avant.indexOf("1. **Aucune recharge en cours de paiement différé.**");
    const deux = avant.indexOf("2. **Cocher les deux `async_payment_*`**");
    const trois = avant.indexOf("3. **Relever la version d'API du point de terminaison**");
    assert.ok(un > 0 && deux > un && trois > deux);
    assert.match(avant, /livrerait \*\*une seconde fois\*\*/);
  });

  test("⚠️  elle ne promet pas qu'un renvoi est sans effet : il réapplique le forfait d'aujourd'hui", () => {
    assert.match(notice, /« Pas mené au bout » ne veut pas dire « rien de fait »/);
    assert.match(notice, /\*\*réapplique le forfait\*\*, d'après\s+l'abonnement tel qu'il est chez Stripe au moment du renvoi/);
    // … mais elle ne dit plus qu'il remet les crédits à plein : ce n'est plus vrai.
    assert.match(notice, /ne sont remis à plein\s+que si la période en cours n'a \*\*pas encore été servie\*\*/);
    assert.doesNotMatch(notice, /remet les\s+crédits compris à plein/);
    assert.doesNotMatch(notice, /rien n'a abouti/);
    // Les deux lignes bénignes d'une première souscription ne se renvoient pas.
    assert.match(notice, /Regarder l'entreprise avant de s'inquiéter —\s+et ne pas les renvoyer\./);
  });

  test("elle dit ce que la garde de l'ancienne référence ne reconnaît pas", () => {
    assert.match(notice, /Un \*\*autre\*\* événement pour le même achat d'avant ne serait pas\s+reconnu/);
  });

  test("chaque sortie « à reprendre » du webhook a sa ligne dans la notice", () => {
    for (const libelle of [
      "sans tenant connu",
      "prix non reconnu",
      "forfait indéterminable",
      "facture dont l'origine ne se lit pas",
      "sans client_reference_id",
      "recharge réglée sans nombre de crédits lisible",
      "recharge au paiement non acquis",
    ]) {
      assert.ok(webhook.includes(libelle), `le webhook n'écrit plus « ${libelle} »`);
      assert.ok(notice.includes(libelle), `la notice ne dit rien de « ${libelle} »`);
    }
  });
});

describe("une livraison par session de paiement, pas par événement", () => {
  test("la référence est celle de la session", () => {
    assert.equal(referenceDeSession("cs_live_a1B2"), "stripe_session:cs_live_a1B2");
    assert.equal(referenceDEvenement("evt_1Q"), "stripe_event:evt_1Q");
  });

  test("les deux références ne peuvent pas se confondre", () => {
    assert.notEqual(referenceDeSession("x"), referenceDEvenement("x"));
  });

  test("les crédits et la vente d'une recharge portent la référence de la session", () => {
    assert.match(livraison, /const ref = dejaLivre \? ancienne : referenceDeSession\(checkout\.id\);/);
    assert.doesNotMatch(livraison, /ref: `stripe_event:/);
  });

  test("⚠️  un achat déjà livré sous l'ancienne référence la garde, pour ne pas être livré deux fois", () => {
    assert.match(livraison, /const ancienne = referenceDEvenement\(event\.id\);/);
    // La lecture ENTIÈRE : dans l'entreprise (la RLS forcée ne montre rien
    // hors d'elle), sur cette référence, et « trouvée » veut dire « déjà livré ».
    assert.match(
      livraison,
      /const dejaLivre = await withTenant\(tenantId, async \(tx\) => \{\s+const \{ rowCount \} = await tx\.query\(\s+"SELECT 1 FROM credit_transactions WHERE tenant_id = \$1 AND ref = \$2",\s+\[tenantId, ancienne\],\s+\);\s+return rowCount > 0;\s+\}\);/,
    );
    assert.match(livraison, /const ref = dejaLivre \? ancienne : referenceDeSession\(checkout\.id\);/);
    const lecture = livraison.indexOf("const ancienne = referenceDEvenement(event.id);");
    const credits = livraison.indexOf("await addCredits({");
    assert.ok(lecture > 0 && credits > lecture, "l'ancienne référence se cherche avant de livrer");
    // Et c'est CETTE référence qui sert aux deux écritures.
    assert.match(livraison, /reason: `Achat recharge Stripe[^`]+`,\s+ref,\s+\}\);/);
    assert.match(livraison, /montants,\s+ref,\s+le: new Date\(event\.created \* 1000\),/);
  });

  test("ce que cette garde reconnaît, et ce qu'elle ne reconnaît pas", () => {
    // Le REJEU du même événement, pas un second événement pour un achat
    // d'avant : c'est écrit là où elle est, pour qu'on ne lui prête pas plus.
    assert.match(livraison, /S'il est rejoué — resté `processing` sur une écriture\s+\/\/\s+manquée —, il la garde/);
    assert.match(livraison, /Un AUTRE événement pour ce même achat d'avant ne serait pas reconnu/);
  });

  test("l'ancienne référence est bien celle que la reprise de la migration 073 relit", () => {
    assert.match(lire("migrations/073_ventes_recharges.up.sql"), /AND c\.ref = 'stripe_event:' \|\| achat\.event_id/);
    assert.equal(referenceDEvenement("evt_x"), "stripe_event:" + "evt_x");
  });
});

describe("défaut 1 — une recharge réutilise le client Stripe de l'entreprise", () => {
  test("la caisse lit le client connu de l'entreprise", () => {
    assert.match(caisseDesRecharges, /"SELECT frappe_site, stripe_customer_id FROM tenants WHERE id = \$1"/);
    // ⚠️  `||`, pas `??` : une chaîne vide en base n'est pas un client.
    assert.match(caisseDesRecharges, /await ouvrirPaiementAvecClient\(\s+entreprise\?\.stripe_customer_id \|\| null,/);
    assert.doesNotMatch(caisseDesRecharges, /stripe_customer_id \?\? null/);
  });

  test("⚠️  le client connu, ou à défaut l'adresse — jamais les deux, jamais l'adresse seule d'office", () => {
    assert.match(caisseDesRecharges, /\.\.\.\(client !== null \? \{ customer: client \} : \{ customer_email: session\.email \}\),/);
    // Les réglages communs de la session ne nomment ni l'un ni l'autre :
    // Stripe refuse une session qui porte les deux.
    const communs = caisseDesRecharges.slice(
      caisseDesRecharges.indexOf("const checkoutOptions: Stripe.Checkout.SessionCreateParams = {"),
      caisseDesRecharges.indexOf("if (stripePriceId) {"),
    );
    assert.ok(communs.length > 0);
    assert.doesNotMatch(communs, /\bcustomer(_email)?:/);
    assert.equal((caisseDesRecharges.match(/customer_email: session\.email/g) ?? []).length, 1);
  });

  test("le webhook garde le client sur l'entreprise, après l'avoir servie", () => {
    const credits = livraison.indexOf("await addCredits({");
    const vente = livraison.indexOf("await enregistrerVenteRecharge({");
    const client = livraison.indexOf("UPDATE tenants SET stripe_customer_id = $2");
    assert.ok(credits > 0 && vente > credits && client > vente);
    assert.match(livraison, /if \(typeof checkout\.customer === "string"\) \{\s+await withTenant\(tenantId, \(tx\) =>/);
    assert.match(livraison, /\[tenantId, checkout\.customer\],/);
  });

  test("⚠️  il ne l'écrit que si l'entreprise n'en a pas : celui d'un abonnement n'est jamais remplacé", () => {
    assert.match(
      livraison,
      /"UPDATE tenants SET stripe_customer_id = \$2, updated_at = now\(\) WHERE id = \$1 AND stripe_customer_id IS NULL",/,
    );
  });

  test("⚠️  une souscription, elle, REMPLACE le client d'une recharge : c'est par lui que viendront ses échéances", () => {
    const souscription = webhook.slice(webhook.indexOf("// Cas 2 : Modification d'abonnement"), webhook.indexOf('case "invoice.paid":'));
    assert.match(
      souscription,
      /if \(typeof checkout\.customer === "string"\) \{\s+await withTenant\(tenantId, \(tx\) =>\s+tx\.query\(\s+"UPDATE tenants SET stripe_customer_id = \$2, updated_at = now\(\) WHERE id = \$1",\s+\[tenantId, checkout\.customer\],/,
    );
    assert.doesNotMatch(souscription, /stripe_customer_id IS NULL/);
    // Deux écritures du client dans tout le webhook : celle-ci, et celle de la recharge.
    assert.equal((webhook.match(/UPDATE tenants SET stripe_customer_id = \$2/g) ?? []).length, 2);
  });

  describe("un identifiant de client que Stripe ne connaît plus", () => {
    // L'erreur telle que le SDK la fabrique à partir de la réponse de Stripe.
    const refus = (brut: Record<string, unknown>) =>
      Stripe.errors.StripeError.generate({ statusCode: 400, type: "invalid_request_error", ...brut } as never);

    test("est reconnu à son code ET à son paramètre", () => {
      const inconnu = refus({ code: "resource_missing", param: "customer", message: "No such customer: 'cus_x'" });
      assert.ok(inconnu instanceof Stripe.errors.StripeInvalidRequestError);
      assert.equal(clientInconnuDeStripe(inconnu), true);
    });

    test("⚠️  un PRIX inconnu rend le même code, et doit rester une erreur", () => {
      assert.equal(clientInconnuDeStripe(refus({ code: "resource_missing", param: "line_items[0][price]" })), false);
      assert.equal(clientInconnuDeStripe(refus({ code: "resource_missing" })), false);
    });

    test("aucune autre erreur n'y ressemble", () => {
      assert.equal(clientInconnuDeStripe(refus({ code: "parameter_invalid_empty", param: "customer" })), false);
      assert.equal(clientInconnuDeStripe(new Error("réseau coupé")), false);
      for (const autre of [null, undefined, "resource_missing", 404]) assert.equal(clientInconnuDeStripe(autre), false);
    });

    const inconnu = () => refus({ code: "resource_missing", param: "customer" });

    test("le paiement s'ouvre d'abord avec le client connu", async () => {
      const appels: (string | null)[] = [];
      const rendu = await ouvrirPaiementAvecClient(
        "cus_connu",
        async (client) => {
          appels.push(client);
          return "session";
        },
        () => assert.fail("rien à signaler"),
      );
      assert.equal(rendu, "session");
      assert.deepEqual(appels, ["cus_connu"]);
    });

    test("périmé, il n'empêche pas la vente : le paiement se rouvre sans lui, une fois, et c'est signalé", async () => {
      const appels: (string | null)[] = [];
      let signale = 0;
      const rendu = await ouvrirPaiementAvecClient(
        "cus_supprime",
        async (client) => {
          appels.push(client);
          if (client) throw inconnu();
          return "session";
        },
        () => (signale += 1),
      );
      assert.equal(rendu, "session");
      assert.deepEqual(appels, ["cus_supprime", null]);
      assert.equal(signale, 1);
    });

    test("⚠️  toute autre erreur remonte, sans second essai — sinon chaque incident créerait un client", async () => {
      const appels: (string | null)[] = [];
      const panne = new Error("Stripe ne répond pas");
      await assert.rejects(
        ouvrirPaiementAvecClient(
          "cus_connu",
          async (client) => {
            appels.push(client);
            throw panne;
          },
          () => assert.fail("rien à signaler"),
        ),
        (err) => err === panne,
      );
      assert.deepEqual(appels, ["cus_connu"]);
    });

    test("sans client connu, il n'y a rien à retenter", async () => {
      const appels: (string | null)[] = [];
      const refuse = inconnu();
      await assert.rejects(
        ouvrirPaiementAvecClient(
          null,
          async (client) => {
            appels.push(client);
            throw refuse;
          },
          () => assert.fail("rien à signaler"),
        ),
        (err) => err === refuse,
      );
      assert.deepEqual(appels, [null]);
    });

    test("si le second essai échoue aussi, c'est son erreur qui remonte", async () => {
      const seconde = new Error("prix inconnu");
      await assert.rejects(
        ouvrirPaiementAvecClient(
          "cus_supprime",
          async (client) => {
            throw client ? inconnu() : seconde;
          },
          () => {},
        ),
        (err) => err === seconde,
      );
    });

    test("la caisse passe par ce repli, et ne touche pas à l'identifiant en base", () => {
      assert.match(caisseDesRecharges, /import \{[^}]*\bouvrirPaiementAvecClient\b[^}]*\} from "@\/lib\/billing\/stripe";/);
      assert.doesNotMatch(caisseDesRecharges, /UPDATE tenants/);
    });
  });
});

describe("les taxes : la mise à jour du client ne part qu'avec un client", () => {
  const avant = process.env.STRIPE_AUTOMATIC_TAX;
  afterEach(() => {
    if (avant === undefined) delete process.env.STRIPE_AUTOMATIC_TAX;
    else process.env.STRIPE_AUTOMATIC_TAX = avant;
  });

  test("en franchise de TVA, rien n'est ajouté à la session — avec ou sans client", () => {
    delete process.env.STRIPE_AUTOMATIC_TAX;
    assert.deepEqual(taxOptions({ clientExistant: true }), {});
    assert.deepEqual(taxOptions({ clientExistant: false }), {});
    process.env.STRIPE_AUTOMATIC_TAX = "0";
    assert.deepEqual(taxOptions({ clientExistant: true }), {});
  });

  test("taxe active et client existant : son adresse et son nom suivent ce qui est saisi au paiement", () => {
    process.env.STRIPE_AUTOMATIC_TAX = "1";
    assert.deepEqual(taxOptions({ clientExistant: true }), {
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      customer_update: { address: "auto", name: "auto" },
    });
  });

  test("⚠️  taxe active et PREMIER paiement : pas de `customer_update`, que Stripe n'admet qu'avec `customer`", () => {
    process.env.STRIPE_AUTOMATIC_TAX = "1";
    const options = taxOptions({ clientExistant: false });
    assert.deepEqual(options, { automatic_tax: { enabled: true }, tax_id_collection: { enabled: true } });
    assert.equal("customer_update" in options, false);
  });

  test("chaque caisse dit aux taxes ce qu'elle envoie vraiment à Stripe", () => {
    // Recharges : le MÊME test décide de `customer` et de ce que les taxes
    // envoient. Deux tests différents (`client ?` et `client !== null`)
    // laissaient partir `customer_update` sans `customer` pour une chaîne vide.
    assert.match(
      caisseDesRecharges,
      /\.\.\.\(client !== null \? \{ customer: client \} : \{ customer_email: session\.email \}\),\s+\.\.\.taxOptions\(\{ clientExistant: client !== null \}\),/,
    );
    assert.equal((caisseDesRecharges.match(/client !== null/g) ?? []).length, 2);
    assert.doesNotMatch(caisseDesRecharges, /\(client \?/);
    // Forfaits : la même condition que celle qui choisit `customer`.
    assert.match(caisseDesForfaits, /\.\.\.\(existant\?\.stripe_customer_id\s+\? \{ customer: existant\.stripe_customer_id \}\s+: \{ customer_email: session\.email \}\),/);
    assert.match(caisseDesForfaits, /\.\.\.taxOptions\(\{ clientExistant: Boolean\(existant\?\.stripe_customer_id\) \}\),/);
    for (const caisse of [caisseDesRecharges, caisseDesForfaits]) {
      assert.doesNotMatch(caisse, /taxOptions\(\)/, "sans argument, la fonction ne saurait pas s'il y a un client");
    }
  });
});

describe("défaut 2 — un événement appliqué est marqué traité", () => {
  const factures = cas('case "invoice.paid":', 'case "invoice.payment_failed": {');
  const echec = cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {');
  const resiliation = cas('case "customer.subscription.deleted": {', "// ── Ce qui sort d'ici sans `markDone`");

  test("un renouvellement ou un changement d'abonnement appliqué est clos", () => {
    assert.match(factures, /await prevenir\(tenantId, \(d\) =>\s+envoyerPaiementRecu\([\s\S]+?\);\s+\}\s+await markDone\(tenantId\);\s+break;\s+\}\s*$/);
  });

  test("une rétrogradation appliquée est close — renvoyée, elle ne rejoue pas", () => {
    assert.match(factures, /await downgradeToFreemium\(tenantId, event\.id\);\s+await markDone\(tenantId\);\s+break;/);
    assert.match(resiliation, /await downgradeToFreemium\(tenantId, event\.id\);\s+await markDone\(tenantId\);\s+break;/);
  });

  test("un échec de paiement constaté est clos — renvoyé, l'avis ne repart pas", () => {
    assert.match(echec, /await prevenir\(tenantId, \(d\) => envoyerPaiementEchoue\(d, limite\)\);\s+\}\s+await markDone\(tenantId\);\s+break;\s+\}\s*$/);
  });

  test("⚠️  ce qui n'a rien appliqué reste à reprendre : entreprise inconnue, prix non reconnu, forfait indéterminable", () => {
    // Chacune de ces sorties va droit au `break`, sans `markDone`.
    for (const bloc of [factures, echec, resiliation]) {
      assert.match(bloc, /if \(!tenantId\) \{\s+console\.error\(`\[stripe webhook\] client \$\{customerId\} sans tenant connu\.`\);\s+break;\s+\}/);
      assert.match(bloc, /if \(!customerId\) break;/);
    }
    assert.match(factures, /prix non reconnu, aucun changement appliqué\.`,\s+\);\s+break;/);
    assert.match(webhook, /forfait indéterminable, aucun changement appliqué\.`,\s+\);\s+break;/);
    assert.match(webhook, /sans client_reference_id\.`\);\s+break;/);
    // Une facture dont l'origine ne se lit pas : rien n'est appliqué, rien n'est clos.
    assert.match(factures, /facture dont l'origine ne se lit pas, aucun changement appliqué\.`,\s+\);\s+break;/);
    assert.match(echec, /facture en échec dont l'origine ne se lit pas, aucun délai ouvert\.`,\s+\);\s+break;/);
  });

  test("la règle est écrite là où elle s'applique", () => {
    const regle = webhook.slice(webhook.indexOf("// ── Ce qui sort d'ici sans `markDone`"));
    assert.match(regle, /`done` : tout ce que l'événement demandait est appliqué/);
    assert.match(regle, /`processing` : l'événement n'a pas été mené au bout, pour une cause qui\s+\/\/ se corrige de NOTRE côté/);
    // ⚠️  « Pas mené au bout » n'est pas « rien de fait », et un renvoi rejoue tout.
    assert.match(regle, /« Pas mené au bout » ne veut pas dire « rien de fait »/);
    assert.match(regle, /un renvoi REJOUE le traitement\s+\/\/\s+entier : il réapplique le forfait d'après l'abonnement tel qu'il est\s+\/\/\s+chez Stripe au moment du renvoi/);
    // Les crédits, eux, ne reviennent plus à chaque renvoi (13/10/2026).
    assert.match(regle, /Les crédits compris, eux, ne sont remis à plein que si\s+\/\/\s+la période en cours n'a pas encore été servie/);
    assert.doesNotMatch(regle, /remet les crédits du mois à\s+\/\/\s+plein/);
    assert.doesNotMatch(regle, /rien n'a abouti/);
    // L'ancien commentaire affirmait que ces sorties « n'appliquent rien ».
    assert.doesNotMatch(webhook, /sortent volontairement\s+\/\/ sans rien appliquer/);
  });
});

describe("d'où vient une facture : d'un abonnement, d'autre chose, ou on ne sait pas", () => {
  const parentAbonnement = (abonnement: unknown) => ({ type: "subscription_details", quote_details: null, subscription_details: { subscription: abonnement, metadata: {} } });

  test("la forme actuelle : le parent nomme l'abonnement, seul ou développé", () => {
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement("sub_1Q"), billing_reason: "subscription_cycle" }), { nature: "abonnement", abonnement: "sub_1Q" });
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement({ id: "sub_1Q", object: "subscription" }) }), { nature: "abonnement", abonnement: "sub_1Q" });
  });

  test("⚠️  la forme d'avant le 31/03/2025 : `subscription` à la racine — une échéance ne passe pas pour une recharge", () => {
    // Le défaut relevé à la relecture : seule la forme actuelle était lue. Si
    // le point de terminaison rend ses événements dans l'ancienne, TOUTE
    // échéance d'abonnement aurait été close sans renouvellement.
    assert.deepEqual(origineDeLaFacture({ subscription: "sub_1Q", billing_reason: "subscription_cycle" }), { nature: "abonnement", abonnement: "sub_1Q" });
    assert.deepEqual(origineDeLaFacture({ subscription: { id: "sub_1Q" } }), { nature: "abonnement", abonnement: "sub_1Q" });
  });

  test("« autre » ne se dit que sur preuve : Stripe écrit qu'il n'y a pas de parent", () => {
    // La facture d'une recharge, dans chacune des deux formes.
    assert.deepEqual(origineDeLaFacture({ parent: null, billing_reason: "manual" }), { nature: "autre" });
    assert.deepEqual(origineDeLaFacture({ subscription: null, billing_reason: "manual" }), { nature: "autre" });
    assert.deepEqual(origineDeLaFacture({ parent: null }), { nature: "autre" });
  });

  test("⚠️  ce qui ne se lit pas est « illisible » — jamais « autre »", () => {
    // Ni parent, ni abonnement : une forme que ce code ne connaît pas.
    assert.deepEqual(origineDeLaFacture({ billing_reason: "subscription_cycle" }), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({}), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({ parent: undefined }), { nature: "illisible" });
    // Un parent qui n'est pas un abonnement lisible : un devis, un abonnement sans identifiant.
    assert.deepEqual(origineDeLaFacture({ parent: { type: "quote_details", quote_details: { quote: "qt_1" }, subscription_details: null } }), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement(null) }), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement("") }), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement({ object: "subscription" }) }), { nature: "illisible" });
    // Une facture qui dit « pas de parent » ET « née d'un abonnement » se contredit.
    assert.deepEqual(origineDeLaFacture({ parent: null, billing_reason: "subscription_cycle" }), { nature: "illisible" });
    assert.deepEqual(origineDeLaFacture({ subscription: null, billing_reason: "subscription_create" }), { nature: "illisible" });
    // Ce qui n'est pas une facture.
    for (const rien of [null, undefined, "in_1", 42]) assert.deepEqual(origineDeLaFacture(rien), { nature: "illisible" });
  });

  test("les deux formes ensemble : l'abonnement l'emporte toujours sur « pas de parent »", () => {
    assert.deepEqual(origineDeLaFacture({ parent: null, subscription: "sub_1Q" }), { nature: "abonnement", abonnement: "sub_1Q" });
    assert.deepEqual(origineDeLaFacture({ parent: parentAbonnement("sub_neuf"), subscription: "sub_ancien" }), { nature: "abonnement", abonnement: "sub_neuf" });
  });

  test("⚠️  la facture d'une recharge sort AVANT de solder l'impayé — sinon 10 € arrêtent le compte à rebours", () => {
    const factures = cas('case "invoice.paid":', 'case "invoice.payment_failed": {');
    const sortie = factures.indexOf('if (origine.nature === "autre") {');
    const effacement = factures.indexOf("await solderLImpaye(tenantId);");
    assert.ok(sortie > 0 && effacement > sortie);
    assert.match(factures.slice(sortie), /^if \(origine\.nature === "autre"\) \{\s+await markDone\(tenantId \?\? undefined\);\s+break;\s+\}/);
    assert.match(factures, /const origine = origineDeLaFacture\(object\);/);
    // Et c'est l'abonnement LU sur la facture qui est relu chez Stripe.
    assert.match(factures, /\}\s+subscriptionId = origine\.abonnement;\s+\}/);
    assert.match(factures, /const subscription = await stripe\(\)\.subscriptions\.retrieve\(subscriptionId\);/);
  });

  test("⚠️  une facture illisible n'est ni close ni appliquée : elle sort avant toute écriture, sans `markDone`", () => {
    for (const [bloc, premiereEcriture] of [
      [cas('case "invoice.paid":', 'case "invoice.payment_failed": {'), "await solderLImpaye(tenantId);"],
      [cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {'), "await ouvrirLeDelai(tenantId);"],
    ] as const) {
      const sortie = bloc.indexOf('if (origine.nature === "illisible") {');
      assert.ok(sortie > 0 && bloc.indexOf(premiereEcriture) > sortie);
      assert.match(bloc.slice(sortie), /^if \(origine\.nature === "illisible"\) \{\s+console\.error\(\s+`[^`]+`,\s+\);\s+break;\s+\}/);
    }
  });

  test("⚠️  une facture hors abonnement en échec sort AVANT d'ouvrir le délai", () => {
    const echec = cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {');
    const sortie = echec.indexOf('if (origine.nature === "autre") {');
    const ouverture = echec.indexOf("await ouvrirLeDelai(tenantId);");
    assert.ok(sortie > 0 && ouverture > sortie);
    assert.match(echec.slice(sortie), /^if \(origine\.nature === "autre"\) \{\s+await markDone\(tenantId \?\? undefined\);\s+break;\s+\}/);
    assert.match(echec, /const origine = origineDeLaFacture\(facture\);/);
  });

  test("ces factures sont closes même quand l'entreprise n'est pas encore connue", () => {
    // Au premier achat, Stripe peut remettre la facture avant que le client
    // soit gardé : la sortie précède donc le contrôle de l'entreprise.
    for (const bloc of [
      cas('case "invoice.paid":', 'case "invoice.payment_failed": {'),
      cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {'),
    ]) {
      const i = bloc.indexOf('if (origine.nature === "autre") {');
      const j = bloc.indexOf("if (!tenantId) {");
      assert.ok(i > 0 && j > i);
    }
  });

  test("la notice dit de relever la version d'API du point de terminaison", () => {
    const notice = lire("../ops/PAIEMENTS-STRIPE.md");
    assert.match(notice, /version d'API du point de terminaison/);
    assert.match(notice, /2025-03-31\.basil/);
  });
});

describe("seul l'abonnement de l'entreprise peut lui retirer quelque chose", () => {
  const factures = cas('case "invoice.paid":', 'case "invoice.payment_failed": {');
  const echec = cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {');
  const resiliation = cas('case "customer.subscription.deleted": {', "// ── Ce qui sort d'ici sans `markDone`");

  test("la règle : le même abonnement que celui de l'entreprise, et elle en a un", () => {
    assert.equal(concerneLAbonnementCourant("sub_A", "sub_A"), true);
    assert.equal(concerneLAbonnementCourant("sub_A", "sub_B"), false);
    // ⚠️  Sans abonnement chez nous — Freemium, forfait accordé par
    //     l'exploitant — AUCUN événement ne retire rien.
    assert.equal(concerneLAbonnementCourant(null, "sub_B"), false);
    assert.equal(concerneLAbonnementCourant("", ""), false);
    assert.equal(concerneLAbonnementCourant(null, null), false);
    assert.equal(concerneLAbonnementCourant("sub_A", null), false);
  });

  test("l'abonnement courant est lu dans l'entreprise, sur la colonne que le forfait écrit", () => {
    assert.match(
      webhook,
      /async function abonnementCourant\(tenantId: string\): Promise<string \| null> \{\s+return withTenant\(tenantId, async \(tx\) => \{\s+const \{ rows \} = await tx\.query<\{ stripe_subscription_id: string \| null \}>\(\s+"SELECT stripe_subscription_id FROM tenants WHERE id = \$1",\s+\[tenantId\],\s+\);\s+return rows\[0\]\?\.stripe_subscription_id \?\? null;/,
    );
    assert.match(lire("src/lib/tenancy/forfait.ts"), /stripe_subscription_id = COALESCE\(\$4, stripe_subscription_id\),/);
  });

  test("⚠️  un abonnement qui n'est plus en règle ne rétrograde que si c'est celui de l'entreprise", () => {
    assert.match(
      factures,
      /const suite = suiteDuWebhook\(subscription\.status\);\s+if \(suite !== "appliquer"\) \{[\s\S]*?if \(!concerneLAbonnementCourant\(courant, subscription\.id\)\) \{\s+console\.warn\([\s\S]*?\);\s+await markDone\(tenantId\);\s+break;\s+\}[\s\S]*?await downgradeToFreemium\(tenantId, event\.id\);/,
    );
  });

  test("⚠️  la fin d'un abonnement ne rétrograde que si c'était celui de l'entreprise", () => {
    assert.match(
      resiliation,
      /if \(!concerneLAbonnementCourant\(await abonnementCourant\(tenantId\), subscription\.id\)\) \{\s+console\.warn\([\s\S]*?\);\s+await markDone\(tenantId\);\s+break;\s+\}\s+await downgradeToFreemium\(tenantId, event\.id\);/,
    );
  });

  test("⚠️  un échec de paiement n'ouvre le délai que pour l'abonnement de l'entreprise", () => {
    const garde = echec.indexOf("if (!concerneLAbonnementCourant(await abonnementCourant(tenantId), origine.abonnement)) {");
    const ouverture = echec.indexOf("await ouvrirLeDelai(tenantId);");
    assert.ok(garde > 0 && ouverture > garde);
    assert.match(echec.slice(garde), /^if \(!concerneLAbonnementCourant\(await abonnementCourant\(tenantId\), origine\.abonnement\)\) \{\s+console\.warn\([\s\S]*?\);\s+await markDone\(tenantId\);\s+break;\s+\}/);
  });

  test("ce qui est écarté est CLOS : il n'y avait rien à appliquer, et rien à reprendre", () => {
    for (const bloc of [factures, echec, resiliation]) {
      assert.match(bloc, /n'est pas cel(?:ui|le) du tenant \$\{tenantId\}, (?:rien n'est retiré|aucun délai ouvert)\.`,\s+\);\s+await markDone\(tenantId\);\s+break;/);
    }
  });

  test("l'échéance payée solde l'impayé pour l'abonnement de l'entreprise — et pour celui qui le devient", () => {
    // Tout de suite pour le sien : un prix non reconnu, plus bas, ne doit pas
    // laisser annuler dans trois jours un abonnement qui vient d'être payé.
    const tot = factures.indexOf('if (event.type === "invoice.paid" && concerneLAbonnementCourant(courant, subscriptionId)) {');
    const lecture = factures.indexOf("const subscription = await stripe().subscriptions.retrieve(subscriptionId);");
    assert.ok(tot > 0 && lecture > tot);
    // Puis pour tout abonnement EN RÈGLE, juste avant qu'il soit appliqué.
    const enRegle = factures.indexOf('if (suite !== "appliquer") {');
    const tard = factures.indexOf('if (event.type === "invoice.paid") {\n          await solderLImpaye(tenantId);');
    const application = factures.indexOf("await applyPlan({");
    assert.ok(enRegle > lecture && tard > enRegle && application > tard);
    assert.equal((factures.match(/await solderLImpaye\(tenantId\);/g) ?? []).length, 2);
  });

  test("⚠️  ce qui DONNE n'est pas bridé : un nouvel abonnement en règle s'applique, et devient celui de l'entreprise", () => {
    // Deux gardes dans ce cas — solder tôt, rétrograder — et aucune devant `applyPlan`.
    assert.equal((factures.match(/concerneLAbonnementCourant\(/g) ?? []).length, 2);
    const application = factures.slice(factures.indexOf('if (event.type === "invoice.paid") {\n          await solderLImpaye(tenantId);'));
    assert.doesNotMatch(application, /concerneLAbonnementCourant/);
    assert.match(application, /await applyPlan\(\{\s+tenantId,\s+plan,\s+subscriptionId,/);
  });

  test("solder l'impayé est un seul geste, qui ne touche que ce qui est en délai", () => {
    assert.match(
      webhook,
      /async function solderLImpaye\(tenantId: string\): Promise<void> \{\s+await withTenant\(tenantId, \(tx\) =>\s+tx\.query\(\s+`UPDATE tenants SET past_due_since = NULL, updated_at = now\(\)\s+WHERE id = \$1 AND past_due_since IS NOT NULL`,/,
    );
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Les trois défauts fermés le 13/10/2026
 * ══════════════════════════════════════════════════════════════════════════ */

const ETATS_DE_STRIPE = ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "canceled", "unpaid", "paused"] as const;

describe("défaut 4 — le délai de grâce décide, et lui seul", () => {
  const factures = cas('case "invoice.paid":', 'case "invoice.payment_failed": {');
  const echec = cas('case "invoice.payment_failed": {', 'case "customer.subscription.deleted": {');
  const relance = lire("src/lib/billing/dunning.ts");

  test("ce que le webhook fait de chaque état que Stripe donne à un abonnement", () => {
    const suites = Object.fromEntries(ETATS_DE_STRIPE.map((e) => [e, suiteDuWebhook(e)]));
    assert.deepEqual(suites, {
      incomplete: "retirer",
      incomplete_expired: "retirer",
      trialing: "appliquer",
      active: "appliquer",
      past_due: "attendre",
      canceled: "retirer",
      unpaid: "attendre",
      paused: "retirer",
    });
  });

  test("⚠️  « past_due » ne retire plus rien — c'était le défaut", () => {
    assert.notEqual(suiteDuWebhook("past_due"), "retirer");
    assert.notEqual(suiteDuWebhook("unpaid"), "retirer");
    // … et ne DONNE rien non plus : un forfait supérieur au prorata impayé attend son paiement.
    assert.notEqual(suiteDuWebhook("past_due"), "appliquer");
    assert.notEqual(suiteDuWebhook("unpaid"), "appliquer");
  });

  test("un état que Stripe ajouterait un jour ne garde pas un forfait payant : la liste est celle de ce qui le garde", () => {
    for (const inconnu of ["", "ACTIVE", "active ", "en_regle", "suspended"]) assert.equal(suiteDuWebhook(inconnu), "retirer");
  });

  test("le webhook lit l'état par cette règle, et nulle part ailleurs", () => {
    assert.match(factures, /const suite = suiteDuWebhook\(subscription\.status\);/);
    assert.doesNotMatch(webhook, /subscription\.status !== "active"/);
    assert.doesNotMatch(webhook, /subscription\.status === "past_due"/);
  });

  test("⚠️  en retard : le délai s'ouvre, rien n'est retiré ni appliqué, et l'événement est clos", () => {
    const debut = factures.indexOf('if (suite === "attendre") {');
    assert.ok(debut > 0);
    const branche = factures.slice(debut, factures.indexOf("await downgradeToFreemium(tenantId, event.id);", debut));
    assert.match(branche, /^if \(suite === "attendre"\) \{\s+await ouvrirLeDelai\(tenantId\);\s+console\.warn\([\s\S]+?\);\s+await markDone\(tenantId\);\s+break;\s+\}\s*$/);
    assert.doesNotMatch(branche, /applyPlan|appliquerForfait|downgradeToFreemium|prevenir\(/);
  });

  test("⚠️  … mais seulement pour l'abonnement de l'entreprise : la garde passe AVANT", () => {
    const garde = factures.indexOf("if (!concerneLAbonnementCourant(courant, subscription.id)) {");
    const attente = factures.indexOf('if (suite === "attendre") {');
    const retrait = factures.indexOf("await downgradeToFreemium(tenantId, event.id);");
    assert.ok(garde > 0 && attente > garde && retrait > attente);
  });

  test("ouvrir le délai est un seul geste, qui ne repousse jamais un délai en cours", () => {
    assert.match(
      webhook,
      /async function ouvrirLeDelai\(tenantId: string\): Promise<void> \{\s+await withTenant\(tenantId, \(tx\) =>\s+tx\.query\(\s+`UPDATE tenants\s+SET past_due_since = now\(\), updated_at = now\(\)\s+WHERE id = \$1 AND past_due_since IS NULL`,/,
    );
    // Une seule écriture de cette date dans tout le webhook : la sienne.
    assert.equal((webhook.match(/SET past_due_since = now\(\)/g) ?? []).length, 1);
    assert.equal((webhook.match(/await ouvrirLeDelai\(tenantId\);/g) ?? []).length, 2);
    assert.match(echec, /await ouvrirLeDelai\(tenantId\);/);
  });

  test("le premier avis reste celui de l'échéance refusée : l'état en retard n'écrit à personne", () => {
    assert.match(echec, /if \(premier\) \{\s+const limite = new Date\(Date\.now\(\) \+ JOURS_DE_GRACE \* 86_400_000\);\s+await prevenir\(tenantId, \(d\) => envoyerPaiementEchoue\(d, limite\)\);/);
    assert.equal((webhook.match(/envoyerPaiementEchoue\(/g) ?? []).length, 1);
  });

  test("le délai du webhook et celui de la tâche de relance sont le même", () => {
    const duWebhook = /^const JOURS_DE_GRACE = (\d+);$/m.exec(webhook)?.[1];
    const deLaRelance = /^export const JOURS_DE_GRACE = (\d+);$/m.exec(relance)?.[1];
    assert.equal(duWebhook, "3");
    assert.equal(deLaRelance, duWebhook);
  });

  test("c'est la tâche de relance qui annule, et l'annonce de la fin qui rétrograde", () => {
    assert.match(relance, /await stripe\(\)\.subscriptions\.cancel\(tenant\.stripe_subscription_id\);/);
    // Elle ne rétrograde pas elle-même : deux chemins divergeraient.
    assert.doesNotMatch(relance, /appliquerForfait|downgradeToFreemium/);
    const resiliation = cas('case "customer.subscription.deleted": {', "// ── Ce qui sort d'ici sans `markDone`");
    assert.match(resiliation, /await downgradeToFreemium\(tenantId, event\.id\);/);
  });

  test("la notice dit le délai, et ce qui se passait avant", () => {
    const notice = lire("../ops/PAIEMENTS-STRIPE.md");
    assert.match(notice, /\*\*Le délai de grâce — trois jours — est le seul à retirer un forfait pour\s+impayé\.\*\*/);
    assert.match(notice, /\| `past_due`, `unpaid` \| \*\*Rien n'est retiré\.\*\*/);
    assert.match(notice, /rétrogradait aussitôt/);
  });
});

describe("défaut 5 — une entreprise n'a qu'un abonnement", () => {
  test("ce que la caisse fait de chaque état", () => {
    const suites = Object.fromEntries(ETATS_DE_STRIPE.map((e) => [e, suiteDeLaCaisse(e)]));
    assert.deepEqual(suites, {
      incomplete: "patienter",
      incomplete_expired: "souscrire",
      trialing: "modifier",
      active: "modifier",
      past_due: "regulariser",
      canceled: "souscrire",
      unpaid: "regulariser",
      paused: "verifier",
    });
  });

  test("⚠️  une souscription neuve ne s'ouvre que sur un état DÉFINITIF", () => {
    const quiSouscrivent = ETATS_DE_STRIPE.filter((e) => suiteDeLaCaisse(e) === "souscrire");
    assert.deepEqual(quiSouscrivent, ["incomplete_expired", "canceled"]);
    // Un état inconnu n'ouvre rien : dans le doute, pas de second abonnement.
    for (const inconnu of ["", "Canceled", "ended", "suspended"]) assert.equal(suiteDeLaCaisse(inconnu), "verifier");
  });

  test("les deux règles se tiennent : ce que le webhook garde, la caisse ne le double jamais", () => {
    for (const etat of ETATS_DE_STRIPE) {
      if (suiteDuWebhook(etat) !== "retirer") assert.notEqual(suiteDeLaCaisse(etat), "souscrire", etat);
    }
  });

  test("⚠️  seul « cet abonnement n'existe pas » autorise une souscription neuve après une lecture manquée", () => {
    assert.equal(abonnementInconnuDeStripe({ type: "StripeInvalidRequestError", code: "resource_missing", param: "id" }), true);
    assert.equal(abonnementInconnuDeStripe({ code: "resource_missing" }), true);
    // Une panne, un délai dépassé, une limite de débit : RIEN sur l'abonnement.
    for (const autre of [
      new Error("ETIMEDOUT"),
      { type: "StripeConnectionError" },
      { type: "StripeAPIError", statusCode: 500 },
      { type: "StripeRateLimitError", code: "rate_limit", statusCode: 429 },
      { code: "RESOURCE_MISSING" },
      { code: null },
      null,
      undefined,
      "resource_missing",
    ]) {
      assert.equal(abonnementInconnuDeStripe(autre), false);
    }
  });

  test("le lien de l'échéance : la page de Stripe, pour une facture encore ouverte", () => {
    const lien = "https://invoice.stripe.com/i/acct_1/test_abc?s=ap";
    assert.equal(lienDeLEcheance({ status: "open", hosted_invoice_url: lien }), lien);
    // Rien à régler, ou rien de lisible : pas de lien.
    for (const facture of [
      { status: "paid", hosted_invoice_url: lien },
      { status: "void", hosted_invoice_url: lien },
      { status: "draft", hosted_invoice_url: lien },
      { status: "uncollectible", hosted_invoice_url: lien },
      { status: "open", hosted_invoice_url: null },
      { status: "open" },
      { status: "open", hosted_invoice_url: "" },
      { status: "open", hosted_invoice_url: "pas une adresse" },
      "in_123", // l'identifiant seul, quand la facture n'a pas été développée
      null,
      undefined,
    ]) {
      assert.equal(lienDeLEcheance(facture), null);
    }
  });

  test("⚠️  ce lien part au navigateur : seulement en https", () => {
    for (const adresse of ["http://invoice.stripe.com/i/x", "javascript:alert(1)", "data:text/html,x", "//invoice.stripe.com/i/x"]) {
      assert.equal(lienDeLEcheance({ status: "open", hosted_invoice_url: adresse }), null);
    }
  });

  test("la caisse lit l'état AVANT d'ouvrir quoi que ce soit, et ne retombe plus sur une souscription neuve", () => {
    const lecture = caisseDesForfaits.indexOf("abonnement = await stripe().subscriptions.retrieve(existant.stripe_subscription_id, {");
    const regle = caisseDesForfaits.indexOf("const suite = abonnement ? suiteDeLaCaisse(abonnement.status) : \"souscrire\";");
    const ouverture = caisseDesForfaits.indexOf("await stripe().checkout.sessions.create({");
    assert.ok(lecture > 0 && regle > lecture && ouverture > regle);
    // L'ancien repli : n'importe quelle erreur menait à une souscription neuve.
    assert.doesNotMatch(caisseDesForfaits, /on retombe sur une souscription neuve plutôt que de bloquer le client\.\s+console\.error\("\[stripe checkout\] abonnement existant illisible", error\);/);
    assert.doesNotMatch(caisseDesForfaits, /abonnement\.status === "active" \|\| abonnement\.status === "trialing"/);
  });

  test("⚠️  une lecture manquée répond, et n'ouvre rien — sauf si Stripe dit que l'abonnement n'existe pas", () => {
    assert.match(
      caisseDesForfaits,
      /\} catch \(error\) \{\s+if \(!abonnementInconnuDeStripe\(error\)\) \{[\s\S]+?return NextResponse\.json\(\s+\{\s+error: "subscription_unreadable",[\s\S]+?\{ status: 502 \},\s+\);\s+\}/,
    );
  });

  test("⚠️  une modification refusée répond, et n'ouvre rien", () => {
    const modification = caisseDesForfaits.slice(
      caisseDesForfaits.indexOf('if (abonnement && suite === "modifier") {'),
      caisseDesForfaits.indexOf('if (suite === "regulariser") {'),
    );
    assert.match(modification, /await stripe\(\)\.subscriptions\.update\(existant\.stripe_subscription_id, \{/);
    assert.match(modification, /\} catch \(error\) \{[\s\S]+?error: "subscription_update_failed",[\s\S]+?\{ status: 502 \},/);
    // Le succès rend la main sans ouvrir de paiement.
    assert.match(modification, /return NextResponse\.json\(\{\s+url: retour\("\/settings\/billing\?checkout=updated"\),\s+updated: true,\s+\}\);\s+\}\s*$/);
  });

  test("chaque suite qui n'est pas « souscrire » rend la main avant l'ouverture d'un paiement", () => {
    const debut = caisseDesForfaits.indexOf("if (existant?.stripe_subscription_id) {");
    const fin = caisseDesForfaits.indexOf("await stripe().checkout.sessions.create({");
    const bloc = caisseDesForfaits.slice(debut, fin);
    for (const suite of ["regulariser", "patienter", "verifier"]) {
      const d = bloc.indexOf(`if (suite === "${suite}") {`);
      assert.ok(d > 0, suite);
      assert.match(bloc.slice(d), /^if \(suite === "[a-z]+"\) \{[\s\S]+?return NextResponse\.json\(\s+\{[\s\S]+?\{ status: 409 \},\s+\);\s+\}/);
    }
    assert.match(bloc, /error: "echeance_impayee",/);
    assert.match(bloc, /\.\.\.\(lien \? \{ url: lien \} : \{\}\),/);
  });

  test("l'écran montre où régler, sans y envoyer le client d'office", () => {
    const ecran = lire("src/components/settings/billing-view.tsx");
    assert.match(ecran, /if \(data\.error === "echeance_impayee" && typeof data\.url === "string" && data\.url\.startsWith\("https:\/\/"\)\) \{/);
    assert.match(ecran, /action: \{ libelle: "Régler l'échéance", href: data\.url \},/);
    // Le retour d'un changement de forfait ne promet pas un forfait déjà appliqué.
    assert.match(ecran, /if \(checkoutStatus === "updated"\) \{/);
  });

  test("la notice dit qu'une entreprise n'a qu'un abonnement, et ce que la page de Stripe ne fait pas", () => {
    const notice = lire("../ops/PAIEMENTS-STRIPE.md");
    assert.match(notice, /\*\*Une entreprise n'a qu'un abonnement\.\*\*/);
    assert.match(notice, /Cette page ne remplace pas\s+la carte enregistrée quand il y en a déjà une/);
  });
});

describe("défaut 6 — les crédits compris : un plein par période, pas par événement", () => {
  const base = { abonnement: "sub_A", debutDePeriode: 1_760_000_000, forfait: "starter", evenement: "evt_1" };

  test("la référence porte l'abonnement, le début de sa période et le forfait", () => {
    assert.equal(referenceDesCredits(base), "stripe_periode:sub_A:1760000000:starter");
  });

  test("⚠️  dix événements dans la même période, au même forfait : une seule référence — c'était le défaut", () => {
    const refs = new Set(Array.from({ length: 10 }, (_, i) => referenceDesCredits({ ...base, evenement: `evt_${i}` })));
    assert.equal(refs.size, 1);
  });

  test("l'échéance suivante ouvre une période neuve : le plein revient", () => {
    assert.notEqual(referenceDesCredits(base), referenceDesCredits({ ...base, debutDePeriode: base.debutDePeriode + 30 * 86_400 }));
  });

  test("changer de forfait dans la période donne aussitôt les crédits du nouveau", () => {
    assert.notEqual(referenceDesCredits(base), referenceDesCredits({ ...base, forfait: "pro_business" }));
  });

  test("⚠️  revenir à un forfait déjà servi dans la période ne redonne rien", () => {
    const aller = referenceDesCredits({ ...base, forfait: "pro_business", evenement: "evt_2" });
    const retour = referenceDesCredits({ ...base, evenement: "evt_3" });
    const encore = referenceDesCredits({ ...base, forfait: "pro_business", evenement: "evt_4" });
    assert.equal(retour, referenceDesCredits(base));
    assert.equal(encore, aller);
  });

  test("deux abonnements ne partagent jamais une référence", () => {
    assert.notEqual(referenceDesCredits(base), referenceDesCredits({ ...base, abonnement: "sub_B" }));
  });

  test("⚠️  sans période lisible, la référence retombe sur l'événement : un client qui paie reçoit ses crédits", () => {
    for (const illisible of [null, undefined, 0, -1, 1.5, "1760000000", Number.NaN]) {
      assert.equal(referenceDesCredits({ ...base, debutDePeriode: illisible }), "stripe_event:evt_1");
    }
    assert.equal(referenceDesCredits({ ...base, abonnement: null }), "stripe_event:evt_1");
    assert.equal(referenceDesCredits({ ...base, abonnement: "" }), "stripe_event:evt_1");
  });

  test("les trois familles de références ne peuvent pas se confondre", () => {
    assert.match(referenceDesCredits(base), /^stripe_periode:/);
    assert.match(referenceDeSession("cs_1"), /^stripe_session:/);
    assert.match(referenceDEvenement("evt_1"), /^stripe_event:/);
  });

  test("le webhook accorde les crédits sous cette référence, pour les deux chemins qui appliquent un forfait", () => {
    const application = webhook.slice(webhook.indexOf("async function applyPlan("), webhook.indexOf("async function prevenir("));
    assert.match(application, /ref: referenceDesCredits\(\{\s+abonnement: params\.subscriptionId,\s+debutDePeriode: params\.currentPeriodStart,\s+forfait: params\.plan,\s+evenement: params\.eventId,\s+\}\),/);
    assert.doesNotMatch(application, /ref: `stripe_event:/);
    // La période est lue sur l'abonnement RELU chez Stripe, dans les deux cas.
    assert.match(webhook, /periodStart = subscription\.items\.data\[0\]\?\.current_period_start \?\? null;/);
    assert.match(webhook, /const debutDePeriode = subscription\.items\.data\[0\]\?\.current_period_start \?\? null;/);
    assert.equal((webhook.match(/currentPeriodStart: (?:periodStart|debutDePeriode),/g) ?? []).length, 2);
  });

  test("la rétrogradation garde la référence de son événement : elle n'a ni abonnement ni période", () => {
    const retrait = webhook.slice(webhook.indexOf("async function downgradeToFreemium("));
    // Le libellé suit la cible depuis le 16/10/2026 : le Freemium garde le sien.
    assert.match(
      retrait,
      /ref: `stripe_event:\$\{eventId\}`,[\s\S]{0,300}?raison: cible === "freemium" \? "stripe:downgrade_freemium" : "stripe:fin_abonnement",/,
    );
  });

  test("le forfait accorde toujours ses crédits sous la référence qu'on lui donne, une fois", () => {
    const forfait = lire("src/lib/tenancy/forfait.ts");
    assert.match(forfait, /await grantPlanCredits\(\{ tenantId, plan, reason: raison, ref \}\);/);
    const credits = lire("src/lib/credits/credits-service.ts");
    assert.match(credits, /"SELECT 1 FROM credit_transactions WHERE tenant_id = \$1 AND ref = \$2",\s+\[tenantId, ref\],\s+\);\s+if \(already\.rowCount > 0\) return;/);
  });

  test("la notice dit le plein par période, et ce qu'un aller-retour de forfait laisse", () => {
    const notice = lire("../ops/PAIEMENTS-STRIPE.md");
    assert.match(notice, /\*\*une fois par période de\s+facturation et par forfait\*\*/);
    assert.match(notice, /`stripe_periode:<abonnement>:<début de période>:<forfait>`/);
    assert.match(notice, /garde donc jusque-là ce qui lui restait du Pro\s+Business/);
  });
});
