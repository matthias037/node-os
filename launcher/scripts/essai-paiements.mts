/**
 * Essai du chemin de paiement Stripe contre une VRAIE base, hors session.
 *
 * `npm test` épingle le code. Il ne voit pas ce que la vraie route du webhook
 * FAIT d'un événement : ce qu'elle écrit, ce qu'elle laisse à reprendre, et ce
 * qui se passe quand Stripe renvoie.
 *
 * Ici chaque événement est signé comme Stripe signe — le vrai contrôle de
 * signature tourne —, remis à la vraie route (`api/stripe/webhook`), puis relu
 * dans la base, sous les vrais rôles.
 *
 * Ce que l'essai tient, soit les trois défauts fermés le 12/10/2026 :
 *
 *   1. une recharge garde le client Stripe sur l'entreprise, sans jamais
 *      remplacer celui qu'elle a déjà ;
 *   2. un événement appliqué est marqué traité : renvoyé, il ne refait rien —
 *      aucun reçu ne repart, aucune rétrogradation ne rejoue ;
 *   3. des crédits ne sont livrés que payés, et une fois par session de
 *      paiement — même quand deux événements sont traités en même temps.
 *
 * Et ce que ces trois corrections ont entraîné :
 *
 *   • une facture n'agit que si elle vient d'un abonnement — dans les deux
 *     formes que Stripe lui a données —, et ce qui ne se lit pas n'applique
 *     rien ;
 *   • seul l'abonnement que l'entreprise a aujourd'hui peut lui retirer son
 *     forfait ou ouvrir un délai de grâce.
 *
 * Et les trois défauts fermés le 13/10/2026 :
 *
 *   4. un abonnement en retard de paiement ne retire rien : le délai de grâce
 *      décide, et lui seul ;
 *   5. la caisse n'ouvre jamais un second abonnement à une entreprise qui en a
 *      un vivant chez Stripe — elle est éprouvée ICI, par sa vraie route, avec
 *      une session doublée ;
 *   6. les crédits compris sont remis à plein une fois par période de
 *      facturation, pas à chaque événement.
 *
 * ⚠️  AUCUN appel ne sort de la machine, et Stripe n'est joint nulle part : la
 *     lecture d'un abonnement est un double, les e-mails sont captés, et tout
 *     autre appel réseau fait échouer l'essai. Ce que Stripe envoie VRAIMENT
 *     n'est donc pas éprouvé ici — seulement ce que la route fait des
 *     événements tels que sa documentation les décrit.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=paiements ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import * as modulesDeNode from "node:module";
import { Client } from "pg";

import { NextRequest } from "next/server";

// ── Ce que la route lit de son environnement, posé AVANT de la charger ──────
//
// Rien de tout cela n'est un secret : la clé n'ouvre aucun compte, et le
// garde-fou plus bas interdit de toute façon le moindre appel.
const SECRET = "whsec_" + "essai-local";
process.env.STRIPE_SECRET_KEY = "sk_test_" + "essai-local-aucun-appel";
process.env.STRIPE_WEBHOOK_SECRET = SECRET;
process.env.STRIPE_PRICE_STARTER = "price_essaiStarter";
process.env.STRIPE_PRICE_PRO_BUSINESS = "price_essaiPro";
delete process.env.STRIPE_PRICE_STARTER_ANNUEL;
delete process.env.STRIPE_PRICE_ESSENTIEL;
delete process.env.STRIPE_PRICE_PRO_BUSINESS_ANNUEL;
// Les e-mails partent par « Resend », c'est-à-dire par `fetch` : capté plus bas.
process.env.MAIL_TRANSPORT = "resend";
process.env.RESEND_API_KEY = "essai";
process.env.MAIL_FROM = "essai@exemple.fr";
// La caisse refuse une clé d'essai sur une adresse publique — à raison. L'essai
// n'est pas un déploiement : il le dit, plutôt que de contourner ce refus.
process.env.NODE_OS_PUBLIC_URL = "http://localhost:3000";

// ── La session de la caisse : doublée, et pour sa seule route ───────────────
//
// `api/stripe/checkout` exige un Dirigeant connecté ; hors de Next, aucune
// session ne se lit. Ce crochet remplace `requireManager` pour CETTE route
// seulement — le reste du code garde la vraie garde — et rend la personne que
// l'essai désigne. Sans personne désignée, il refuse : comme la vraie.
const DOUBLE_DE_SESSION =
  "data:text/javascript," +
  encodeURIComponent(
    `export async function requireManager() {
       const session = globalThis.__dirigeantDeLEssai;
       return session
         ? { ok: true, session }
         : { ok: false, response: new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }) };
     }`,
  );
// `registerHooks` existe dans le Node qui lance l'essai, pas encore dans les types installés.
type Resolution = { url: string; shortCircuit?: boolean };
type Crochets = { resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resolution): Resolution };
(modulesDeNode as unknown as { registerHooks(crochets: Crochets): void }).registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/auth/session" && context.parentURL?.endsWith("/api/stripe/checkout/route.ts")) {
      return { url: DOUBLE_DE_SESSION, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const { POST: webhook } = await import("@/app/api/stripe/webhook/route");
const { POST: caisse } = await import("@/app/api/stripe/checkout/route");
const { stripe } = await import("@/lib/billing/stripe");
const { addCredits } = await import("@/lib/credits/credits-service");
const { planOf, tranchesPourPeriodicite } = await import("@/config/plans");

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant : lancez cet essai par ops/essai-connecteurs.sh.`);
  return valeur;
}

// ── Rien ne sort de la machine ───────────────────────────────────────────────
//
// Le client Stripe parle par `https`, les e-mails par `fetch`. Les deux sont
// fermés : un appel oublié par un double ferait échouer l'essai au lieu de
// partir chez Stripe avec une fausse clé.
let appelsInterdits = 0;
const interdire = (quoi: string) =>
  (() => {
    appelsInterdits += 1;
    throw new Error(`Appel réseau interdit dans cet essai (${quoi}).`);
  }) as never;
https.request = interdire("https");
https.get = interdire("https");
http.request = interdire("http");
http.get = interdire("http");

/** Les e-mails que la route aurait expédiés. */
const courriers: { a: string; objet: string; texte: string }[] = [];
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url) !== "https://api.resend.com/emails") {
    appelsInterdits += 1;
    throw new Error(`Appel réseau interdit dans cet essai (${String(url)}).`);
  }
  const corps = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text?: string };
  courriers.push({ a: corps.to[0], objet: corps.subject, texte: corps.text ?? "" });
  return new Response(JSON.stringify({ id: "essai" }), { status: 200 });
}) as typeof fetch;

const MARQUE = `essai-paiements-${randomUUID().slice(0, 8)}`;

// ── Le double de Stripe : la lecture d'un abonnement, et ce que la caisse écrit ──
const abonnements = new Map<string, unknown>();
/** Ce que Stripe répondrait à la place d'un abonnement : une panne, ou « il n'existe pas ». */
const pannesDeLecture = new Map<string, unknown>();
let lecturesStripe = 0;
const client = stripe();
client.subscriptions.retrieve = (async (id: string) => {
  lecturesStripe += 1;
  if (pannesDeLecture.has(id)) throw pannesDeLecture.get(id);
  const connu = abonnements.get(id);
  if (!connu) throw new Error(`Le double de Stripe ne connaît pas l'abonnement ${id}.`);
  return connu;
}) as never;

/** Ce que la caisse a demandé à Stripe d'ÉCRIRE : une modification, ou un paiement ouvert. */
const modifications: { id: string; prix: unknown; quantite: unknown }[] = [];
const paiementsOuverts: { client: unknown; adresse: unknown; prix: unknown; quantite: unknown }[] = [];
let modificationRefusee: unknown = null;
client.subscriptions.update = (async (id: string, o: { items?: { price?: unknown; quantity?: unknown }[] }) => {
  if (modificationRefusee) throw modificationRefusee;
  modifications.push({ id, prix: o.items?.[0]?.price, quantite: o.items?.[0]?.quantity });
  return { id };
}) as never;
client.checkout.sessions.create = (async (o: {
  customer?: unknown;
  customer_email?: unknown;
  line_items?: { price?: unknown; quantity?: unknown }[];
}) => {
  paiementsOuverts.push({ client: o.customer, adresse: o.customer_email, prix: o.line_items?.[0]?.price, quantite: o.line_items?.[0]?.quantity });
  return { id: `cs_test_${MARQUE}_caisse_${paiementsOuverts.length}`, url: "https://checkout.stripe.com/c/pay/essai", customer: o.customer ?? null };
}) as never;
// Le prix que la caisse relit avant d'ouvrir : conforme à la grille que la page affiche.
client.prices.retrieve = (async (id: string) => {
  const plan = id === "price_essaiPro" ? "pro_business" : "starter";
  return {
    id,
    active: true,
    currency: "eur",
    recurring: { interval: "month" },
    billing_scheme: "tiered",
    tiers_mode: "graduated",
    tiers: (tranchesPourPeriodicite(plan, "month") ?? []).map((t) => ({ up_to: t.jusqua, unit_amount: t.cents, flat_amount: null })),
  };
}) as never;

// ── Le journal de la route : gardé, montré seulement si l'essai échoue ──────
const journal: string[] = [];
for (const niveau of ["info", "warn", "error"] as const) {
  console[niveau] = (...lignes: unknown[]) => {
    journal.push(`${niveau} ${lignes.map(String).join(" ")}`);
  };
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });

const maintenant = () => Math.floor(Date.now() / 1000);
const HIER = new Date(Date.now() - 86_400_000);

// ── Les entreprises de l'essai ───────────────────────────────────────────────

interface Entreprise {
  id: string;
  marie: string;
  email: string;
  /** L'identifiant de client que Stripe lui donnerait. */
  client: string;
}

const entreprises: string[] = [];

/**
 * Une entreprise neuve, avec sa Dirigeante. Sans client Stripe, sauf demande.
 * Sans `gratuit_garanti`, sauf demande : c'est le cas de toute entreprise
 * inscrite depuis le 16/10/2026 (migration 083).
 */
