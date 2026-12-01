#!/usr/bin/env node
/**
 * ═══════════════════════════════════════════════════════════════════════════
 * Création des produits et prix Stripe de NØDE OS
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ── Pourquoi un script plutôt que le tableau de bord ────────────────────────
 *
 * Les montants existent déjà dans le code : la grille `GRILLES` dans
 * `config/plans.ts`, `priceEur` dans `config/credit-packs.ts`. Les ressaisir à
 * la main dans Stripe, c'est créer une seconde source de vérité — et une faute
 * de frappe sur un montant ne se voit pas : elle se facture au client.
 *
 * Ce script lit les montants du code, crée ce qui manque chez Stripe, et rend
 * les lignes d'environnement à recopier. Le tableau de bord reste utile pour
 * consulter, pas pour saisir.
 *
 * ── Relançable sans dégât ───────────────────────────────────────────────────
 *
 * Chaque produit porte `metadata.nodeos_id`. Le script cherche d'abord, ne crée
 * qu'à défaut, et réutilise un prix existant de même grille (ou de même
 * montant), devise et périodicité. Le relancer dix fois donne le même résultat
 * qu'une fois.
 *
 * ── Les forfaits se vendent PAR TRANCHES depuis le 29/09/2026 ───────────────
 *
 * Prix dégressifs : un prix Stripe « tiered », mode « graduated » — chaque
 * place paie le prix de SA tranche (voir `GRILLES` dans `config/plans.ts`,
 * et pourquoi jamais « volume »). C'est Stripe qui calcule le total selon la
 * quantité de sièges, prorata compris.
 *
 * ── Ce qu'il ne fait PAS ────────────────────────────────────────────────────
 *
 * Il ne modifie ni ne supprime jamais un prix existant. Un prix Stripe est
 * immuable une fois créé et peut être attaché à des abonnements en cours :
 * changer un tarif se fait en créant un NOUVEAU prix, jamais en éditant
 * l'ancien. Si un montant du code ne correspond à aucun prix, le script en
 * crée un nouveau et le signale — les abonnés actuels gardent le leur.
 *
 *   Usage :  node launcher/scripts/stripe-setup.mjs [--live] [--seulement <nodeos_id>]
 *
 * `--seulement node_cad_ia` ne touche qu'à ce produit-là (et ne rend que sa
 * ligne d'environnement) : pour mettre en vente une offre neuve sans créer, au
 * passage, un autre prix du catalogue qui manquerait chez Stripe.
 *
 * `--live` est EXIGÉ pour opérer avec une clé `sk_live_` : sans lui, le script
 * refuse, pour qu'un catalogue de test ne parte jamais en production par
 * inadvertance.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";

const HERE = dirname(fileURLToPath(import.meta.url));
const LAUNCHER = join(HERE, "..");
const ROOT = join(LAUNCHER, "..");

/**
 * Charge le `.env` de la racine, sans passer par le shell.
 *
 * ── Pourquoi ne PAS dire « set -a && source .env » ──────────────────────────
 *
 * Un `.env` n'est pas un script shell. `source` l'EXÉCUTE : une valeur non
 * quotée contenant une espace devient une commande. Rencontré ici même —
 * `FRAPPE_WORKSPACE_DIR=/Users/…/CRM brouillon -version NODE` a produit
 * « command not found: brouillon », et l'environnement n'était chargé qu'à
 * moitié. Docker Compose, lui, lit le fichier sans shell et n'a jamais bronché :
 * le défaut n'apparaît QUE pour qui le source.
 *
 * Lire le fichier ici supprime la classe entière de problème, et évite surtout
 * d'avoir à taper une clé secrète au terminal — où elle finit dans
 * l'historique.
 *
 * L'environnement déjà présent gagne toujours : une variable passée en ligne de
 * commande doit pouvoir surcharger le fichier.
 */
function loadDotEnv() {
  let raw;
  try {
    raw = readFileSync(join(ROOT, ".env"), "utf8");
  } catch {
    return; // Pas de .env : les variables viendront de l'environnement.
  }

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;

    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();

    // Guillemets ENCADRANTS seulement — un guillemet au milieu d'une valeur
    // en fait partie.
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) process.env[key] = value;
  }
}

