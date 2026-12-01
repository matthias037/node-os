import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  GRILLES,
  MOIS_OFFERTS_ANNUEL,
  PLANS,
  REMISE_ANNUELLE_POURCENT,
  economieAnnuelleCents,
  isBillingInterval,
  prixMensuelCents,
  prixPourPeriodiciteCents,
  tranchesPourPeriodicite,
  type PlanId,
} from "@/config/plans";

/**
 * L'abonnement annuel — ce que la construction ne peut pas vérifier.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Trois défauts sont possibles ici, et aucun ne lève d'erreur :
 *
 *   1. Un prix annuel écrit à la main qui cesse de valoir dix mois du prix
 *      mensuel. La page annonce alors une remise que Stripe ne pratique pas —
 *      c'est une pratique commerciale trompeuse (art. L121-2 du code de la
 *      consommation), pas un défaut d'affichage.
 *
 *   2. Un prix annuel présent dans Stripe mais ABSENT du catalogue de
 *      `lib/billing/stripe`. Le webhook répond alors « prix non reconnu » : le
 *      client a payé douze mois et reste au Freemium. Silencieux de bout en
 *      bout.
 *
 *   3. Une variable d'environnement oubliée dans `.env.example`. L'exploitant
 *      met en service sans elle, et le paiement annuel est refusé en
 *      production alors que la page le propose.
 *
 * Les deux derniers se vérifient en LISANT les fichiers : le catalogue et
 * `.env.example` sont des données, pas du code appelable.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(RACINE, relatif), "utf8");

const PAYANTS: PlanId[] = ["starter", "pro_business"];

// Prix DÉGRESSIFS par tranches depuis le 29/09/2026 : chaque propriété se
// vérifie donc pour CHAQUE taille d'équipe, de 1 au plafond du forfait.
const tailles = (plan: PlanId) => Array.from({ length: PLANS[plan].maxSeats }, (_, i) => i + 1);

describe("le prix annuel", () => {
  test("vaut douze mois moins les mois offerts, pour toute taille d'équipe", () => {
    for (const plan of PAYANTS) {
      for (const n of tailles(plan)) {
        const mensuel = prixMensuelCents(plan, n);
        assert.ok(mensuel !== null && mensuel > 0, `${plan} × ${n}`);
        assert.equal(prixPourPeriodiciteCents(plan, n, "year"), mensuel * (12 - MOIS_OFFERTS_ANNUEL), `${plan} × ${n}`);
      }
    }
  });

  test("n'existe ni pour le gratuit ni pour le sur-devis", () => {
    // Facturer 0 € par an, ou inventer un prix annuel pour un forfait dont le
    // prix mensuel est négocié, produirait une ligne Stripe absurde.
    assert.equal(tranchesPourPeriodicite("freemium", "year"), null);
    assert.equal(tranchesPourPeriodicite("enterprise", "year"), null);
    assert.equal(prixPourPeriodiciteCents("enterprise", 3, "year"), null);
    assert.equal(economieAnnuelleCents("freemium"), 0);
    assert.equal(economieAnnuelleCents("enterprise"), 0);
  });

  test("est toujours moins cher que douze mensualités", () => {
    for (const plan of PAYANTS) {
      for (const n of tailles(plan)) {
        const mensuel = prixMensuelCents(plan, n) as number;
        const annuel = prixPourPeriodiciteCents(plan, n, "year") as number;
        assert.ok(annuel < mensuel * 12, `${plan} × ${n}`);
        assert.equal(mensuel * 12 - annuel, economieAnnuelleCents(plan, n), `${plan} × ${n}`);
      }
    }
  });

  test("la remise annoncée est celle réellement consentie", () => {
    // La page affiche « −17 % ». Si l'arrondi de la constante s'écartait de la
    // remise réelle de plus d'un point, l'annonce deviendrait fausse.
    for (const plan of PAYANTS) {
      for (const n of tailles(plan)) {
        const mensuel = prixMensuelCents(plan, n) as number;
        const reelle = (economieAnnuelleCents(plan, n) / (mensuel * 12)) * 100;
        assert.ok(
          Math.abs(reelle - REMISE_ANNUELLE_POURCENT) < 1,
          `${plan} × ${n} : remise réelle ${reelle.toFixed(1)} % contre ${REMISE_ANNUELLE_POURCENT} % annoncés`,
        );
      }
    }
  });

  test("`tranchesPourPeriodicite` rend la grille de la périodicité demandée", () => {
    for (const plan of PAYANTS) {
      const grille = GRILLES[plan as "starter" | "pro_business"];
      assert.deepEqual(tranchesPourPeriodicite(plan, "month"), grille.map((t) => ({ ...t })), plan);
      assert.deepEqual(
        tranchesPourPeriodicite(plan, "year"),
        grille.map((t) => ({ jusqua: t.jusqua, cents: t.cents * (12 - MOIS_OFFERTS_ANNUEL) })),
        plan,
      );
    }
  });

  test("la périodicité n'accepte que deux valeurs", () => {
    // Ce garde-fou protège la route de paiement : le corps de la requête vient
    // du navigateur, et une valeur fantaisiste ne doit pas choisir un prix.
    assert.ok(isBillingInterval("month"));
    assert.ok(isBillingInterval("year"));
    for (const faux of ["annuel", "yearly", "MONTH", "", null, undefined, 12, {}]) {
      assert.equal(isBillingInterval(faux), false, String(faux));
    }
  });
});

describe("le catalogue Stripe", () => {
  const catalogue = lire("src/lib/billing/stripe.ts");
  const exemple = lire("../.env.example");
  const setup = lire("scripts/stripe-setup.mjs");

  test("chaque forfait payant a une entrée mensuelle ET une entrée annuelle", () => {
    // ⚠️  Une périodicité absente du catalogue est le pire des défauts de cette
    //     fonctionnalité : Stripe encaisse, `planForPriceId` rend `null`, le
    //     webhook abandonne, et le client reste au Freemium après avoir payé.
    for (const plan of PAYANTS) {
      for (const interval of ["month", "year"]) {
        const attendu = new RegExp(
          `plan:\\s*"${plan}",\\s*interval:\\s*"${interval}"`,
        );
        assert.match(catalogue, attendu, `${plan} / ${interval} absent du catalogue`);
      }
    }
  });

  test("chaque variable du catalogue figure dans .env.example", () => {
    const variables = [...catalogue.matchAll(/env:\s*"(STRIPE_PRICE_[A-Z_]+)"/g)].map(
      (m) => m[1],
    );
    assert.ok(variables.length >= PAYANTS.length * 2, "catalogue illisible");
    for (const v of variables) {
      assert.match(exemple, new RegExp(`^${v}=`, "m"), `${v} manque à .env.example`);
    }
  });

  test("chaque variable du catalogue est transmise au conteneur", () => {
    // ⚠️  DÉFAUT CONSTATÉ EN PRODUCTION, le 08/09/2026.
    //
    //     Les fichiers Compose ÉNUMÈRENT chaque variable d'environnement une
    //     par une. Une variable posée dans `.env` mais absente de cette liste
    //     n'atteint jamais le conteneur — et rien ne le signale : le fichier
    //     est correct, le conteneur démarre, la page vend le paiement annuel,
    //     et la caisse répond 503 au moment du clic.
    //
    //     Le prix annuel avait été créé chez Stripe et posé dans `.env` ; le
    //     launcher ne l'a jamais vu. C'est ce test qui rend le défaut visible
    //     avant le déploiement suivant.
    const variables = [...catalogue.matchAll(/env:\s*"(STRIPE_PRICE_[A-Z_]+)"/g)].map(
      (m) => m[1],
    );
    for (const fichier of ["../docker-compose.yml", "../docker-compose.prod.yml"]) {
      const compose = lire(fichier);
      for (const v of variables) {
        // `assert.ok` et non `assert.match` : ce dernier déverse le fichier
        // Compose entier dans le rapport d'échec, et noie la seule ligne utile.
        assert.ok(
          new RegExp(`^\\s+${v}:`, "m").test(compose),
          `${v} n'est pas transmis au conteneur par ${fichier.replace("../", "")}`,
        );
      }
    }
  });

  test("le script de mise en place crée un prix pour chaque entrée du catalogue", () => {
    // Sans cela, l'exploitant lance `stripe-setup`, croit son catalogue
    // complet, et découvre le prix manquant le jour d'un vrai paiement.
    const variables = [...catalogue.matchAll(/env:\s*"(STRIPE_PRICE_[A-Z_]+)"/g)].map(
      (m) => m[1],
    );
    for (const v of variables) {
      assert.ok(setup.includes(v), `${v} n'est jamais produit par stripe-setup.mjs`);
    }
  });
});

describe("les crédits ne suivent pas la périodicité", () => {
  test("le volume mensuel est le même quelle que soit la façon de payer", () => {
    // La promesse tenue au client : payer d'avance ne change ni le volume de
    // crédits ni son rythme. Le forfait ne porte donc qu'un seul volume, et
    // c'est un volume MENSUEL — d'où le travail périodique
    // `renouvelerCreditsAnnuels`, qui le sert aussi aux tenants annuels.
    for (const plan of PAYANTS) {
      assert.ok(PLANS[plan].monthlyCredits > 0, plan);
    }
    const service = lire("src/lib/billing/credits-annuels.ts");
    assert.match(service, /credits_annuels_lookup/);
    // L'idempotence est par MOIS CALENDAIRE : le travail tourne toutes les six
    // heures, et une double attribution offrirait un mois de crédits à chaque
    // passage.
    assert.match(service, /credits_mensuels:\$\{/);
  });

  test("l'attribution périodique ne détruit pas les crédits achetés", () => {
    // ⚠️  DÉFAUT MESURÉ LE 08/09/2026 SUR UN VRAI PAIEMENT STRIPE DE TEST.
    //
    //     `grantPlanCredits` a d'abord été corrigée en `max(0, solde − compris)
    //     + forfait`. Cette soustraction ne dit la vérité que si le client n'a
    //     pas touché à son forfait : après consommation, le surplus calculé
    //     s'effondre et emporte les crédits PAYÉS.
    //
    //         inclus 3 000, acheté 500, consommé 2 700 → solde 800
    //         max(0, 800 − 3 000) + 3 000 = 3 000   ← les 500 ont disparu
    //
    //     L'écran de facturation promet pourtant « les recharges n'expirent
    //     jamais ». Le solde seul ne peut pas tenir cette promesse : il faut un
    //     compteur distinct.
    const credits = lire("src/lib/credits/credits-service.ts");
    assert.ok(
      /credits_pool_balance\s*=\s*prev\.achetes\s*\+\s*\$2/.test(credits),
      "le renouvellement doit repartir de `credits_achetes + forfait`",
    );
    assert.ok(
      !/GREATEST\(0,\s*prev\.before\s*-\s*prev\.compris\)/.test(credits),
      "l'ancienne soustraction du surplus est de retour — elle efface l'acheté dès que le forfait est entamé",
    );
  });

  test("le compteur des crédits achetés monte à l'achat et suit le solde à la baisse", () => {
    const credits = lire("src/lib/credits/credits-service.ts");
    // À l'achat : les deux compteurs montent.
    assert.ok(
      /credits_achetes\s*=\s*credits_achetes\s*\+\s*\$2/.test(credits),
      "`addCredits` doit créditer aussi `credits_achetes`",
    );
    // À la consommation : on épuise le forfait AVANT d'entamer l'acheté. Sans
    // ce `LEAST`, le compteur resterait au-dessus du solde et le
    // renouvellement rendrait des crédits jamais payés.
    assert.ok(
      /credits_achetes\s*=\s*LEAST\(credits_achetes,\s*credits_pool_balance\s*-\s*\$2\)/.test(credits),
      "`debitCredits` doit ramener `credits_achetes` sous le solde",
    );
  });
});

describe("la migration de la périodicité", () => {
  const migration = lire("migrations/048_abonnement_annuel.up.sql");

  test("la colonne n'accepte que les deux périodicités connues", () => {
    assert.match(migration, /billing_interval/);
    assert.match(migration, /CHECK[\s\S]{0,80}'month'[\s\S]{0,20}'year'/);
    // Un défaut à 'month' : les tenants existants paient au mois, et une
    // colonne nulle ferait échouer la lecture de l'écran de facturation.
    assert.match(migration, /DEFAULT\s+'month'/);
  });

  test("la table de recherche est alimentée par déclencheur, pas par l'application", () => {
    // `tenants` est sous RLS forcée : sans contexte de tenant, une requête n'y
    // rend AUCUNE ligne — pas une erreur. Le travail périodique, qui ne
    // connaît aucun tenant d'avance, lirait donc une liste vide et croirait
    // n'avoir rien à faire.
    assert.match(migration, /SECURITY DEFINER/);
    assert.match(migration, /CREATE TRIGGER/);
    assert.match(migration, /credits_annuels_lookup/);
  });

  test("elle est réversible", () => {
    const bas = lire("migrations/048_abonnement_annuel.down.sql");
    assert.match(bas, /DROP TRIGGER/);
    assert.match(bas, /DROP TABLE/);
    assert.match(bas, /billing_interval/);
  });

  test("le compteur des crédits achetés existe et ne peut pas devenir négatif", () => {
    const migration = lire("migrations/049_credits_achetes.up.sql");
    assert.match(migration, /ADD COLUMN IF NOT EXISTS credits_achetes/);
    // Défaut à 0 : exact pour l'existant, aucune recharge n'ayant jamais été
    // vendue au moment de la migration. Un défaut nul est aussi le seul qui ne
    // puisse pas inventer des crédits.
    assert.match(migration, /DEFAULT 0/);
    assert.match(migration, /CHECK\s*\(credits_achetes >= 0\)/);
    assert.match(lire("migrations/049_credits_achetes.down.sql"), /DROP COLUMN IF EXISTS credits_achetes/);
  });
});

describe("le prix encaissé est celui que la page affiche", () => {
  const caisse = lire("src/app/api/stripe/checkout/route.ts");
  const setup = lire("scripts/stripe-setup.mjs");

  test("la caisse relit le prix chez Stripe et le compare au code AVANT d'ouvrir un paiement", () => {
    // Le prix affiché vient de `plans.ts`, le prix encaissé d'un identifiant du
    // `.env` : sans cette comparaison, une hausse déployée à moitié prélève un
    // client d'un autre montant que celui qu'on lui a montré.
    // Depuis le 29/09/2026 : la GRILLE entière (tranches, bornes, montants),
    // relue avec `expand: ["tiers"]` — sans lui Stripe ne rend pas les tranches.
    assert.match(caisse, /prices\.retrieve\(priceId, \{ expand: \["tiers"\] \}\)/);
    assert.match(caisse, /ecartDePrix\(prix, attendu, interval\)/);
    assert.match(caisse, /tranchesPourPeriodicite\(plan, interval\)/);
    assert.match(caisse, /price_mismatch/);
    // …et la comparaison précède toute création de session ou d'abonnement.
    const garde = caisse.indexOf("prices.retrieve(priceId");
    assert.ok(garde > 0 && garde < caisse.indexOf("line_items"), "la garde doit précéder l'ouverture du paiement");
    assert.ok(garde < caisse.indexOf("items: [{ id: ligne.id"), "…et le changement de forfait d'un abonné");
  });

  test("le catalogue Stripe du script porte les grilles du code, annuel compris", () => {
    // Les grilles du script sont RECOPIÉES à dessein ; on les évalue depuis son
    // source et on les compare à celles de l'application.
    const grilleDuScript = (nom: string) => {
      const m = new RegExp(`const ${nom} = (\\[[\\s\\S]*?\\]);`).exec(setup);
      assert.ok(m, `${nom} introuvable dans stripe-setup.mjs`);
      return new Function(`return ${m![1]};`)() as Array<{ jusqua: number | null; cents: number }>;
    };
    assert.deepEqual(grilleDuScript("GRILLE_STARTER"), GRILLES.starter.map((t) => ({ ...t })));
    assert.deepEqual(grilleDuScript("GRILLE_PRO_BUSINESS"), GRILLES.pro_business.map((t) => ({ ...t })));
    for (const [nodeosId, grille] of [["plan_starter", "GRILLE_STARTER"], ["plan_pro_business", "GRILLE_PRO_BUSINESS"]] as const) {
      assert.match(setup, new RegExp(`nodeosId: "${nodeosId}",[\\s\\S]{0,400}?tranches: ${grille},`), `${nodeosId} mensuel`);
      assert.match(setup, new RegExp(`nodeosId: "${nodeosId}_annuel",[\\s\\S]{0,500}?tranches: annuelle\\(${grille}\\),`), `${nodeosId} annuel`);
    }
    assert.match(setup, new RegExp(`const MOIS_FACTURES = ${12 - MOIS_OFFERTS_ANNUEL};`));
  });
});

describe("les scripts d'exploitation lisent bien ce qu'ils doivent lire", () => {
  const setup = lire("scripts/stripe-setup.mjs");
  const plans = lire("src/config/plans.ts");

  test("l'expression de stripe-setup retrouve la grille de plans.ts, telle quelle", () => {
    // Le script lisait `plans.ts` par une fenêtre bornée ; le 18/09/2026, un
    // commentaire posé au-dessus du prix du Starter l'en a fait sortir. Depuis
    // le 29/09/2026, il lit la grille entre deux marques, en JSON strict. On
    // applique ici SON expression, extraite de SON source — pas une copie.
    const m = /const GRILLE_DANS_PLANS = (\/.+\/);/.exec(setup);
    assert.ok(m, "l'expression de lecture de la grille a disparu de stripe-setup.mjs");
    const corps = m![1].slice(1, m![1].lastIndexOf("/"));
    const brut = new RegExp(corps).exec(plans)?.[1];
    assert.ok(brut, "la grille est introuvable entre ses marques dans plans.ts");
    // JSON STRICT : un commentaire, un « _ » ou une apostrophe la rendraient illisible.
    const lue = JSON.parse(brut!);
    assert.deepEqual(lue, JSON.parse(JSON.stringify(GRILLES)));
  });

  test("le script qui pose les clés sur le serveur connaît chaque prix du catalogue", () => {
    // `set-vps-keys.sh` ignorait les deux prix ANNUELS : « Clé inconnue », au
    // moment précis où il fallait les poser.
    const cles = lire("../ops/set-vps-keys.sh");
    const stripeLib = lire("src/lib/billing/stripe.ts");
    const variables = [...stripeLib.matchAll(/env:\s*"(STRIPE_PRICE_\w+)"/g)].map((x) => x[1]);
    assert.ok(variables.length >= 4, "le catalogue de lib/billing/stripe.ts est introuvable");
    for (const v of variables) {
      assert.match(cles, new RegExp(`\\|${v}"`), `${v} est inconnue de ops/set-vps-keys.sh`);
    }
  });
});

describe("une clé secrète rangée par erreur dans une variable de prix", () => {
  const caisse = lire("src/app/api/stripe/checkout/route.ts");
  const cles = lire("../ops/set-vps-keys.sh");

  test("la caisse vérifie la FORME de l'identifiant avant de l'envoyer à Stripe", () => {
    const forme = caisse.indexOf("/^price_[A-Za-z0-9]+$/");
    assert.ok(forme > 0, "le contrôle de forme a disparu");
    assert.ok(forme < caisse.indexOf("prices.retrieve(priceId,"), "il doit PRÉCÉDER l'appel à Stripe");
  });

  test("la caisse ne journalise jamais la valeur ni le message de Stripe, qui la répète", () => {
    const debut = caisse.indexOf("/^price_[A-Za-z0-9]+$/");
    const fin = caisse.indexOf("// On facture les sièges réellement occupés");
    assert.ok(debut > 0 && fin > debut);
    // Le CODE seul : un commentaire a le droit de nommer ce qu'il interdit.
    const code = (t: string) => t.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const garde = code(caisse.slice(debut, fin));
    // Stripe recopie l'identifiant soumis dans son message d'erreur.
    assert.doesNotMatch(garde, /err\.message/);
    // Tant que la forme n'est pas reconnue, la valeur ne s'interpole nulle part.
    // (Plus bas, le journal d'écart de prix l'affiche : c'est alors un vrai
    // `price_…`, qui n'a rien de secret et sert au diagnostic.)
    const avantStripe = code(caisse.slice(debut, caisse.indexOf("prices.retrieve(priceId,")));
    assert.doesNotMatch(avantStripe, /\$\{priceId\}/);
  });

  test("le script qui pose les clés refuse une valeur dont la forme n'est pas celle de sa variable", () => {
    assert.match(cles, /STRIPE_PRICE_\*\)\s+case "\$valeur" in price_\*\)/);
    assert.match(cles, /C'est une CLÉ SECRÈTE Stripe/);
    // …et la valeur refusée n'est jamais affichée.
    const refus = cles.slice(cles.indexOf('if [ -n "$attendu" ]; then'), cles.indexOf('ENTREES="${ENTREES}'));
    assert.doesNotMatch(refus, /echo[^\n]*\$valeur/);
  });
});