async function entreprise(
  o: { plan?: string; clientConnu?: boolean; abonnement?: string; impayeDepuis?: Date; gratuitGaranti?: boolean } = {},
): Promise<Entreprise> {
  const id = randomUUID();
  const court = id.slice(0, 8);
  const e: Entreprise = {
    id,
    marie: randomUUID(),
    email: `marie-${court}@${MARQUE}.example`,
    client: `cus_${MARQUE}_${court}`,
  };
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site, stripe_customer_id, stripe_subscription_id, past_due_since, gratuit_garanti)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      `Essai ${court}`,
      o.plan ?? "freemium",
      `${MARQUE}-${court}.node-os.fr`,
      o.clientConnu ? e.client : null,
      o.abonnement ?? null,
      o.impayeDepuis ?? null,
      o.gratuitGaranti ?? false,
    ],
  );
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES ($1, $2, $3, 'Marie Durand', 'manager')`,
    [e.marie, id, e.email],
  );
  entreprises.push(id);
  return e;
}

// ── Ce qu'on relit dans la base ──────────────────────────────────────────────

const etat = async (tenant: string) =>
  (
    await racine.query(
      `SELECT plan, credits_pool_balance AS solde, credits_achetes AS achetes,
              stripe_customer_id AS client, stripe_subscription_id AS abonnement, past_due_since AS impaye
         FROM tenants WHERE id = $1`,
      [tenant],
    )
  ).rows[0] as {
    plan: string;
    solde: number;
    achetes: number;
    client: string | null;
    abonnement: string | null;
    impaye: Date | null;
  };

/** Les lignes de crédits des recharges — pas celles d'un forfait. */
const recharges = async (tenant: string) =>
  (
    await racine.query(
      `SELECT ref, delta, user_id FROM credit_transactions
        WHERE tenant_id = $1 AND reason LIKE 'Achat recharge Stripe%' ORDER BY created_at, ref`,
      [tenant],
    )
  ).rows as { ref: string; delta: number; user_id: string | null }[];

const ventes = async (tenant: string) =>
  (
    await racine.query(
      `SELECT pack, credits, montant_ht_cents AS ht, montant_ttc_cents AS ttc, devise, origine, ref, le
         FROM ventes_recharges WHERE tenant_id = $1 ORDER BY le, ref`,
      [tenant],
    )
  ).rows as { pack: string; credits: number; ht: number; ttc: number; devise: string; origine: string; ref: string; le: Date }[];

/** Ce que la base garde d'un événement reçu. */
const suivi = async (evenement: string) =>
  ((await racine.query(`SELECT status, tenant_id, attempts FROM stripe_events WHERE event_id = $1`, [evenement])).rows[0] ??
    null) as { status: string; tenant_id: string | null; attempts: number } | null;

// ── Les événements, tels que la documentation de Stripe les décrit ──────────

let numero = 0;
const suivant = () => (numero += 1);

interface Evenement {
  id: string;
  type: string;
  created: number;
  [cle: string]: unknown;
}

function evenement(type: string, objet: Record<string, unknown>, o: { id?: string; created?: number } = {}): Evenement {
  return {
    id: o.id ?? `evt_${MARQUE}_${suivant()}`,
    object: "event",
    api_version: "2026-07-29.dahlia",
    created: o.created ?? maintenant(),
    livemode: false,
    type,
    data: { object: objet },
  };
}

/** Remet un événement à la vraie route, signé comme Stripe signe. */
async function recevoir(ev: Evenement, signature?: string): Promise<{ statut: number; corps: Record<string, unknown> }> {
  const charge = JSON.stringify(ev);
  const entete = signature ?? client.webhooks.generateTestHeaderString({ payload: charge, secret: SECRET });
  const reponse = await webhook(
    new NextRequest("https://node-os.fr/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": entete, "x-forwarded-for": "198.51.100.7" },
      body: charge,
    }),
  );
  return { statut: reponse.status, corps: (await reponse.json()) as Record<string, unknown> };
}

/** La session de paiement d'une recharge, payée par carte sauf demande. */
function sessionDeRecharge(
  e: Entreprise,
  o: { statut?: string; total?: number; client?: string; pack?: string; credits?: string; sansReference?: boolean } = {},
): Record<string, unknown> & { id: string } {
  return {
    id: `cs_test_${MARQUE}_${suivant()}`,
    object: "checkout.session",
    mode: "payment",
    client_reference_id: o.sansReference ? null : e.id,
    customer: o.client ?? e.client,
    payment_status: o.statut ?? "paid",
    amount_total: o.total ?? 1000,
    currency: "eur",
    total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    subscription: null,
    metadata: {
      type: "credit_pack",
      tenantId: e.id,
      userId: e.marie,
      packId: o.pack ?? "pack_1k",
      credits: o.credits ?? "1000",
    },
  };
}

/** Une facture : celle d'un abonnement, ou — sans parent — celle d'une recharge. */
function facture(clientStripe: string, abonnement: string | null, raison?: string): Record<string, unknown> {
  return {
    id: `in_${MARQUE}_${suivant()}`,
    object: "invoice",
    customer: clientStripe,
    billing_reason: raison ?? (abonnement ? "subscription_cycle" : "manual"),
    parent: abonnement
      ? { type: "subscription_details", quote_details: null, subscription_details: { subscription: abonnement, metadata: {} } }
      : null,
  };
}

/**
 * La même facture dans la forme d'AVANT la version `2025-03-31.basil` de
 * l'API : pas de `parent`, et `subscription` à la racine — nul hors abonnement.
 */
function factureAncienne(clientStripe: string, abonnement: string | null, raison?: string): Record<string, unknown> {
  return {
    id: `in_${MARQUE}_${suivant()}`,
    object: "invoice",
    customer: clientStripe,
    billing_reason: raison ?? (abonnement ? "subscription_cycle" : "manual"),
    subscription: abonnement,
  };
}

/**
 * Une facture qui ne dit pas d'où elle vient : ni `parent`, ni `subscription`.
 * `muette` : elle ne dit pas non plus pourquoi elle a été émise.
 */
function factureIllisible(clientStripe: string, o: { muette?: boolean } = {}): Record<string, unknown> {
  return {
    id: `in_${MARQUE}_${suivant()}`,
    object: "invoice",
    customer: clientStripe,
    ...(o.muette ? {} : { billing_reason: "subscription_cycle" }),
  };
}

const DEBUT_DE_PERIODE = maintenant() - 86_400;
const FIN_DE_PERIODE = DEBUT_DE_PERIODE + 30 * 86_400;

/** Un abonnement Starter actif, sauf demande. `suffixe` : un SECOND abonnement du même client. */
function abonnement(
  e: Entreprise,
  o: { statut?: string; prix?: string; suffixe?: string; debut?: number | null; echeance?: unknown } = {},
): Record<string, unknown> & { id: string } {
  const id = `sub_${MARQUE}_${e.id.slice(0, 8)}${o.suffixe ? `_${o.suffixe}` : ""}`;
  return {
    id,
    object: "subscription",
    customer: e.client,
    status: o.statut ?? "active",
    latest_invoice: o.echeance ?? null,
    items: {
      data: [
        {
          id: `si_${id}`,
          quantity: 1,
          // `debut: null` : un abonnement dont la période ne se lit pas.
          ...(o.debut === null ? {} : { current_period_start: o.debut ?? DEBUT_DE_PERIODE }),
          current_period_end: FIN_DE_PERIODE,
          price: { id: o.prix ?? "price_essaiStarter", metadata: {}, recurring: { interval: "month" } },
        },
      ],
    },
  };
}

/** Une entreprise abonnée au Starter, connue de Stripe, et son abonnement chez le double. */
async function abonnee(
  o: { impayeDepuis?: Date; statut?: string; prix?: string; debut?: number | null; echeance?: unknown; gratuitGaranti?: boolean } = {},
): Promise<{ e: Entreprise; a: Record<string, unknown> & { id: string } }> {
  const e = await entreprise({ plan: "starter", clientConnu: true, impayeDepuis: o.impayeDepuis, gratuitGaranti: o.gratuitGaranti });
  const a = abonnement(e, { statut: o.statut, prix: o.prix, debut: o.debut, echeance: o.echeance });
  await racine.query("UPDATE tenants SET stripe_subscription_id = $2 WHERE id = $1", [e.id, a.id]);
  abonnements.set(a.id, a);
  return { e, a };
}

/** Les pleins de forfait écrits au journal des crédits — pas les recharges. */
const pleins = async (tenant: string) =>
  (
    await racine.query(
      `SELECT ref, delta FROM credit_transactions
        WHERE tenant_id = $1 AND reason LIKE 'stripe:%' ORDER BY created_at, ref`,
      [tenant],
    )
  ).rows as { ref: string; delta: number }[];

/** L'entreprise a dépensé : son solde tombe à ce montant, sans passer par un assistant. */
const depenserJusqua = (tenant: string, solde: number) =>
  racine.query("UPDATE tenants SET credits_pool_balance = $2 WHERE id = $1", [tenant, solde]);

/** La Dirigeante clique sur un forfait : la vraie route de la caisse, avec sa session. */
async function cliquer(e: Entreprise, plan: string): Promise<{ statut: number; corps: Record<string, unknown> }> {
  (globalThis as { __dirigeantDeLEssai?: unknown }).__dirigeantDeLEssai = { tenantId: e.id, email: e.email, isManager: true };
  try {
    const reponse = await caisse(
      new NextRequest("https://node-os.fr/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, interval: "month" }),
      }),
    );
    return { statut: reponse.status, corps: (await reponse.json()) as Record<string, unknown> };
  } finally {
    delete (globalThis as { __dirigeantDeLEssai?: unknown }).__dirigeantDeLEssai;
  }
}

/** Attend qu'une condition lue dans la base soit vraie — ou échoue, plutôt que d'attendre toujours. */
async function attendre(condition: () => Promise<boolean>, quoi: string): Promise<void> {
  const limite = Date.now() + 10_000;
  while (!(await condition())) {
    if (Date.now() > limite) throw new Error(`Jamais arrivé en 10 s : ${quoi}.`);
    await new Promise((suite) => setTimeout(suite, 25));
  }
}

async function main(): Promise<void> {
  await racine.connect();

  try {
    // ════════════════════════════════════════════════════════════════════════
    // 1. Une recharge réglée par carte
    // ════════════════════════════════════════════════════════════════════════
    const atelier = await entreprise();
    const premiere = sessionDeRecharge(atelier);
    // L'instant du PAIEMENT, une heure avant son traitement : une vente datée
    // de son écriture ne passerait pas par coïncidence.
    const paiement = evenement("checkout.session.completed", premiere, { created: maintenant() - 3600 });

    await verifier("une recharge réglée : les crédits, la vente lue sur le paiement, et le client Stripe gardé sur l'entreprise", async () => {
      assert.deepEqual(await recevoir(paiement), { statut: 200, corps: { received: true } });
      const apres = await etat(atelier.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes }, { solde: 1200, achetes: 1000 });
      assert.deepEqual(await recharges(atelier.id), [{ ref: `stripe_session:${premiere.id}`, delta: 1000, user_id: atelier.marie }]);
      const [vente, ...autres] = await ventes(atelier.id);
      assert.equal(autres.length, 0);
      assert.deepEqual(
        { pack: vente.pack, credits: vente.credits, ht: vente.ht, ttc: vente.ttc, devise: vente.devise, origine: vente.origine, ref: vente.ref },
        { pack: "pack_1k", credits: 1000, ht: 1000, ttc: 1000, devise: "eur", origine: "stripe", ref: `stripe_session:${premiere.id}` },
      );
      assert.equal(vente.le.getTime(), paiement.created * 1000, "la vente porte l'instant du paiement");
      // ⚠️  Le défaut : aucune entreprise ne portait d'identifiant client.
      assert.equal(apres.client, atelier.client);
      const { rows } = await racine.query("SELECT tenant_id FROM stripe_customer_lookup WHERE stripe_customer_id = $1", [atelier.client]);
      assert.deepEqual(rows, [{ tenant_id: atelier.id }], "et les événements suivants retrouvent l'entreprise par lui");
      assert.deepEqual(await suivi(paiement.id), { status: "done", tenant_id: atelier.id, attempts: 1 });
    });

    await verifier("Stripe renvoie le même événement : il est ignoré", async () => {
      assert.deepEqual(await recevoir(paiement), { statut: 200, corps: { received: true, duplicate: true } });
      assert.equal((await etat(atelier.id)).solde, 1200);
      assert.equal((await recharges(atelier.id)).length, 1);
      assert.equal((await ventes(atelier.id)).length, 1);
    });

    await verifier("⚠️  deux événements DISTINCTS pour la même session de paiement ne livrent qu'une fois", async () => {
      // Stripe prévient que cela arrive. La référence prise sur l'événement
      // livrait alors deux fois : celle-ci est prise sur la session.
      const doublon = evenement("checkout.session.completed", premiere);
      assert.notEqual(doublon.id, paiement.id);
      assert.equal((await recevoir(doublon)).statut, 200);
      const apres = await etat(atelier.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes }, { solde: 1200, achetes: 1000 });
      assert.equal((await recharges(atelier.id)).length, 1);
      assert.equal((await ventes(atelier.id)).length, 1);
      assert.equal((await suivi(doublon.id))?.status, "done", "traité : il n'y avait plus rien à livrer");
    });

    await verifier("⚠️  une recharge ne remplace JAMAIS le client Stripe déjà connu de l'entreprise", async () => {
      // Celui-là porte peut-être l'abonnement : le remplacer couperait
      // l'entreprise de ses renouvellements.
      const etranger = `cus_${MARQUE}_etranger`;
      const seconde = sessionDeRecharge(atelier, { client: etranger, pack: "pack_4k", credits: "4000", total: 3500 });
      assert.equal((await recevoir(evenement("checkout.session.completed", seconde))).statut, 200);
      const apres = await etat(atelier.id);
      assert.equal(apres.solde, 5200, "la recharge, elle, est bien livrée");
      assert.equal(apres.client, atelier.client);
      const { rowCount } = await racine.query("SELECT 1 FROM stripe_customer_lookup WHERE stripe_customer_id = $1", [etranger]);
      assert.equal(rowCount, 0);
      assert.deepEqual((await ventes(atelier.id)).map((v) => v.ht).sort((a, b) => a - b), [1000, 3500]);
    });

    // ════════════════════════════════════════════════════════════════════════
    // 2. Un moyen de paiement différé (prélèvement, virement)
    // ════════════════════════════════════════════════════════════════════════
    const menuiserie = await entreprise();
    const differee = sessionDeRecharge(menuiserie, { statut: "unpaid" });
    const finDeParcours = evenement("checkout.session.completed", differee, { created: maintenant() - 3 * 86_400 });

    await verifier("⚠️  paiement différé : à la fin du parcours, RIEN n'est livré — l'argent n'est pas acquis", async () => {
      assert.deepEqual(await recevoir(finDeParcours), { statut: 200, corps: { received: true } });
      const apres = await etat(menuiserie.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes, client: apres.client }, { solde: 200, achetes: 0, client: null });
      assert.deepEqual(await recharges(menuiserie.id), []);
      assert.deepEqual(await ventes(menuiserie.id), []);
      // Traité, et non « à reprendre » : c'est l'événement suivant qui conclura.
      assert.deepEqual(await suivi(finDeParcours.id), { status: "done", tenant_id: menuiserie.id, attempts: 1 });
    });

    const acquis = evenement("checkout.session.async_payment_succeeded", { ...differee, payment_status: "paid" }, { created: maintenant() - 3600 });

    await verifier("le paiement différé aboutit : les crédits sont livrés, la vente datée du jour où l'argent est acquis", async () => {
      assert.deepEqual(await recevoir(acquis), { statut: 200, corps: { received: true } });
      const apres = await etat(menuiserie.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes, client: apres.client }, { solde: 1200, achetes: 1000, client: menuiserie.client });
      assert.deepEqual(await recharges(menuiserie.id), [{ ref: `stripe_session:${differee.id}`, delta: 1000, user_id: menuiserie.marie }]);
      const [vente] = await ventes(menuiserie.id);
      assert.equal(vente.le.getTime(), acquis.created * 1000);
      assert.notEqual(vente.le.getTime(), finDeParcours.created * 1000);
      assert.equal((await suivi(acquis.id))?.status, "done");
    });

    await verifier("renvoyé, ou annoncé une seconde fois par un autre événement, il ne livre pas deux fois", async () => {
      assert.equal((await recevoir(acquis)).corps.duplicate, true);
      assert.equal((await recevoir(evenement("checkout.session.async_payment_succeeded", { ...differee, payment_status: "paid" }))).statut, 200);
      assert.equal((await etat(menuiserie.id)).solde, 1200);
      assert.equal((await recharges(menuiserie.id)).length, 1);
      assert.equal((await ventes(menuiserie.id)).length, 1);
    });

    await verifier("⚠️  un paiement différé qui ÉCHOUE ne livre rien, et les deux événements sont clos", async () => {
      const e = await entreprise();
      const session = sessionDeRecharge(e, { statut: "unpaid" });
      const debut = evenement("checkout.session.completed", session);
      const echec = evenement("checkout.session.async_payment_failed", session);
      assert.equal((await recevoir(debut)).statut, 200);
      assert.equal((await recevoir(echec)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes }, { solde: 200, achetes: 0 });
      assert.deepEqual(await recharges(e.id), []);
      assert.deepEqual(await ventes(e.id), []);
      assert.equal((await suivi(debut.id))?.status, "done");
      assert.equal((await suivi(echec.id))?.status, "done");
    });

    await verifier("dans le désordre — l'issue avant la fin du parcours — la recharge est livrée une fois", async () => {
      // Stripe ne garantit pas l'ordre de remise des événements.
      const e = await entreprise();
      const session = sessionDeRecharge(e, { statut: "unpaid" });
      assert.equal((await recevoir(evenement("checkout.session.async_payment_succeeded", { ...session, payment_status: "paid" }))).statut, 200);
      assert.equal((await etat(e.id)).solde, 1200);
      assert.equal((await recevoir(evenement("checkout.session.completed", session))).statut, 200);
      assert.equal((await etat(e.id)).solde, 1200);
      assert.equal((await recharges(e.id)).length, 1);
    });

    await verifier("un « paiement abouti » qui ne porte pas un paiement acquis ne livre rien, et reste à regarder", async () => {
      const e = await entreprise();
      const incoherent = evenement("checkout.session.async_payment_succeeded", sessionDeRecharge(e, { statut: "unpaid" }));
      const inconnu = evenement("checkout.session.completed", sessionDeRecharge(e, { statut: "etat_que_stripe_ajouterait" }));
      assert.equal((await recevoir(incoherent)).statut, 200);
      assert.equal((await recevoir(inconnu)).statut, 200);
      assert.equal((await etat(e.id)).solde, 200);
      assert.deepEqual(await recharges(e.id), []);
      assert.equal((await suivi(incoherent.id))?.status, "processing");
      assert.equal((await suivi(inconnu.id))?.status, "processing");
    });

    await verifier("une recharge où rien n'est à payer est livrée — et n'est pas une vente, quel que soit l'état annoncé", async () => {
      // La documentation de Stripe ne dit pas quel état porte une commande à
      // coût zéro : les deux sont tenus.
      for (const statut of ["no_payment_required", "paid"]) {
        const e = await entreprise();
        const offerte = evenement("checkout.session.completed", sessionDeRecharge(e, { statut, total: 0 }));
        assert.equal((await recevoir(offerte)).statut, 200, statut);
        assert.equal((await etat(e.id)).solde, 1200, statut);
        assert.deepEqual(await ventes(e.id), [], statut);
        assert.equal((await suivi(offerte.id))?.status, "done", statut);
      }
    });

    // ════════════════════════════════════════════════════════════════════════
    // 3. Ce qui ne doit pas être livré, ni livré deux fois
    // ════════════════════════════════════════════════════════════════════════
    await verifier("une recharge illisible ne livre rien, ne passe pas pour un abonnement, et reste à regarder", async () => {
      const e = await entreprise();
      const avant = journal.length;
      const illisible = evenement("checkout.session.completed", sessionDeRecharge(e, { credits: "beaucoup" }));
      const anonyme = evenement("checkout.session.completed", sessionDeRecharge(e, { sansReference: true }));
      assert.equal((await recevoir(illisible)).statut, 200);
      assert.equal((await recevoir(anonyme)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, solde: apres.solde }, { plan: "freemium", solde: 200 });
      assert.equal((await suivi(illisible.id))?.status, "processing");
      assert.deepEqual(await suivi(anonyme.id), { status: "processing", tenant_id: null, attempts: 1 });
      const ecrit = journal.slice(avant).join("\n");
      assert.match(ecrit, /sans nombre de crédits lisible/);
      // Elle retombait sur le cas des abonnements, sous un libellé trompeur.
      assert.doesNotMatch(ecrit, /forfait indéterminable/);
    });

    await verifier("⚠️  un achat livré par le code d'avant, puis rejoué, n'est pas livré une seconde fois", async () => {
      // Avant ce correctif la référence était celle de l'ÉVÉNEMENT. Un achat
      // resté « à reprendre » après ses crédits (la vente avait échoué) serait
      // livré de nouveau sous la référence de la session.
      const e = await entreprise();
      const ancien = `evt_${MARQUE}_ancien`;
      await racine.query(`INSERT INTO stripe_events (event_id, type, status, attempts) VALUES ($1, 'checkout.session.completed', 'processing', 1)`, [ancien]);
      await addCredits({ tenantId: e.id, userId: e.marie, amount: 1000, reason: "Achat recharge Stripe (pack_1k: +1 000 crédits)", ref: `stripe_event:${ancien}` });
      assert.equal((await etat(e.id)).solde, 1200);

      assert.deepEqual(await recevoir(evenement("checkout.session.completed", sessionDeRecharge(e), { id: ancien })), { statut: 200, corps: { received: true } });
      assert.equal((await etat(e.id)).solde, 1200, "pas 2 200");
      assert.deepEqual((await recharges(e.id)).map((l) => l.ref), [`stripe_event:${ancien}`]);
      // La vente manquante est écrite, sous la référence de ses crédits.
      assert.deepEqual((await ventes(e.id)).map((v) => v.ref), [`stripe_event:${ancien}`]);
      assert.deepEqual(await suivi(ancien), { status: "done", tenant_id: e.id, attempts: 2 });
    });

    await verifier("⚠️  deux événements du même paiement traités EN MÊME TEMPS : une seule livraison, et le perdant se reprend", async () => {
      const e = await entreprise();
      const session = sessionDeRecharge(e);
      const un = evenement("checkout.session.completed", session);
      const deux = evenement("checkout.session.completed", session);

      // La ligne de l'entreprise est tenue par une autre connexion. Les deux
      // traitements passent leurs lectures — « pas encore livré » pour l'un
      // comme pour l'autre —, puis attendent TOUS DEUX devant la même
      // écriture : c'est l'entrelacement que rien, dans le code, n'empêche.
      const verrou = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
      await verrou.connect();
      let enCours: Promise<{ statut: number; corps: Record<string, unknown> }[]>;
      try {
        await verrou.query("BEGIN");
        await verrou.query("SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE", [e.id]);
        enCours = Promise.all([recevoir(un), recevoir(deux)]);
        await attendre(async () => {
          const { rows } = await racine.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query LIKE 'UPDATE tenants%SET credits_pool_balance = credits_pool_balance + $2%'`,
          );
          return rows[0].n === 2;
        }, "les deux traitements arrêtés devant la ligne de l'entreprise");
      } finally {
        await verrou.query("ROLLBACK").catch(() => {});
        await verrou.end();
      }

      const [premier, second] = await enCours;
      assert.deepEqual([premier.statut, second.statut].sort(), [200, 500], "l'un livre, l'autre échoue");
      const [gagnant, perdant] = premier.statut === 200 ? [un, deux] : [deux, un];
      const apres = await etat(e.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes }, { solde: 1200, achetes: 1000 });
      assert.equal((await recharges(e.id)).length, 1);
      assert.equal((await ventes(e.id)).length, 1);
      assert.equal((await suivi(gagnant.id))?.status, "done");
      // Le perdant n'est pas clos : c'est l'index unique sur la référence qui
      // l'a arrêté, et la ligne le dit.
      const reste = (await racine.query("SELECT status, last_error FROM stripe_events WHERE event_id = $1", [perdant.id])).rows[0] as {
        status: string;
        last_error: string | null;
      };
      assert.equal(reste.status, "processing");
      assert.match(reste.last_error ?? "", /credit_transactions_ref_key/);

      // Stripe le renvoie de lui-même (une réponse 500) : il ne livre rien, et se clôt.
      assert.deepEqual(await recevoir(perdant), { statut: 200, corps: { received: true } });
      assert.equal((await etat(e.id)).solde, 1200);
      assert.equal((await recharges(e.id)).length, 1);
      assert.equal((await ventes(e.id)).length, 1);
      assert.deepEqual(await suivi(perdant.id), { status: "done", tenant_id: e.id, attempts: 2 });
    });

    // ════════════════════════════════════════════════════════════════════════
    // 4. Les factures — et le délai de grâce, qui est celui de l'abonnement
    // ════════════════════════════════════════════════════════════════════════
    const { e: plomberie, a: aboPlomberie } = await abonnee({ impayeDepuis: HIER });

    await verifier("⚠️  la facture d'une recharge n'arrête pas le compte à rebours d'un abonnement impayé", async () => {
      // Rattachée désormais au client Stripe de l'entreprise, elle arrive avec
      // une entreprise CONNUE : elle aurait effacé la date de l'impayé.
      const lectures = lecturesStripe;
      const envois = courriers.length;
      const recharge = evenement("invoice.paid", facture(plomberie.client, null));
      assert.deepEqual(await recevoir(recharge), { statut: 200, corps: { received: true } });
      assert.equal((await etat(plomberie.id)).impaye?.getTime(), HIER.getTime());
      assert.deepEqual(await suivi(recharge.id), { status: "done", tenant_id: plomberie.id, attempts: 1 });
      assert.equal(lecturesStripe, lectures, "aucun abonnement n'est relu pour elle");
      assert.equal(courriers.length, envois);
    });

    await verifier("une facture hors abonnement dont le client n'est pas encore connu est close, sans rien laisser à regarder", async () => {
      // Au premier achat, Stripe peut la remettre avant que le client soit gardé.
      const precoce = evenement("invoice.paid", facture(`cus_${MARQUE}_inconnu`, null));
      assert.equal((await recevoir(precoce)).statut, 200);
      assert.deepEqual(await suivi(precoce.id), { status: "done", tenant_id: null, attempts: 1 });
      const refusee = evenement("invoice.payment_failed", facture(`cus_${MARQUE}_inconnu`, null));
      assert.equal((await recevoir(refusee)).statut, 200);
      assert.deepEqual(await suivi(refusee.id), { status: "done", tenant_id: null, attempts: 1 });
    });

    const echeance = evenement("invoice.paid", facture(plomberie.client, aboPlomberie.id));

    await verifier("une échéance d'abonnement payée : la régularisation, le forfait, un reçu — et l'événement est clos", async () => {
      const envois = courriers.length;
      assert.deepEqual(await recevoir(echeance), { statut: 200, corps: { received: true } });
      const apres = await etat(plomberie.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye, solde: apres.solde }, { plan: "starter", impaye: null, solde: 3000 });
      assert.deepEqual(courriers.slice(envois).map((c) => c.a), [plomberie.email]);
      // ⚠️  Le défaut : la ligne restait `processing` pour toujours.
      assert.deepEqual(await suivi(echeance.id), { status: "done", tenant_id: plomberie.id, attempts: 1 });
    });

    await verifier("⚠️  renvoyée depuis Stripe, cette échéance ne refait rien : aucun reçu ne repart", async () => {
      const envois = courriers.length;
      const lectures = lecturesStripe;
      assert.deepEqual(await recevoir(echeance), { statut: 200, corps: { received: true, duplicate: true } });
      assert.equal(courriers.length, envois);
      assert.equal(lecturesStripe, lectures);
    });

    await verifier("⚠️  une échéance rendue dans la forme d'AVANT (`subscription` à la racine) renouvelle comme l'autre", async () => {
      // Le défaut relevé à la relecture : seule la forme actuelle était lue, et
      // toute échéance rendue dans l'ancienne aurait passé pour une recharge —
      // close, sans renouvellement.
      const { e, a } = await abonnee({ impayeDepuis: HIER });
      const envois = courriers.length;
      const ancienne = evenement("invoice.paid", factureAncienne(e.client, a.id));
      assert.deepEqual(await recevoir(ancienne), { statut: 200, corps: { received: true } });
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye, solde: apres.solde }, { plan: "starter", impaye: null, solde: 3000 });
      assert.deepEqual(courriers.slice(envois).map((c) => c.a), [e.email]);
      assert.deepEqual(await suivi(ancienne.id), { status: "done", tenant_id: e.id, attempts: 1 });

      // Refusée, dans cette forme aussi, elle ouvre le délai.
      const { e: autre, a: sonAbonnement } = await abonnee();
      assert.equal((await recevoir(evenement("invoice.payment_failed", factureAncienne(autre.client, sonAbonnement.id)))).statut, 200);
      assert.ok((await etat(autre.id)).impaye);
    });

    await verifier("dans cette forme aussi, la facture d'une recharge n'arrête ni n'ouvre aucun compte à rebours", async () => {
      const { e } = await abonnee({ impayeDepuis: HIER });
      const payee = evenement("invoice.paid", factureAncienne(e.client, null));
      assert.equal((await recevoir(payee)).statut, 200);
      assert.equal((await etat(e.id)).impaye?.getTime(), HIER.getTime());
      assert.deepEqual(await suivi(payee.id), { status: "done", tenant_id: e.id, attempts: 1 });

      const { e: aJour } = await abonnee();
      const refusee = evenement("invoice.payment_failed", factureAncienne(aJour.client, null));
      assert.equal((await recevoir(refusee)).statut, 200);
      assert.equal((await etat(aJour.id)).impaye, null);
      assert.deepEqual(await suivi(refusee.id), { status: "done", tenant_id: aJour.id, attempts: 1 });
    });

    await verifier("⚠️  une facture dont l'origine ne se lit pas n'applique RIEN et reste à reprendre — payée comme refusée", async () => {
      const { e } = await abonnee({ impayeDepuis: HIER });
      const { e: aJour } = await abonnee();
      const lectures = lecturesStripe;
      const envois = courriers.length;
      const avant = journal.length;
      // Ni `parent`, ni `subscription` : une forme que le code ne connaît pas.
      const payee = evenement("invoice.paid", factureIllisible(e.client));
      // « Pas de parent », et pourtant née d'un abonnement : elle se contredit.
      const contradictoire = evenement("invoice.paid", facture(e.client, null, "subscription_cycle"));
      // Rien du tout : ce qui ne prouve pas « hors abonnement » ne passe pas pour tel.
      const muette = evenement("invoice.paid", factureIllisible(e.client, { muette: true }));
      const refusee = evenement("invoice.payment_failed", factureIllisible(aJour.client));
      const toutes = [payee, contradictoire, muette, refusee];
      for (const ev of toutes) {
        assert.deepEqual(await recevoir(ev), { statut: 200, corps: { received: true } });
      }
      // L'impayé n'est pas soldé, aucun délai n'est ouvert, personne n'est prévenu.
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye?.getTime() }, { plan: "starter", impaye: HIER.getTime() });
      assert.equal((await etat(aJour.id)).impaye, null);
      assert.equal(lecturesStripe, lectures, "aucun abonnement n'est relu");
      assert.equal(courriers.length, envois);
      // ⚠️  Ni close — une échéance disparaîtrait sans bruit —, ni appliquée.
      for (const ev of toutes) {
        assert.deepEqual(await suivi(ev.id), { status: "processing", tenant_id: null, attempts: 1 });
      }
      assert.equal(journal.slice(avant).filter((ligne) => /^error .*origine ne se lit pas/.test(ligne)).length, toutes.length);
    });

    await verifier("un client Stripe sans entreprise connue : rien n'est appliqué, l'événement reste à reprendre — et se reprend", async () => {
      const e = await entreprise();
      const a = abonnement(e);
      abonnements.set(a.id, a);
      const changement = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(changement)).statut, 200);
      assert.equal((await etat(e.id)).plan, "freemium");
      assert.deepEqual(await suivi(changement.id), { status: "processing", tenant_id: null, attempts: 1 });

      // La cause corrigée — l'entreprise connaît son client —, le renvoi aboutit.
      await racine.query("UPDATE tenants SET stripe_customer_id = $2 WHERE id = $1", [e.id, e.client]);
      assert.deepEqual(await recevoir(changement), { statut: 200, corps: { received: true } });
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "starter", abonnement: a.id });
      assert.deepEqual(await suivi(changement.id), { status: "done", tenant_id: e.id, attempts: 2 });
      assert.equal((await recevoir(changement)).corps.duplicate, true);
    });

    await verifier("un prix que le catalogue ne reconnaît pas : le forfait n'est pas touché, l'événement reste à reprendre", async () => {
      const { e, a } = await abonnee({ prix: "price_dUnAutreProduit" });
      const changement = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(changement)).statut, 200);
      assert.equal((await etat(e.id)).plan, "starter");
      assert.equal((await suivi(changement.id))?.status, "processing");
    });

    await verifier("⚠️  un abonnement FINI rétrograde l'entreprise UNE fois : renvoyé, l'avis ne repart pas", async () => {
      // Un premier paiement jamais abouti, que Stripe déclare expiré : un état définitif.
      const { e, a } = await abonnee({ statut: "incomplete_expired", impayeDepuis: HIER });
      const envois = courriers.length;
      const changement = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(changement)).statut, 200);
      const apres = await etat(e.id);
      // Sans `gratuit_garanti` : sans forfait, pas en Freemium (16/10/2026).
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye }, { plan: "en_attente", abonnement: null, impaye: null });
      assert.equal(courriers.length, envois + 1);
      assert.deepEqual(await suivi(changement.id), { status: "done", tenant_id: e.id, attempts: 1 });

      assert.equal((await recevoir(changement)).corps.duplicate, true);
      assert.equal(courriers.length, envois + 1);
    });

    // ════════════════════════════════════════════════════════════════════════
    // 5. Un paiement d'abonnement qui échoue
    // ════════════════════════════════════════════════════════════════════════
    await verifier("un échec de paiement d'abonnement ouvre le délai, prévient une fois, et l'événement est clos", async () => {
      const { e, a } = await abonnee();
      const envois = courriers.length;
      const echec = evenement("invoice.payment_failed", facture(e.client, a.id));
      assert.equal((await recevoir(echec)).statut, 200);
      const ouvert = (await etat(e.id)).impaye;
      assert.ok(ouvert && Date.now() - ouvert.getTime() < 60_000);
      assert.deepEqual(courriers.slice(envois).map((c) => c.a), [e.email]);
      assert.deepEqual(await suivi(echec.id), { status: "done", tenant_id: e.id, attempts: 1 });

      // Renvoyé : ni second avis, ni délai repoussé.
      assert.equal((await recevoir(echec)).corps.duplicate, true);
      assert.equal(courriers.length, envois + 1);
      assert.equal((await etat(e.id)).impaye?.getTime(), ouvert.getTime());
    });

    await verifier("⚠️  une facture hors abonnement en échec n'ouvre aucun délai sur l'abonnement", async () => {
      // Sans quoi : trois jours plus tard, l'abonnement d'un client à jour
      // serait annulé.
      const { e } = await abonnee();
      const envois = courriers.length;
      const echec = evenement("invoice.payment_failed", facture(e.client, null));
      assert.equal((await recevoir(echec)).statut, 200);
      assert.equal((await etat(e.id)).impaye, null);
      assert.equal(courriers.length, envois);
      assert.deepEqual(await suivi(echec.id), { status: "done", tenant_id: e.id, attempts: 1 });
    });

    await verifier("un échec de paiement pour un client inconnu reste à reprendre", async () => {
      const echec = evenement("invoice.payment_failed", facture(`cus_${MARQUE}_inconnu`, `sub_${MARQUE}_inconnu`));
      assert.equal((await recevoir(echec)).statut, 200);
      assert.deepEqual(await suivi(echec.id), { status: "processing", tenant_id: null, attempts: 1 });
    });

    // ════════════════════════════════════════════════════════════════════════
    // 5 bis. Seul l'abonnement de l'entreprise peut lui retirer quelque chose
    // ════════════════════════════════════════════════════════════════════════
    await verifier("⚠️  un forfait accordé par l'exploitant n'est pas retiré par une souscription abandonnée du même client Stripe", async () => {
      // Le client Stripe vient d'une recharge, et l'entreprise n'a AUCUN
      // abonnement chez nous. Avant qu'une recharge garde ce client, ces
      // événements ne trouvaient pas l'entreprise ; ils la trouvent désormais,
      // et ne doivent rien lui retirer.
      const e = await entreprise({ plan: "pro_business", clientConnu: true });
      const abandonnee = abonnement(e, { statut: "incomplete_expired", suffixe: "abandonnee" });
      abonnements.set(abandonnee.id, abandonnee);
      const envois = courriers.length;
      const avant = journal.length;
      const change = evenement("customer.subscription.updated", abandonnee);
      const fin = evenement("customer.subscription.deleted", { ...abandonnee, status: "canceled" });
      const refus = evenement("invoice.payment_failed", facture(e.client, abandonnee.id, "subscription_create"));
      for (const ev of [change, fin, refus]) {
        assert.deepEqual(await recevoir(ev), { statut: 200, corps: { received: true } });
      }
      const apres = await etat(e.id);
      assert.deepEqual(
        { plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye },
        { plan: "pro_business", abonnement: null, impaye: null },
      );
      assert.equal(courriers.length, envois, "personne n'est prévenu d'une résiliation qui n'a pas eu lieu");
      // Clos : il n'y avait rien à appliquer, et rien à reprendre.
      for (const ev of [change, fin, refus]) {
        assert.deepEqual(await suivi(ev.id), { status: "done", tenant_id: e.id, attempts: 1 });
      }
      assert.equal(journal.slice(avant).filter((ligne) => /^warn .*n'est pas cel(ui|le) du tenant/.test(ligne)).length, 3);
    });

    await verifier("⚠️  l'ancien abonnement d'un client qui s'est réabonné ne retire rien au nouveau", async () => {
      // La caisse n'ouvre un SECOND abonnement que si le premier n'est plus en
      // règle : c'est le client en délai de grâce qui se réabonne.
      const { e, a: ancien } = await abonnee({ impayeDepuis: HIER, statut: "past_due" });
      const neuf = abonnement(e, { suffixe: "neuf", prix: "price_essaiPro" });
      abonnements.set(neuf.id, neuf);

      // Sa première échéance, payée, arrive avant la fin du parcours de paiement.
      const payee = evenement("invoice.paid", facture(e.client, neuf.id, "subscription_create"));
      assert.equal((await recevoir(payee)).statut, 200);
      let apres = await etat(e.id);
      // Adopté — et l'impayé SOLDÉ : sans cela, la tâche de relance annulerait
      // dans trois jours l'abonnement qu'il vient de payer.
      assert.deepEqual(
        { plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye },
        { plan: "pro_business", abonnement: neuf.id, impaye: null },
      );
      assert.equal((await suivi(payee.id))?.status, "done");

      // Puis l'ancien s'éteint chez Stripe : un refus de plus, un changement
      // d'état, sa fin. Avant, sa fin rétrogradait le client qui paie le neuf.
      const envois = courriers.length;
      const refus = evenement("invoice.payment_failed", facture(e.client, ancien.id));
      const change = evenement("customer.subscription.updated", ancien);
      const fin = evenement("customer.subscription.deleted", { ...ancien, status: "canceled" });
      for (const ev of [refus, change, fin]) assert.equal((await recevoir(ev)).statut, 200);
      apres = await etat(e.id);
      assert.deepEqual(
        { plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye },
        { plan: "pro_business", abonnement: neuf.id, impaye: null },
      );
      assert.equal(courriers.length, envois);
      for (const ev of [refus, change, fin]) assert.equal((await suivi(ev.id))?.status, "done");
    });

    await verifier("l'échéance payée de SON abonnement solde l'impayé, même quand la suite s'arrête sur un prix non reconnu", async () => {
      const { e, a } = await abonnee({ impayeDepuis: HIER, prix: "price_dUnAutreProduit" });
      const payee = evenement("invoice.paid", facture(e.client, a.id));
      assert.equal((await recevoir(payee)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye }, { plan: "starter", impaye: null });
      // « À reprendre » ne veut pas dire « rien de fait » : la notice le dit.
      assert.equal((await suivi(payee.id))?.status, "processing");
    });

    await verifier("un changement d'abonnement, sans échéance payée, n'arrête pas le compte à rebours", async () => {
      // Seule une échéance PAYÉE solde l'impayé — c'était déjà la règle.
      const { e, a } = await abonnee({ impayeDepuis: HIER });
      const changement = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(changement)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye?.getTime() }, { plan: "starter", impaye: HIER.getTime() });
      assert.equal((await suivi(changement.id))?.status, "done");
    });

    await verifier("⚠️  … mais l'échéance d'un AUTRE abonnement, qui n'est pas en règle, n'arrête pas son compte à rebours", async () => {
      const { e, a } = await abonnee({ impayeDepuis: HIER });
      const autre = abonnement(e, { suffixe: "autre", statut: "past_due" });
      abonnements.set(autre.id, autre);
      const envois = courriers.length;
      const payee = evenement("invoice.paid", facture(e.client, autre.id));
      assert.equal((await recevoir(payee)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "starter", abonnement: a.id });
      assert.equal(apres.impaye?.getTime(), HIER.getTime());
      assert.equal(courriers.length, envois);
      assert.equal((await suivi(payee.id))?.status, "done");
    });

    // ════════════════════════════════════════════════════════════════════════
    // 6. Une résiliation
    // ════════════════════════════════════════════════════════════════════════
    await verifier("une résiliation rétrograde l'entreprise, prévient une fois, et l'événement est clos", async () => {
      // Inscrite depuis le 16/10/2026 : plus de Freemium, l'espace est en pause.
      const { e, a } = await abonnee();
      const envois = courriers.length;
      const fin = evenement("customer.subscription.deleted", { ...a, status: "canceled" });
      assert.equal((await recevoir(fin)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "en_attente", abonnement: null });
      assert.equal(courriers.length, envois + 1);
      assert.match(courriers[envois].texte, /en pause/);
      assert.doesNotMatch(courriers[envois].texte, /Freemium/);
      assert.deepEqual(await suivi(fin.id), { status: "done", tenant_id: e.id, attempts: 1 });

      assert.equal((await recevoir(fin)).corps.duplicate, true);
      assert.equal(courriers.length, envois + 1);
    });

    await verifier("⚠️  une entreprise d'avant le 16/10/2026 (`gratuit_garanti`) retombe, elle, en Freemium", async () => {
      const { e, a } = await abonnee({ gratuitGaranti: true });
      const envois = courriers.length;
      const fin = evenement("customer.subscription.deleted", { ...a, status: "canceled" });
      assert.equal((await recevoir(fin)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "freemium", abonnement: null });
      assert.equal(courriers.length, envois + 1);
      assert.match(courriers[envois].texte, /continue en Freemium/);
      assert.deepEqual(await suivi(fin.id), { status: "done", tenant_id: e.id, attempts: 1 });
    });

    await verifier("une résiliation pour un client inconnu reste à reprendre", async () => {
      const e = await entreprise();
      const fin = evenement("customer.subscription.deleted", { ...abonnement(e), status: "canceled" });
      assert.equal((await recevoir(fin)).statut, 200);
      assert.deepEqual(await suivi(fin.id), { status: "processing", tenant_id: null, attempts: 1 });
    });

    // ════════════════════════════════════════════════════════════════════════
    // 6 bis. Le délai de grâce (défaut fermé le 13/10/2026)
    // ════════════════════════════════════════════════════════════════════════
    const OBJET_DU_REFUS = "Action requise : votre paiement NØDE OS n'est pas passé";
    const OBJET_DE_LA_FIN = "Votre abonnement NØDE OS est terminé";

    await verifier("⚠️  l'échéance refusée, puis l'abonnement « en retard » : RIEN n'est retiré — c'était le défaut", async () => {
      const { e, a } = await abonnee();
      const envois = courriers.length;
      const refus = evenement("invoice.payment_failed", facture(e.client, a.id));
      assert.equal((await recevoir(refus)).statut, 200);
      const ouvert = (await etat(e.id)).impaye;
      assert.ok(ouvert);

      // Dans la même seconde, Stripe annonce que l'abonnement passe en retard.
      a.status = "past_due";
      const retard = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(retard)).statut, 200);
      const apres = await etat(e.id);
      // Avant : freemium, plus d'abonnement, et « votre abonnement est terminé ».
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "starter", abonnement: a.id });
      assert.equal(apres.impaye?.getTime(), ouvert.getTime(), "le délai n'est pas repoussé");
      assert.deepEqual(courriers.slice(envois).map((c) => c.objet), [OBJET_DU_REFUS]);
      assert.deepEqual(await suivi(retard.id), { status: "done", tenant_id: e.id, attempts: 1 });
      assert.ok(journal.some((ligne) => ligne.startsWith("warn") && ligne.includes(`${a.id} est en retard de paiement`)));

      // Renvoyé : rien ne rejoue.
      assert.equal((await recevoir(retard)).corps.duplicate, true);
      assert.equal(courriers.length, envois + 1);
    });

    await verifier("dans l'autre ordre — « en retard » d'abord — le délai s'ouvre, et c'est l'échéance refusée qui prévient", async () => {
      const { e, a } = await abonnee({ statut: "past_due" });
      const envois = courriers.length;
      const retard = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(retard)).statut, 200);
      const ouvert = (await etat(e.id)).impaye;
      assert.ok(ouvert && Date.now() - ouvert.getTime() < 60_000, "le délai est ouvert par l'état en retard");
      assert.equal(courriers.length, envois, "l'état en retard n'écrit à personne");

      const refus = evenement("invoice.payment_failed", facture(e.client, a.id));
      assert.equal((await recevoir(refus)).statut, 200);
      assert.deepEqual(courriers.slice(envois).map((c) => c.objet), [OBJET_DU_REFUS]);
      assert.equal((await etat(e.id)).impaye?.getTime(), ouvert.getTime());
      assert.equal((await etat(e.id)).plan, "starter");
    });

    await verifier("⚠️  un délai en cours n'est jamais repoussé : chaque annonce de retard le laisse où il est", async () => {
      const { e, a } = await abonnee({ statut: "past_due", impayeDepuis: HIER });
      for (let i = 0; i < 3; i += 1) assert.equal((await recevoir(evenement("customer.subscription.updated", a))).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye?.getTime() }, { plan: "starter", impaye: HIER.getTime() });
    });

    await verifier("« unpaid » se traite comme « past_due » : rien n'est retiré, le délai décide", async () => {
      const { e, a } = await abonnee({ statut: "unpaid", impayeDepuis: HIER });
      const envois = courriers.length;
      const change = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(change)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual(
        { plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye?.getTime() },
        { plan: "starter", abonnement: a.id, impaye: HIER.getTime() },
      );
      assert.equal(courriers.length, envois);
      assert.equal((await suivi(change.id))?.status, "done");
    });

    await verifier("⚠️  une montée de forfait dont le prorata n'est pas payé n'est ni appliquée, ni punie", async () => {
      // Le Starter clique sur Pro Business, sa carte est refusée : Stripe porte
      // déjà le prix du Pro, en retard. Avant : Freemium sur-le-champ.
      const { e, a } = await abonnee({ statut: "past_due", prix: "price_essaiPro" });
      assert.equal((await recevoir(evenement("customer.subscription.updated", a))).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement }, { plan: "starter", abonnement: a.id });
      assert.ok(apres.impaye, "le délai court");
    });

    await verifier("la régularisation : l'échéance payée arrête le délai, et l'abonnement s'applique de nouveau", async () => {
      const { e, a } = await abonnee({ statut: "past_due", impayeDepuis: HIER, prix: "price_essaiPro" });
      assert.equal((await recevoir(evenement("customer.subscription.updated", a))).statut, 200);
      assert.equal((await etat(e.id)).plan, "starter");

      a.status = "active";
      const payee = evenement("invoice.paid", facture(e.client, a.id, "subscription_update"));
      assert.equal((await recevoir(payee)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, impaye: apres.impaye, abonnement: apres.abonnement }, { plan: "pro_business", impaye: null, abonnement: a.id });
    });

    await verifier("au bout du délai, c'est la fin annoncée par Stripe qui rétrograde — et le message dit pourquoi", async () => {
      const { e, a } = await abonnee({ statut: "past_due", impayeDepuis: new Date(Date.now() - 4 * 86_400_000) });
      const envois = courriers.length;
      // Ce que la tâche de relance provoque en annulant l'abonnement chez Stripe.
      const fin = evenement("customer.subscription.deleted", { ...a, status: "canceled" });
      assert.equal((await recevoir(fin)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, abonnement: apres.abonnement, impaye: apres.impaye }, { plan: "en_attente", abonnement: null, impaye: null });
      assert.deepEqual(courriers.slice(envois).map((c) => c.objet), [OBJET_DE_LA_FIN]);
    });

    // ════════════════════════════════════════════════════════════════════════
    // 6 ter. Les crédits compris : un plein par période (défaut fermé le 13/10/2026)
    // ════════════════════════════════════════════════════════════════════════
    const PLEIN_STARTER = planOf("starter").monthlyCredits;
    const PLEIN_PRO = planOf("pro_business").monthlyCredits;
    const { e: tolerie, a: aboTolerie } = await abonnee();
    const refDeLaPeriode = (debut: number, forfait: string) => `stripe_periode:${aboTolerie.id}:${debut}:${forfait}`;

    await verifier("le premier événement d'une période accorde le plein, sous la référence de la période", async () => {
      assert.equal((await recevoir(evenement("customer.subscription.updated", aboTolerie))).statut, 200);
      assert.equal((await etat(tolerie.id)).solde, PLEIN_STARTER);
      assert.deepEqual((await pleins(tolerie.id)).map((l) => l.ref), [refDeLaPeriode(DEBUT_DE_PERIODE, "starter")]);
    });

    await verifier("⚠️  ensuite, plus rien dans la période ne remet le mois à plein — c'était le défaut", async () => {
      await depenserJusqua(tolerie.id, 400);
      // Un collègue invité, une carte changée, une facture de prorata payée : autant d'événements.
      for (const ev of [
        evenement("customer.subscription.updated", aboTolerie),
        evenement("customer.subscription.updated", aboTolerie),
        evenement("invoice.paid", facture(tolerie.client, aboTolerie.id, "subscription_update")),
      ]) {
        assert.equal((await recevoir(ev)).statut, 200);
        assert.equal((await suivi(ev.id))?.status, "done");
      }
      // Avant : 3 000 après chacun.
      assert.equal((await etat(tolerie.id)).solde, 400);
      assert.equal((await pleins(tolerie.id)).length, 1);
    });

    const PERIODE_SUIVANTE = DEBUT_DE_PERIODE + 30 * 86_400;

    await verifier("l'échéance suivante ouvre une période neuve : le plein revient, une fois", async () => {
      (aboTolerie.items as { data: { current_period_start: number }[] }).data[0].current_period_start = PERIODE_SUIVANTE;
      // Stripe annonce la période avant l'échéance payée : le premier des deux accorde, pas le second.
      assert.equal((await recevoir(evenement("customer.subscription.updated", aboTolerie))).statut, 200);
      assert.equal((await etat(tolerie.id)).solde, PLEIN_STARTER);
      await depenserJusqua(tolerie.id, 2_500);
      assert.equal((await recevoir(evenement("invoice.paid", facture(tolerie.client, aboTolerie.id)))).statut, 200);
      assert.equal((await etat(tolerie.id)).solde, 2_500);
      assert.deepEqual(
        (await pleins(tolerie.id)).map((l) => l.ref),
        [refDeLaPeriode(DEBUT_DE_PERIODE, "starter"), refDeLaPeriode(PERIODE_SUIVANTE, "starter")],
      );
    });

    await verifier("changer de forfait en cours de période donne aussitôt les crédits du nouveau", async () => {
      (aboTolerie.items as { data: { price: { id: string } }[] }).data[0].price.id = "price_essaiPro";
      assert.equal((await recevoir(evenement("customer.subscription.updated", aboTolerie))).statut, 200);
      const apres = await etat(tolerie.id);
      assert.deepEqual({ plan: apres.plan, solde: apres.solde }, { plan: "pro_business", solde: PLEIN_PRO });
    });

    await verifier("⚠️  l'aller-retour entre deux forfaits ne remplit plus le mois : revenir ne redonne rien", async () => {
      await depenserJusqua(tolerie.id, 6_000);
      const prix = (aboTolerie.items as { data: { price: { id: string } }[] }).data[0].price;
      // Retour au Starter, déjà servi dans cette période : le forfait suit, pas un plein.
      prix.id = "price_essaiStarter";
      assert.equal((await recevoir(evenement("customer.subscription.updated", aboTolerie))).statut, 200);
      let apres = await etat(tolerie.id);
      assert.deepEqual({ plan: apres.plan, solde: apres.solde }, { plan: "starter", solde: 6_000 });
      // Et de nouveau au Pro, déjà servi lui aussi.
      prix.id = "price_essaiPro";
      assert.equal((await recevoir(evenement("customer.subscription.updated", aboTolerie))).statut, 200);
      apres = await etat(tolerie.id);
      assert.deepEqual({ plan: apres.plan, solde: apres.solde }, { plan: "pro_business", solde: 6_000 });
      assert.equal((await pleins(tolerie.id)).length, 3);
    });

    await verifier("une recharge achetée n'est reprise par aucun plein", async () => {
      const { e, a } = await abonnee();
      assert.equal((await recevoir(evenement("customer.subscription.updated", a))).statut, 200);
      await addCredits({ tenantId: e.id, amount: 1_000, reason: "Achat recharge Stripe (essai)", ref: `stripe_session:cs_${MARQUE}_garde` });
      (a.items as { data: { current_period_start: number }[] }).data[0].current_period_start = PERIODE_SUIVANTE;
      assert.equal((await recevoir(evenement("invoice.paid", facture(e.client, a.id)))).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ solde: apres.solde, achetes: apres.achetes }, { solde: PLEIN_STARTER + 1_000, achetes: 1_000 });
    });

    await verifier("sans période lisible, chaque événement accorde encore : un client qui paie n'est jamais privé de ses crédits", async () => {
      const { e, a } = await abonnee({ debut: null });
      const premier = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(premier)).statut, 200);
      await depenserJusqua(e.id, 100);
      const second = evenement("customer.subscription.updated", a);
      assert.equal((await recevoir(second)).statut, 200);
      assert.equal((await etat(e.id)).solde, PLEIN_STARTER);
      assert.deepEqual((await pleins(e.id)).map((l) => l.ref), [`stripe_event:${premier.id}`, `stripe_event:${second.id}`]);
    });

    // ════════════════════════════════════════════════════════════════════════
    // 6 quater. La caisse : un seul abonnement par entreprise (défaut fermé le 13/10/2026)
    // ════════════════════════════════════════════════════════════════════════
    /** Ce que la caisse a écrit chez Stripe pendant un clic. */
    async function pendant(clic: () => Promise<{ statut: number; corps: Record<string, unknown> }>) {
      const m = modifications.length;
      const p = paiementsOuverts.length;
      const reponse = await clic();
      return { ...reponse, modifications: modifications.slice(m), paiements: paiementsOuverts.slice(p) };
    }

    await verifier("sans session de Dirigeant, la caisse refuse — le double ne relâche pas la garde", async () => {
      const e = await entreprise();
      const reponse = await caisse(
        new NextRequest("https://node-os.fr/api/stripe/checkout", { method: "POST", body: JSON.stringify({ plan: "starter" }) }),
      );
      assert.equal(reponse.status, 401);
      assert.equal((await etat(e.id)).plan, "freemium");
    });

    await verifier("une entreprise sans abonnement : un paiement s'ouvre, pour les sièges occupés", async () => {
      const e = await entreprise();
      const r = await pendant(() => cliquer(e, "starter"));
      assert.equal(r.statut, 200);
      assert.equal(r.corps.url, "https://checkout.stripe.com/c/pay/essai");
      assert.deepEqual(r.paiements, [{ client: undefined, adresse: e.email, prix: "price_essaiStarter", quantite: 1 }]);
      assert.deepEqual(r.modifications, []);
    });

    await verifier("un abonnement en règle : c'est LUI qu'on modifie, aucun paiement ne s'ouvre", async () => {
      const { e, a } = await abonnee();
      const r = await pendant(() => cliquer(e, "pro_business"));
      assert.equal(r.statut, 200);
      assert.equal(r.corps.updated, true);
      assert.deepEqual(r.modifications, [{ id: a.id, prix: "price_essaiPro", quantite: 1 }]);
      assert.deepEqual(r.paiements, []);
    });

    await verifier("⚠️  en retard de paiement : AUCUN second abonnement — le lien de l'échéance à régler", async () => {
      const lien = "https://invoice.stripe.com/i/acct_essai/test_echeance";
      const { e } = await abonnee({ statut: "past_due", impayeDepuis: HIER, echeance: { id: "in_essai", status: "open", hosted_invoice_url: lien } });
      const r = await pendant(() => cliquer(e, "pro_business"));
      // Avant : un paiement s'ouvrait, pour un abonnement de plus.
      assert.equal(r.statut, 409);
      assert.deepEqual({ error: r.corps.error, url: r.corps.url }, { error: "echeance_impayee", url: lien });
      assert.deepEqual(r.paiements, []);
      assert.deepEqual(r.modifications, []);
    });

    await verifier("en retard, sans échéance lisible : le même refus, sans lien — et toujours rien d'ouvert", async () => {
      for (const echeance of ["in_essai_non_developpee", { id: "in_essai", status: "paid", hosted_invoice_url: "https://invoice.stripe.com/i/x" }, null]) {
        const { e } = await abonnee({ statut: "unpaid", impayeDepuis: HIER, echeance });
        const r = await pendant(() => cliquer(e, "starter"));
        assert.equal(r.statut, 409);
        assert.equal(r.corps.error, "echeance_impayee");
        assert.equal("url" in r.corps, false);
        assert.deepEqual(r.paiements, []);
      }
    });

    await verifier("⚠️  une lecture manquée chez Stripe n'ouvre RIEN à un client en règle — c'était le défaut", async () => {
      const { e, a } = await abonnee();
      for (const panne of [
        Object.assign(new Error("ETIMEDOUT"), { type: "StripeConnectionError" }),
        Object.assign(new Error("Too many requests"), { type: "StripeRateLimitError", code: "rate_limit", statusCode: 429 }),
        Object.assign(new Error("An error occurred"), { type: "StripeAPIError", statusCode: 500 }),
      ]) {
        pannesDeLecture.set(a.id, panne);
        const r = await pendant(() => cliquer(e, "pro_business"));
        assert.equal(r.statut, 502);
        assert.equal(r.corps.error, "subscription_unreadable");
        assert.deepEqual(r.paiements, []);
        assert.deepEqual(r.modifications, []);
      }
      pannesDeLecture.delete(a.id);
    });

    await verifier("… sauf si Stripe dit que l'abonnement n'existe pas : là, une souscription neuve est juste", async () => {
      const { e, a } = await abonnee();
      pannesDeLecture.set(a.id, Object.assign(new Error("No such subscription"), { type: "StripeInvalidRequestError", code: "resource_missing", param: "id", statusCode: 404 }));
      const r = await pendant(() => cliquer(e, "starter"));
      pannesDeLecture.delete(a.id);
      assert.equal(r.statut, 200);
      // Le client Stripe connu est réutilisé : une fiche, pas deux.
      assert.deepEqual(r.paiements, [{ client: e.client, adresse: undefined, prix: "price_essaiStarter", quantite: 1 }]);
    });

    await verifier("un abonnement fini pour de bon : une souscription neuve", async () => {
      for (const statut of ["canceled", "incomplete_expired"]) {
        const { e } = await abonnee({ statut });
        const r = await pendant(() => cliquer(e, "starter"));
        assert.equal(r.statut, 200, statut);
        assert.equal(r.paiements.length, 1, statut);
        assert.deepEqual(r.modifications, []);
      }
    });

    await verifier("⚠️  une modification refusée par Stripe n'ouvre pas un second abonnement à un client en règle", async () => {
      const { e } = await abonnee();
      modificationRefusee = Object.assign(new Error("An error occurred"), { type: "StripeAPIError", statusCode: 500 });
      const r = await pendant(() => cliquer(e, "pro_business"));
      modificationRefusee = null;
      assert.equal(r.statut, 502);
      assert.equal(r.corps.error, "subscription_update_failed");
      assert.deepEqual(r.paiements, []);
    });

    await verifier("un premier paiement en cours, ou un état que le code ne connaît pas : rien ne s'ouvre", async () => {
      for (const [statut, erreur] of [["incomplete", "paiement_en_cours"], ["paused", "abonnement_a_verifier"], ["un_etat_a_venir", "abonnement_a_verifier"]] as const) {
        const { e } = await abonnee({ statut });
        const r = await pendant(() => cliquer(e, "starter"));
        assert.equal(r.statut, 409, statut);
        assert.equal(r.corps.error, erreur);
        assert.deepEqual(r.paiements, []);
        assert.deepEqual(r.modifications, []);
      }
    });

    await verifier("la caisse n'applique jamais un forfait elle-même : c'est le webhook, signature vérifiée, qui fait foi", async () => {
      const { e } = await abonnee();
      await cliquer(e, "pro_business");
      assert.equal((await etat(e.id)).plan, "starter");
    });

    // ════════════════════════════════════════════════════════════════════════
    // 7. Ce que le correctif ne doit pas avoir déplacé
    // ════════════════════════════════════════════════════════════════════════
    await verifier("une première souscription est appliquée comme avant : le forfait, le client, la bienvenue", async () => {
      const e = await entreprise();
      const a = abonnement(e);
      abonnements.set(a.id, a);
      const envois = courriers.length;
      const souscription = evenement("checkout.session.completed", {
        id: `cs_test_${MARQUE}_${suivant()}`,
        object: "checkout.session",
        mode: "subscription",
        client_reference_id: e.id,
        customer: e.client,
        subscription: a.id,
        payment_status: "paid",
        metadata: { tenantId: e.id, plan: "starter", interval: "month" },
      });
      assert.equal((await recevoir(souscription)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, client: apres.client, abonnement: apres.abonnement }, { plan: "starter", client: e.client, abonnement: a.id });
      assert.deepEqual(courriers.slice(envois).map((c) => c.a), [e.email]);
      assert.equal((await suivi(souscription.id))?.status, "done");
    });

    await verifier("⚠️  une souscription REMPLACE le client gardé par une recharge : c'est par lui que viendront ses échéances", async () => {
      const e = await entreprise({ clientConnu: true });
      const deLaSouscription = `cus_${MARQUE}_souscription`;
      const a = { ...abonnement(e), customer: deLaSouscription };
      abonnements.set(a.id, a);
      const souscription = evenement("checkout.session.completed", {
        id: `cs_test_${MARQUE}_${suivant()}`,
        object: "checkout.session",
        mode: "subscription",
        client_reference_id: e.id,
        customer: deLaSouscription,
        subscription: a.id,
        payment_status: "paid",
        metadata: { tenantId: e.id, plan: "starter", interval: "month" },
      });
      assert.equal((await recevoir(souscription)).statut, 200);
      assert.equal((await etat(e.id)).client, deLaSouscription);
      const { rows } = await racine.query("SELECT stripe_customer_id FROM stripe_customer_lookup WHERE tenant_id = $1", [e.id]);
      assert.deepEqual(rows, [{ stripe_customer_id: deLaSouscription }]);

      // L'échéance suivante arrive par CE client, et retrouve l'entreprise.
      const echeance = evenement("invoice.paid", facture(deLaSouscription, a.id));
      assert.equal((await recevoir(echeance)).statut, 200);
      assert.deepEqual(await suivi(echeance.id), { status: "done", tenant_id: e.id, attempts: 1 });
    });

    await verifier("une souscription dont le forfait est indéterminable n'applique rien, et reste à reprendre", async () => {
      // Le client a payé : l'événement doit rester visible, et rejouable une
      // fois le prix reconnu.
      const e = await entreprise();
      const a = abonnement(e, { prix: "price_dUnAutreProduit" });
      abonnements.set(a.id, a);
      const souscription = evenement("checkout.session.completed", {
        id: `cs_test_${MARQUE}_${suivant()}`,
        object: "checkout.session",
        mode: "subscription",
        client_reference_id: e.id,
        customer: e.client,
        subscription: a.id,
        payment_status: "paid",
        metadata: { tenantId: e.id },
      });
      assert.equal((await recevoir(souscription)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, client: apres.client }, { plan: "freemium", client: null });
      assert.deepEqual(await suivi(souscription.id), { status: "processing", tenant_id: null, attempts: 1 });
    });

    await verifier("les deux issues d'un paiement différé ne touchent pas à un abonnement", async () => {
      // Un abonnement suit ses factures et son propre état, pas ces événements.
      const e = await entreprise();
      const session = {
        id: `cs_test_${MARQUE}_${suivant()}`,
        object: "checkout.session",
        mode: "subscription",
        client_reference_id: e.id,
        customer: e.client,
        subscription: `sub_${MARQUE}_differe`,
        payment_status: "paid",
        metadata: { tenantId: e.id, plan: "starter", interval: "month" },
      };
      const lectures = lecturesStripe;
      const abouti = evenement("checkout.session.async_payment_succeeded", session);
      const echoue = evenement("checkout.session.async_payment_failed", session);
      assert.equal((await recevoir(abouti)).statut, 200);
      assert.equal((await recevoir(echoue)).statut, 200);
      const apres = await etat(e.id);
      assert.deepEqual({ plan: apres.plan, solde: apres.solde, client: apres.client }, { plan: "freemium", solde: 200, client: null });
      assert.equal(lecturesStripe, lectures);
      assert.equal((await suivi(abouti.id))?.status, "done");
      assert.equal((await suivi(echoue.id))?.status, "done");
    });

    await verifier("un événement que la route ne gère pas est acquitté et clos", async () => {
      const autre = evenement("customer.created", { id: `cus_${MARQUE}_neuf`, object: "customer" });
      assert.deepEqual(await recevoir(autre), { statut: 200, corps: { received: true, handled: false } });
      assert.equal((await suivi(autre.id))?.status, "done");
    });

    await verifier("une signature fausse est refusée, et rien n'est écrit", async () => {
      const e = await entreprise();
      const forge = evenement("checkout.session.completed", sessionDeRecharge(e));
      const autreSecret = client.webhooks.generateTestHeaderString({ payload: JSON.stringify(forge), secret: "whsec_" + "un-autre" });
      assert.deepEqual(await recevoir(forge, autreSecret), { statut: 400, corps: { error: "invalid_signature" } });
      assert.equal(await suivi(forge.id), null);
      assert.equal((await etat(e.id)).solde, 200);
    });

    await verifier("rien n'est sorti de la machine — et un appel oublié par un double aurait fait échouer l'essai", async () => {
      assert.equal(appelsInterdits, 0, "la route n'a tenté aucun appel réseau");
      // La preuve que le garde-fou tient : un appel que rien ne double.
      await assert.rejects(client.customers.retrieve(`cus_${MARQUE}_garde_fou`));
      assert.ok(appelsInterdits > 0, "le client Stripe a bien buté sur le garde-fou");
    });
  } finally {
    await racine.query("DELETE FROM stripe_events WHERE event_id LIKE $1", [`evt_${MARQUE}%`]);
    await racine.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [entreprises]);
    await racine.end();
  }
}

main().then(
  () => {
    console.log(`\n${reussies} vérifications réussies contre PostgreSQL.`);
    process.exit(0);
  },
  (err) => {
    console.log(`\n✘ ÉCHEC après ${reussies} vérification(s) réussie(s) :`);
    console.log(err);
    console.log("\n── les dernières lignes du journal de la route ──");
    for (const ligne of journal.slice(-12)) console.log(`   ${ligne}`);
    process.exit(1);
  },
);