// ── Catalogue ───────────────────────────────────────────────────────────────
//
// Déclaré ici, mais VÉRIFIÉ contre les fichiers de configuration plus bas : le
// script refuse de tourner si les deux divergent. C'est la garde qui empêche ce
// fichier de devenir une troisième source de vérité qui dérive en silence.
//
// Les grilles MENSUELLES, en centimes : { jusqua: dernière place incluse (null =
// sans limite), cents: prix de chaque place de la tranche }.
// Essentiel (16/10/2026) : 10 € la première place, la seconde à 0 — un prix
// POUR L'ENTREPRISE, écrit en tranches pour garder une seule mécanique.
const GRILLE_ESSENTIEL = [
  { jusqua: 1, cents: 2490 },
  { jusqua: null, cents: 0 },
];
const GRILLE_STARTER = [
  { jusqua: 1, cents: 6990 },
  { jusqua: 4, cents: 5990 },
  { jusqua: 9, cents: 4990 },
  { jusqua: null, cents: 4290 },
];
const GRILLE_PRO_BUSINESS = [
  { jusqua: 1, cents: 12990 },
  { jusqua: 4, cents: 10790 },
  { jusqua: 9, cents: 8990 },
  { jusqua: null, cents: 7790 },
];

// ── Le premier mois d'Essentiel à 1 € ─────────────────────────────────────────
//
// Une remise Stripe (« coupon ») de 23,90 € (9 € avant le 18/10/2026, sous un
// autre identifiant : une remise ne se modifie pas), valable une fois. Son identifiant et
// son montant sont VÉRIFIÉS contre `config/plans.ts` (REMISE_PREMIER_MOIS,
// PREMIER_MOIS_ESSENTIEL_CENTS) ; la caisse la relit avant chaque souscription
// et refuse au moindre écart.
const PREMIER_MOIS_CENTS = 100;
const REMISE = {
  id: "nodeos_essentiel_premier_mois_2490",
  name: "Premier mois à 1 €",
  amountOff: GRILLE_ESSENTIEL[0].cents - PREMIER_MOIS_CENTS,
};
// L'année vaut dix mois, tranche par tranche (vérifié contre MOIS_OFFERTS_ANNUEL).
const MOIS_FACTURES = 10;
const annuelle = (grille) => grille.map((t) => ({ jusqua: t.jusqua, cents: t.cents * MOIS_FACTURES }));

const PLANS = [
  // Au mois seulement : aucun prix annuel pour Essentiel.
  {
    nodeosId: "plan_essentiel",
    envVar: "STRIPE_PRICE_ESSENTIEL",
    name: "NØDE OS — Essentiel",
    description: "Conversation IA et CRM, jusqu'à deux personnes. Par entreprise et par mois.",
    tranches: GRILLE_ESSENTIEL,
    recurring: true,
  },
  {
    nodeosId: "plan_starter",
    envVar: "STRIPE_PRICE_STARTER",
    name: "NØDE OS — Starter",
    description: "Conversation IA, CRM, ERP, planning et sessions. Par utilisateur et par mois, prix dégressifs.",
    tranches: GRILLE_STARTER,
    recurring: true,
  },
  {
    nodeosId: "plan_pro_business",
    envVar: "STRIPE_PRICE_PRO_BUSINESS",
    name: "NØDE OS — Pro Business",
    description: "Tout le Starter, plus les modules avancés. Par utilisateur et par mois, prix dégressifs.",
    tranches: GRILLE_PRO_BUSINESS,
    recurring: true,
  },
  // ── Les prix ANNUELS : dix mois payés, douze utilisés ─────────────────────
  //
  // Ils vivent sur le MÊME produit Stripe que leur équivalent mensuel : c'est
  // le même forfait, vendu à un autre rythme. Deux produits distincts
  // couperaient l'historique d'un client qui passe de l'un à l'autre, et
  // feraient apparaître « Starter » deux fois dans le tableau de bord Stripe.
  {
    nodeosId: "plan_starter_annuel",
    produitDe: "plan_starter",
    envVar: "STRIPE_PRICE_STARTER_ANNUEL",
    name: "NØDE OS — Starter",
    description: "Conversation IA, CRM, ERP, planning et sessions. Par utilisateur et par an, prix dégressifs, deux mois offerts.",
    tranches: annuelle(GRILLE_STARTER),
    recurring: true,
    interval: "year",
  },
  {
    nodeosId: "plan_pro_business_annuel",
    produitDe: "plan_pro_business",
    envVar: "STRIPE_PRICE_PRO_BUSINESS_ANNUEL",
    name: "NØDE OS — Pro Business",
    description: "Tout le Starter, plus les modules avancés. Par utilisateur et par an, prix dégressifs, deux mois offerts.",
    tranches: annuelle(GRILLE_PRO_BUSINESS),
    recurring: true,
    interval: "year",
  },
];

const PACKS = [
  { nodeosId: "pack_1k", envVar: "STRIPE_PRICE_PACK_1K", name: "NØDE OS — 1 000 crédits IA", unitAmount: 1000 },
  { nodeosId: "pack_4k", envVar: "STRIPE_PRICE_PACK_4K", name: "NØDE OS — 4 000 crédits IA", unitAmount: 3500 },
  { nodeosId: "pack_10k", envVar: "STRIPE_PRICE_PACK_10K", name: "NØDE OS — 10 000 crédits IA", unitAmount: 8000 },
  { nodeosId: "pack_30k", envVar: "STRIPE_PRICE_PACK_30K", name: "NØDE OS — 30 000 crédits IA", unitAmount: 20000 },
];

/**
 * NØDE IA dans NØDE CAD (24/10/2026) : un abonnement À PART de NØDE OS, payé
 * par un compte NØDE CAD. Le montant est relu dans `config/node-cad.ts`
 * (`IA_NODE_CAD.prixCentimes`) par `assertCatalogueMatchesConfig`.
 */
const NODE_CAD = [
  {
    nodeosId: "node_cad_ia",
    envVar: "STRIPE_PRICE_NODE_CAD_IA",
    name: "NØDE CAD — NØDE IA",
    description: "L'assistant IA intégré à NØDE CAD : plans, photos, tableaux, programmes CN. Par mois, sans engagement.",
    unitAmount: 2900,
    recurring: true,
  },
];

/** La grille dans `config/plans.ts` : du JSON strict entre ces deux marques. */
const GRILLE_DANS_PLANS = /\/\*GRILLE\*\/([\s\S]*?)\/\*FIN-GRILLE\*\//;

/**
 * Le catalogue ci-dessus dit-il la même chose que le code de l'application ?
 *
 * Sans cette vérification, une hausse de tarif dans `plans.ts` laisserait Stripe
 * sur l'ancien montant : l'application afficherait 39 €, le client en paierait
 * 29. On échoue franchement plutôt que de créer un prix faux.
 */
function assertCatalogueMatchesConfig() {
  const problems = [];

  const plansSrc = readFileSync(join(LAUNCHER, "src/config/plans.ts"), "utf8");
  // ── La grille, lue entre ses deux marques ─────────────────────────────────
  //
  // `config/plans.ts` porte les grilles en JSON STRICT entre `/*GRILLE*/` et
  // `/*FIN-GRILLE*/`. Plus de fenêtre de lecture « de id: jusqu'au prix » : un
  // commentaire posé au mauvais endroit en avait fait sortir le Starter le
  // 18/09/2026. `tests/annuel.test.mts` applique CETTE expression à plans.ts.
  const brut = GRILLE_DANS_PLANS.exec(plansSrc)?.[1];
  let grilles = null;
  try {
    grilles = brut ? JSON.parse(brut) : null;
  } catch {
    grilles = null;
  }
  if (!grilles) {
    problems.push("  Grille introuvable ou illisible entre /*GRILLE*/ et /*FIN-GRILLE*/ dans config/plans.ts.");
  }

  // Deux mois offerts : la remise annuelle est LUE dans `plans.ts`, pas
  // supposée. Le jour où elle y passerait à trois mois, ce script créerait un
  // prix annuel encore calculé sur dix — et le client paierait la différence
  // pendant un an sans que rien ne le signale.
  const moisOfferts = Number(
    /MOIS_OFFERTS_ANNUEL\s*=\s*(\d+)/.exec(plansSrc)?.[1] ?? NaN,
  );
  if (!Number.isInteger(moisOfferts) || moisOfferts < 0 || moisOfferts > 11) {
    problems.push("  MOIS_OFFERTS_ANNUEL introuvable ou aberrant dans config/plans.ts.");
  }
  if (12 - moisOfferts !== MOIS_FACTURES) {
    problems.push(`  MOIS_FACTURES vaut ${MOIS_FACTURES} ici, config/plans.ts dit ${12 - moisOfferts} mois facturés.`);
  }

  for (const plan of PLANS) {
    const annuel = plan.interval === "year";
    const key = plan.nodeosId.replace(/^plan_/, "").replace(/_annuel$/, "");
    const source = grilles?.[key];
    const attendu = source
      ? source.map((t) => ({ jusqua: t.jusqua, cents: annuel ? t.cents * (12 - moisOfferts) : t.cents }))
      : null;
    if (JSON.stringify(attendu) !== JSON.stringify(plan.tranches)) {
      problems.push(
        `  ${plan.envVar} : ce script dit ${JSON.stringify(plan.tranches)}, ` +
          `config/plans.ts dit ${JSON.stringify(attendu)}.`,
      );
    }
  }

  // ── Le premier mois d'Essentiel ───────────────────────────────────────────
  const premierMois = Number(/PREMIER_MOIS_ESSENTIEL_CENTS\s*=\s*(\d+)/.exec(plansSrc)?.[1] ?? NaN);
  if (premierMois !== PREMIER_MOIS_CENTS) {
    problems.push(`  Premier mois d'Essentiel : ce script dit ${PREMIER_MOIS_CENTS} centimes, config/plans.ts dit ${premierMois}.`);
  }
  const idRemise = /REMISE_PREMIER_MOIS\s*=\s*\{\s*id:\s*"([^"]+)"/.exec(plansSrc)?.[1];
  if (idRemise !== REMISE.id) {
    problems.push(`  Remise du premier mois : ce script dit « ${REMISE.id} », config/plans.ts dit « ${idRemise} ».`);
  }

  const packsSrc = readFileSync(join(LAUNCHER, "src/config/credit-packs.ts"), "utf8");
  const packEur = [...packsSrc.matchAll(/id:\s*"(pack_\w+)"[\s\S]{0,300}?priceEur:\s*([\d.]+)/g)]
    .reduce((acc, m) => {
      acc[m[1]] = Math.round(Number(m[2]) * 100);
      return acc;
    }, {});

  for (const pack of PACKS) {
    if (packEur[pack.nodeosId] !== pack.unitAmount) {
      problems.push(
        `  ${pack.envVar} : ce script dit ${pack.unitAmount} centimes, ` +
          `config/credit-packs.ts dit ${packEur[pack.nodeosId]}.`,
      );
    }
  }

  // NØDE IA dans NØDE CAD : le prix affiché par /cad.
  const nodeCadSrc = readFileSync(join(LAUNCHER, "src/config/node-cad.ts"), "utf8");
  const prixNodeCad = Number(/prixCentimes:\s*(\d+)/.exec(nodeCadSrc)?.[1]);
  for (const spec of NODE_CAD) {
    if (prixNodeCad !== spec.unitAmount) {
      problems.push(
        `  ${spec.envVar} : ${spec.unitAmount} centimes ici, ${prixNodeCad || "illisible"} dans config/node-cad.ts (IA_NODE_CAD.prixCentimes).`,
      );
    }
  }

  if (problems.length > 0) {
    console.error(
      "\n✘ Le catalogue de ce script et la configuration de l'application divergent :\n" +
        problems.join("\n") +
        "\n\nAligner les deux AVANT de créer quoi que ce soit chez Stripe.\n",
    );
    process.exit(1);
  }
}

/** Produit existant portant ce `nodeos_id`, ou création. */
async function ensureProduct(stripe, spec) {
  // ── `produitDe` : se rattacher au produit d'un autre, au lieu d'en créer un ──
  //
  // Le prix ANNUEL d'un forfait n'est pas un autre produit : c'est le même,
  // vendu à un autre rythme. Créer « NØDE OS — Starter » une seconde fois
  // couperait l'historique d'un client qui passe du mensuel à l'annuel, et
  // ferait apparaître le forfait en double dans le tableau de bord Stripe.
  const cible = spec.produitDe ?? spec.nodeosId;

  const found = await stripe.products.search({
    query: `metadata['nodeos_id']:'${cible}'`,
    limit: 1,
  });
  if (found.data.length > 0) return { product: found.data[0], created: false };

  if (spec.produitDe) {
    // Le produit mensuel est créé plus tôt dans la boucle : ne pas le trouver
    // signale un catalogue mal ordonné, pas un produit à créer.
    throw new Error(
      `produit « ${spec.produitDe} » introuvable pour ${spec.envVar} : ` +
        "le prix mensuel doit être déclaré avant son prix annuel.",
    );
  }

  const product = await stripe.products.create({
    name: spec.name,
    description: spec.description,
    metadata: { nodeos_id: spec.nodeosId },
  });
  return { product, created: true };
}

/** Deux grilles identiques : même nombre de tranches, mêmes bornes, mêmes montants, aucun forfait par tranche. */
function memesTranches(tiersStripe, tranches) {
  if (!Array.isArray(tiersStripe) || tiersStripe.length !== tranches.length) return false;
  return tranches.every((t, i) => {
    const s = tiersStripe[i];
    return (s.up_to ?? null) === t.jusqua && s.unit_amount === t.cents && !s.flat_amount;
  });
}

/** Prix actif de même grille (ou même montant), devise et périodicité, ou création. */
async function ensurePrice(stripe, product, spec) {
  // `expand` : sans lui, Stripe ne rend pas les tranches d'un prix « tiered ».
  const existing = await stripe.prices.list({
    product: product.id,
    active: true,
    limit: 100,
    expand: ["data.tiers"],
  });

  // `interval` par défaut au mois : les prix mensuels du catalogue ne le
  // portent pas, et changer leur déclaration ferait recréer des prix qui
  // existent déjà en production.
  const interval = spec.interval ?? "month";

  const match = existing.data.find((p) => {
    if (p.currency !== "eur") return false;
    if (spec.recurring && p.recurring?.interval !== interval) return false;
    if (!spec.recurring && p.recurring !== null) return false;
    if (spec.tranches) {
      return p.billing_scheme === "tiered" && p.tiers_mode === "graduated" && memesTranches(p.tiers, spec.tranches);
    }
    return p.billing_scheme !== "tiered" && p.unit_amount === spec.unitAmount;
  });
  if (match) return { price: match, created: false };

  const price = await stripe.prices.create({
    product: product.id,
    currency: "eur",
    ...(spec.tranches
      ? {
          billing_scheme: "tiered",
          tiers_mode: "graduated",
          // La dernière tranche est sans limite : Stripe l'écrit « inf ».
          tiers: spec.tranches.map((t) => ({ up_to: t.jusqua ?? "inf", unit_amount: t.cents })),
        }
      : { unit_amount: spec.unitAmount }),
    ...(spec.recurring ? { recurring: { interval, usage_type: "licensed" } } : {}),
    metadata: { nodeos_id: spec.nodeosId },
  });
  return { price, created: true };
}

/**
 * La remise du premier mois : réutilisée si elle existe et dit la même chose,
 * créée sinon. Une remise Stripe ne se modifie pas : une remise existante qui
 * diverge ARRÊTE le script — elle se supprime à la main, dans le tableau de
 * bord, avant de relancer.
 */
async function ensureRemise(stripe) {
  try {
    const existante = await stripe.coupons.retrieve(REMISE.id);
    const conforme =
      existante.valid &&
      existante.amount_off === REMISE.amountOff &&
      existante.currency === "eur" &&
      existante.duration === "once" &&
      !existante.percent_off;
    if (!conforme) {
      throw new Error(
        `la remise « ${REMISE.id} » existe chez Stripe mais ne dit pas ${REMISE.amountOff} centimes, une fois. ` +
          "La supprimer dans le tableau de bord de Stripe, puis relancer.",
      );
    }
    return { remise: existante, created: false };
  } catch (err) {
    if (err?.code !== "resource_missing") throw err;
  }
  const remise = await stripe.coupons.create({
    id: REMISE.id,
    name: REMISE.name,
    amount_off: REMISE.amountOff,
    currency: "eur",
    duration: "once",
  });
  return { remise, created: true };
}

/** « 39 € · 33 € (2-4) · 28 € (5-9) · 24 € (10+) » : une grille lisible au terminal. */
function grilleLisible(tranches) {
  let de = 1;
  return tranches
    .map((t) => {
      const montant = (t.cents / 100).toFixed(2).replace(".", ",");
      const bornes = t.jusqua === null ? `${de}+` : de === t.jusqua ? `${de}` : `${de}-${t.jusqua}`;
      de = (t.jusqua ?? de) + 1;
      return `${montant} € (${bornes})`;
    })
    .join(" · ");
}

async function main() {
  loadDotEnv();

  const live = process.argv.includes("--live");
  const iSeul = process.argv.indexOf("--seulement");
  const seulement = iSeul >= 0 ? process.argv[iSeul + 1] : null;
  const catalogue = [...PLANS, ...PACKS, ...NODE_CAD];
  if (seulement && !catalogue.some((s) => s.nodeosId === seulement)) {
    console.error(`\n✘ --seulement ${seulement} : aucun produit de ce nom dans le catalogue.\n`);
    process.exit(1);
  }
  const key = process.env.STRIPE_SECRET_KEY;

  if (!key) {
    console.error(
      "\n✘ STRIPE_SECRET_KEY absente du .env.\n\n" +
        "  1. Copiez la clé secrète de TEST depuis\n" +
        "     https://dashboard.stripe.com/test/apikeys\n" +
        "  2. Collez-la dans le .env à la racine du projet :\n" +
        "       STRIPE_SECRET_KEY=sk_test_…\n" +
        "  3. Relancez :  node launcher/scripts/stripe-setup.mjs\n\n" +
        "  Ne la tapez PAS au terminal : elle resterait dans l'historique shell.\n",
    );
    process.exit(1);
  }

  if (key.startsWith("sk_live_") && !live) {
    console.error(
      "\n✘ Clé LIVE détectée sans --live.\n\n" +
        "  Ce script créerait un catalogue en production, facturable à de vrais\n" +
        "  clients. Si c'est bien l'intention, relancer avec --live.\n",
    );
    process.exit(1);
  }

  assertCatalogueMatchesConfig();

  const stripe = new Stripe(key);
  const mode = key.startsWith("sk_live_") ? "PRODUCTION" : "test";
  console.log(`\n  Mode ${mode} — catalogue conforme à la configuration.\n`);

  const envLines = [];

  for (const spec of catalogue.filter((s) => !seulement || s.nodeosId === seulement)) {
    const { product, created: productCreated } = await ensureProduct(stripe, spec);
    const { price, created: priceCreated } = await ensurePrice(stripe, product, spec);

    const mark = priceCreated ? "créé  " : "réutilisé";
    const detail = spec.tranches
      ? `${grilleLisible(spec.tranches)} ${spec.interval === "year" ? "par an" : "par mois"}${spec.nodeosId === "plan_essentiel" ? " (pour l'entreprise)" : " et par siège"}`
      : `${(spec.unitAmount / 100).toFixed(2).replace(".", ",")} €`;
    console.log(
      `  ${mark}  ${spec.envVar.padEnd(32)} ${detail}` +
        (productCreated ? "   (produit créé)" : ""),
    );

    envLines.push(`${spec.envVar}=${price.id}`);
  }

  const { created: remiseCreee } = seulement ? { created: false } : await ensureRemise(stripe);
  if (!seulement) console.log(
    `  ${remiseCreee ? "créé  " : "réutilisé"}  ${"remise " + REMISE.id}`.padEnd(45) +
      ` ${(REMISE.amountOff / 100).toFixed(2).replace(".", ",")} € de moins, une fois (premier mois d'Essentiel)`,
  );

  console.log(
    "\n─── À recopier dans votre .env ───────────────────────────────────────\n",
  );
  console.log(envLines.join("\n"));
  console.log(
    "\n──────────────────────────────────────────────────────────────────────\n" +
      "  Il reste le webhook : voir la marche à suivre dans le message.\n",
  );
}

main().catch((err) => {
  console.error("\n✘ Échec :", err?.message ?? err, "\n");
  process.exit(1);
});
