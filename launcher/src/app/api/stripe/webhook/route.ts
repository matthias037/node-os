import type Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { withoutTenant, withTenant } from "@/lib/db/tenant";
import { addCredits } from "@/lib/credits/credits-service";
import { forfaitApresAbonnement, isPlanId, type BillingInterval, type PlanId } from "@/config/plans";
import {
  concerneLAbonnementCourant,
  isWebhookConfigured,
  intervalForPrice,
  origineDeLaFacture,
  planForPrice,
  stripe,
  isStripeConfigured,
  syncSubscriptionSeats,
} from "@/lib/billing/stripe";
import { referenceDesCredits, suiteDuWebhook } from "@/lib/billing/abonnement";
import { evenementNodeCad } from "@/lib/node-cad/abonnement";
import { enregistrerPeriodicite } from "@/lib/billing/credits-annuels";
import {
  referenceDEvenement,
  referenceDeSession,
  suiteDeLaRecharge,
} from "@/lib/billing/livraison-recharge";
import { enregistrerVenteRecharge, montantsPayes } from "@/lib/billing/ventes-recharges";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { appliquerForfait } from "@/lib/tenancy/forfait";
import { dirigeantDuTenant } from "@/lib/billing/destinataire";
import type { DestinataireAbonnement } from "@/lib/mail/abonnement";
import {
  envoyerAbonnementActive,
  envoyerAbonnementResilie,
  envoyerPaiementEchoue,
  envoyerPaiementRecu,
} from "@/lib/mail/abonnement";

/**
 * POST /api/stripe/webhook — application des changements d'abonnement.
 *
 * ── Deux propriétés obligatoires ─────────────────────────────────────────────
 *
 * 1. SIGNATURE — le corps brut est vérifié par `stripe.webhooks.constructEvent`.
 *    Sans cela, n'importe qui peut poster un `checkout.session.completed` forgé
 *    et s'offrir Pro Business. C'est le seul endpoint non authentifié qui écrit
 *    un forfait : la signature EST son authentification.
 *
 * 2. IDEMPOTENCE — Stripe réémet ses événements (jusqu'à plusieurs jours). La
 *    table `stripe_events` a `event_id` en clé primaire : un rejeu se heurte à la
 *    contrainte d'unicité et n'est pas retraité. Sans elle, un même
 *    `checkout.session.completed` recréditerait le pool à chaque livraison.
 *
 * ⚠️  Le corps doit être lu en TEXTE BRUT. Le parser en JSON puis re-sérialiser
 *     modifie les octets et invalide la signature.
 */

/** Événements traités. Tout le reste est acquitté sans action. */
const HANDLED = new Set([
  "checkout.session.completed",
  // ── L'issue d'un paiement DIFFÉRÉ (prélèvement, virement) ─────────────────
  //
  // Avec un tel moyen de paiement, `checkout.session.completed` arrive avant
  // que l'argent soit acquis, et Stripe annonce la suite par l'un de ces deux
  // événements, des jours plus tard. Une recharge n'est livrée qu'à ce
  // moment-là (`lib/billing/livraison-recharge.ts`).
  //
  // Les recharges ne se règlent aujourd'hui que par carte
  // (`api/stripe/credits-checkout`) : ces deux événements ne devraient donc pas
  // arriver. Ils sont là pour le jour où un moyen différé serait accepté.
  //
  // ⚠️  Ce jour-là, les écrire ici ne suffira pas : Stripe n'envoie que les
  //     types auxquels le point de terminaison est ABONNÉ. Sans eux côté
  //     Stripe, une recharge réglée en différé ne serait jamais livrée
  //     (`ops/PAIEMENTS-STRIPE.md`).
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  // Ouvre le délai de grâce de 3 jours. Sans cet événement, un impayé n'était
  // JAMAIS constaté côté NØDE OS : le client gardait son forfait payant tant
  // que Stripe n'avait pas fini sa propre séquence de relances.
  "invoice.payment_failed",
]);

/** Jours accordés au client pour régulariser avant annulation. */
const JOURS_DE_GRACE = 3;

async function tenantIdFromCustomer(customerId: string): Promise<string | null> {
  // `tenants` est sous RLS et on n'a pas encore de contexte : cette résolution
  // passe donc par une lecture ciblée sur la colonne indexée `stripe_customer_id`.
  // Elle ne peut renvoyer qu'un identifiant de tenant, aucune donnée métier.
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM stripe_customer_lookup WHERE stripe_customer_id = $1",
      [customerId],
    ),
  );
  return rows[0]?.tenant_id ?? null;
}

/**
 * L'abonnement Stripe que l'entreprise a AUJOURD'HUI — `null` si elle n'en a
 * pas (Freemium, ou forfait accordé par l'exploitant).
 *
 * C'est à lui qu'un événement qui retire quelque chose est comparé
 * (`concerneLAbonnementCourant`) : l'entreprise est retrouvée par son client
 * Stripe, et un client peut porter un abonnement qui n'est pas le sien chez
 * nous — une souscription abandonnée, par exemple.
 */
async function abonnementCourant(tenantId: string): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ stripe_subscription_id: string | null }>(
      "SELECT stripe_subscription_id FROM tenants WHERE id = $1",
      [tenantId],
    );
    return rows[0]?.stripe_subscription_id ?? null;
  });
}

/**
 * Régularisation : le compte à rebours de l'impayé s'arrête.
 *
 * Seule une échéance PAYÉE l'appelle (`invoice.paid`) — avec la
 * rétrogradation, qui solde la créance autrement. Rien d'autre ne doit pouvoir
 * annuler un délai en cours.
 */
async function solderLImpaye(tenantId: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE tenants SET past_due_since = NULL, updated_at = now()
        WHERE id = $1 AND past_due_since IS NOT NULL`,
      [tenantId],
    ),
  );
}

/**
 * Le compte à rebours de l'impayé s'ouvre — s'il ne court pas déjà.
 *
 * ── Il part au PREMIER refus, pas au dernier ────────────────────────────────
 *
 * `WHERE past_due_since IS NULL` est la clause qui fait tout. Stripe réessaie
 * plusieurs fois une échéance impayée, et annonce chaque fois l'état de
 * l'abonnement ; sans cette condition, chaque annonce réécrirait la date et
 * redonnerait 3 jours au client — le délai ne s'épuiserait jamais.
 *
 * Deux événements l'appellent : l'échéance refusée (`invoice.payment_failed`)
 * et l'abonnement que Stripe dit en retard (`customer.subscription.updated`).
 * Le second est le filet du premier : un abonnement peut être en retard sans
 * qu'aucun paiement ait été tenté.
 */
async function ouvrirLeDelai(tenantId: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE tenants
          SET past_due_since = now(), updated_at = now()
        WHERE id = $1 AND past_due_since IS NULL`,
      [tenantId],
    ),
  );
}

/**
 * Applique un forfait au tenant — délégué à `lib/tenancy/forfait.ts`.
 *
 * ⚠️  Les cinq gestes (forfait, crédits, installation des logiciels, plafond de
 *     sièges, rôles Frappe) vivaient ICI, en fonction privée. Ils en sont sortis
 *     le jour où un second appelant en a eu besoin — l'exploitant qui accorde un
 *     forfait sans passage en caisse.
 *
 *     Les recopier aurait produit deux chemins qui divergent, et l'écart aurait
 *     été INVISIBLE : un forfait accordé par l'autre chemin donnerait un client
 *     qui paie pour des logiciels que son site n'a pas. Rien ne planterait.
 *
 * Ce qui reste ici est ce qui est propre à Stripe : l'identifiant d'abonnement,
 * la fin de période, et la resynchronisation de la quantité facturée.
 */
async function applyPlan(params: {
  tenantId: string;
  plan: PlanId;
  subscriptionId: string | null;
  /** Début de la période en cours, tel que Stripe le rend — `null` s'il ne se lit pas. */
  currentPeriodStart: number | null;
  currentPeriodEnd: number | null;
  eventId: string;
}): Promise<void> {
  await appliquerForfait({
    tenantId: params.tenantId,
    plan: params.plan,
    // ── Un plein par PÉRIODE de facturation et par forfait ──────────────────
    //
    // ⚠️  La référence était celle de l'événement : tout ce qui touchait
    //     l'abonnement — un collègue invité, une carte changée — remettait les
    //     crédits du mois à plein. Elle est désormais celle de la période
    //     (`lib/billing/abonnement.ts`) ; un rejeu de Stripe ne recharge pas
    //     davantage qu'avant.
    ref: referenceDesCredits({
      abonnement: params.subscriptionId,
      debutDePeriode: params.currentPeriodStart,
      forfait: params.plan,
      evenement: params.eventId,
    }),
    raison: `stripe:${params.plan}`,
    subscriptionId: params.subscriptionId,
    currentPeriodEnd: params.currentPeriodEnd,
    origine: "stripe",
    // La valeur de retour de `syncSubscriptionSeats` est ignorée à dessein :
    // elle dit si la resynchronisation a eu lieu, ce que le module partagé n'a
    // pas à connaître. L'envelopper évite d'en faire fuiter le type jusque-là.
    surSiegesReduits: params.subscriptionId
      ? async (sieges) => {
          await syncSubscriptionSeats({
            subscriptionId: params.subscriptionId as string,
            seats: sieges,
          });
        }
      : undefined,
  });
}

/**
 * Écrit au Dirigeant, sans jamais faire échouer le webhook.
 *
 * ⚠️  C'est le point le plus important de ces envois. Stripe considère toute
 *     réponse non-2xx comme un échec de livraison et REJOUE l'événement —
 *     jusqu'à plusieurs jours. Laisser une panne de SMTP remonter ferait donc
 *     rejouer l'application du forfait, encore et encore.
 *
 *     L'idempotence par `stripe_events` protège du double-traitement, mais elle
 *     ne protège pas de l'endpoint que Stripe finit par DÉSACTIVER après une
 *     série d'échecs — et un webhook désactivé, c'est un client qui paie sans
 *     rien recevoir.
 *
 * Un destinataire introuvable n'est pas une erreur non plus : une entreprise
 * peut n'avoir aucun Dirigeant actif au moment où l'événement arrive.
 */
async function prevenir(
  tenantId: string,
  envoi: (d: DestinataireAbonnement) => Promise<boolean>,
): Promise<void> {
  try {
    const dirigeant = await dirigeantDuTenant(tenantId);
    if (!dirigeant) {
      console.warn(`[stripe] tenant=${tenantId} : aucun Dirigeant actif à prévenir.`);
      return;
    }
    await envoi(dirigeant);
  } catch (err) {
    console.error(`[stripe] tenant=${tenantId} : avis non expédié.`, err);
  }
}

/** Forfait porté par un abonnement, déduit de son PRIX (jamais des métadonnées). */
function planFromSubscription(subscription: Stripe.Subscription): PlanId | null {
  for (const item of subscription.items.data) {
    // L'objet prix ENTIER : un abonné resté sur un ancien prix (avant la grille
    // dégressive du 29/09/2026) est reconnu par l'étiquette du prix.
    if (item.price?.id) {
      const plan = planForPrice(item.price);
      if (plan) return plan;
    }
  }
  return null;
}

/**
 * Périodicité portée par un abonnement — mensuelle ou annuelle.
 *
 * ⚠️  Lue sur le PRIX, comme le forfait, et jamais dans les métadonnées : ce
 *     que le client a payé fait foi, pas ce que le navigateur avait demandé.
 *     C'est cette valeur qui décide si la tâche de renouvellement mensuel des
 *     crédits doit servir ce client — se tromper ici le priverait de onze
 *     douzièmes de ses crédits, en silence.
 *
 * Repli sur ce que Stripe déclare lui-même (`price.recurring.interval`) quand
 * le prix n'est pas au catalogue : un tarif créé à la main dans la console
 * reste alors correctement identifié.
 */
function intervalFromSubscription(subscription: Stripe.Subscription): BillingInterval {
  for (const item of subscription.items.data) {
    if (item.price?.id) {
      const connu = intervalForPrice(item.price);
      if (connu) return connu;
    }
    if (item.price?.recurring?.interval === "year") return "year";
  }
  return "month";
}

/**
 * Une recharge de crédits : livrée quand elle est RÉGLÉE, et une seule fois.
 *
 * Rend `true` si l'événement est entièrement traité — il sera marqué `done` —
 * et `false` s'il reste à regarder : il reste alors `processing`.
 *
 * ── Trois écritures, dans cet ordre ─────────────────────────────────────────
 *
 *   1. les crédits — le client est servi d'abord ;
 *   2. la vente, avec ce qui a été payé ;
 *   3. le client Stripe, gardé sur l'entreprise si elle n'en a pas.
 *
 * Les deux premières portent la même référence et ne s'écrivent qu'une fois :
 * si une écriture échoue, l'événement reste à reprendre, et son rejeu ne
 * double ni les crédits ni la vente.
 */
async function traiterRecharge(
  event: Stripe.Event,
  checkout: Stripe.Checkout.Session,
  tenantId: string,
): Promise<boolean> {
  const suite = suiteDeLaRecharge(event.type, checkout);

  if (suite === "attendre") {
    console.info(
      `[stripe webhook] ${event.id} : recharge en attente de son paiement, aucun crédit n'est livré.`,
    );
    return true;
  }
  if (suite === "abandonner") {
    console.warn(
      `[stripe webhook] ${event.id} : le paiement différé d'une recharge a échoué ` +
        `(tenant ${tenantId}), aucun crédit n'est livré.`,
    );
    return true;
  }
  if (suite === "anomalie") {
    console.error(
      `[stripe webhook] ${event.id} : recharge au paiement non acquis ` +
        `(${event.type}, ${checkout.payment_status}), aucun crédit n'est livré.`,
    );
    return false;
  }

  const creditsToAdd = parseInt(checkout.metadata?.credits ?? "", 10);
  if (isNaN(creditsToAdd) || creditsToAdd <= 0) {
    console.error(
      `[stripe webhook] ${event.id} : recharge réglée sans nombre de crédits lisible, rien n'est livré.`,
    );
    return false;
  }
  const packId = checkout.metadata?.packId ?? "credit_pack";
  const userId = checkout.metadata?.userId;

  // ── UNE livraison par SESSION de paiement ────────────────────────────────
  //
  // La référence est prise sur la session, et non plus sur l'événement : deux
  // événements qui parlent du même paiement ne livrent qu'une fois.
  //
  // ⚠️  Un achat livré AVANT ce changement (12/10/2026) porte la référence de
  //     son événement. S'il est rejoué — resté `processing` sur une écriture
  //     manquée —, il la garde : sous la nouvelle, il serait livré deux fois.
  //
  //     Cette garde ne reconnaît que le REJEU DU MÊME événement.
  //     Un AUTRE événement pour ce même achat d'avant ne serait pas reconnu :
  //     l'ancienne ligne ne garde pas la session, et il livrerait une seconde
  //     fois. Le cas à craindre est un paiement différé fini sous l'ancien
  //     code et abouti sous celui-ci — à écarter chez Stripe AVANT de livrer
  //     ce correctif (`ops/PAIEMENTS-STRIPE.md`).
  //
  // Deux événements du même paiement traités EN MÊME TEMPS passent tous deux
  // cette lecture et celle d'`addCredits` : c'est l'index unique sur la
  // référence (`credit_transactions_ref_key`) qui refuse la seconde écriture.
  // Son événement échoue, reste à reprendre, et son rejeu ne livre rien.
  const ancienne = referenceDEvenement(event.id);
  const dejaLivre = await withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "SELECT 1 FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, ancienne],
    );
    return rowCount > 0;
  });
  const ref = dejaLivre ? ancienne : referenceDeSession(checkout.id);

  const livraison = await addCredits({
    tenantId,
    userId,
    amount: creditsToAdd,
    reason: `Achat recharge Stripe (${packId}: +${creditsToAdd.toLocaleString("fr-FR")} crédits)`,
    ref,
  });
  console.info(
    livraison.alreadyApplied
      ? `[stripe webhook] ${event.id} : recharge déjà livrée au tenant ${tenantId}, rien n'est ajouté.`
      : `[stripe webhook] +${creditsToAdd} crédits ajoutés au tenant ${tenantId}`,
  );

  // ── La VENTE, avec ce qui a été payé (12/10/2026) ─────────────────────────
  //
  // Les crédits étaient livrés sans que le montant soit gardé nulle part :
  // l'écran d'exploitation ne montrait rien d'une recharge vendue. Le montant
  // est lu sur le paiement, jamais au catalogue.
  //
  // ⚠️  APRÈS les crédits : le client est servi d'abord. Les deux écritures
  //     portent la même référence.
  const montants = montantsPayes(checkout);
  if (montants) {
    await enregistrerVenteRecharge({
      tenantId,
      pack: packId,
      credits: creditsToAdd,
      montants,
      ref,
      le: new Date(event.created * 1000),
    });
  } else {
    // Livrés, pas vendus : rien n'a été payé (un total nul, ou aucun paiement
    // demandé), ou le montant ne se lit pas sur ce paiement. Dans les deux cas
    // aucune vente n'est écrite — plutôt aucune ligne qu'un montant inventé.
    console.warn(
      `[stripe webhook] ${event.id} : recharge livrée sans vente à compter ` +
        `(${checkout.payment_status}).`,
    );
  }

  // ── Le client Stripe de l'entreprise, gardé UNE fois ─────────────────────
  //
  // Sans cette écriture, la recharge suivante ne trouvait aucun client à
  // réutiliser, et Stripe en créait un autre.
  //
  // ⚠️  `AND stripe_customer_id IS NULL` : une recharge ne remplace JAMAIS un
  //     client déjà connu. Celui-là porte peut-être l'abonnement, et c'est par
  //     lui que les renouvellements retrouvent l'entreprise.
  if (typeof checkout.customer === "string") {
    await withTenant(tenantId, (tx) =>
      tx.query(
        "UPDATE tenants SET stripe_customer_id = $2, updated_at = now() WHERE id = $1 AND stripe_customer_id IS NULL",
        [tenantId, checkout.customer],
      ),
    );
  }

  return true;
}

export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit("webhook", callerIp(request));
  if (limited) return limited;

  if (!isStripeConfigured() || !isWebhookConfigured()) {
    console.error("[stripe webhook] STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET absents.");
    return NextResponse.json({ error: "webhook_not_configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "missing_signature" }, { status: 400 });
  }

  // Corps BRUT, non parsé : toute transformation invalide la signature.
  const rawBody = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch (err) {
    // Signature invalide = requête non authentifiée. Aucun détail renvoyé.
    console.error(
      "[stripe webhook] signature rejetée",
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  // ── Idempotence ────────────────────────────────────────────────────────────
  //
  // L'idempotence porte sur le SUCCÈS, pas sur la réception : seul
  // `status = 'done'` vaut « déjà traité ». Une ligne restée en `processing`
  // (échec en cours de route) est reprise au rejeu suivant de Stripe.
  //
  // Le `WHERE` de la clause DO UPDATE est ce qui fait la distinction : si la
  // ligne est déjà `done`, aucune ligne n'est renvoyée et on s'arrête.
  const claimed = await withoutTenant((tx) =>
    tx.query<{ attempts: number }>(
      `INSERT INTO stripe_events (event_id, type, status, attempts)
       VALUES ($1, $2, 'processing', 1)
       ON CONFLICT (event_id) DO UPDATE
         SET attempts = stripe_events.attempts + 1
         WHERE stripe_events.status <> 'done'
       RETURNING attempts`,
      [event.id, event.type],
    ),
  );

  if (claimed.rowCount === 0) {
    console.info(`[stripe webhook] ${event.id} déjà traité avec succès, ignoré.`);
    return NextResponse.json({ received: true, duplicate: true });
  }

  const attempt = claimed.rows[0].attempts;
  if (attempt > 1) {
    console.warn(`[stripe webhook] ${event.id} : reprise, tentative ${attempt}.`);
  }

  /** Marque l'événement définitivement traité. */
  const markDone = (tenantId?: string) =>
    withoutTenant((tx) =>
      tx.query(
        `UPDATE stripe_events
            SET status = 'done', last_error = NULL, tenant_id = COALESCE($2, tenant_id)
          WHERE event_id = $1`,
        [event.id, tenantId ?? null],
      ),
    );

  if (!HANDLED.has(event.type)) {
    // Rien à faire, mais l'événement est bel et bien traité : le marquer évite de
    // le reprendre à chaque livraison.
    await markDone();
    return NextResponse.json({ received: true, handled: false });
  }

  try {
    // ── NØDE CAD (24/10/2026) ─────────────────────────────────────────────────
    //
    // L'abonnement NØDE IA de NØDE CAD est payé par une ADRESSE, pas par une
    // entreprise : ses événements n'ont ni `client_reference_id` d'entreprise ni
    // client Stripe connu de `tenants`. Ils sont reconnus et traités à part
    // (`lib/node-cad/abonnement.ts`), et s'arrêtent là. Un échec y suit la même
    // règle qu'ici : la ligne reste en `processing`, Stripe rejoue.
    if (await evenementNodeCad(event)) {
      await markDone();
      return NextResponse.json({ received: true, produit: "node-cad" });
    }

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.async_payment_failed": {
        const checkout = event.data.object as Stripe.Checkout.Session;
        const tenantId = checkout.client_reference_id;
        if (!tenantId) {
          console.error(`[stripe webhook] ${event.id} sans client_reference_id.`);
          break;
        }

        // Cas 1 : Achat d'une recharge de crédits IA (top-up)
        //
        // ⚠️  Une recharge ne retombe JAMAIS sur le cas des abonnements. Elle y
        //     retombait quand son nombre de crédits était illisible, et sortait
        //     sous le libellé « forfait indéterminable ».
        if (checkout.metadata?.type === "credit_pack") {
          if (await traiterRecharge(event, checkout, tenantId)) {
            await markDone(tenantId);
          }
          break;
        }

        // Les deux issues d'un paiement différé ne servent qu'aux recharges :
        // un abonnement suit ses factures (`invoice.*`) et son propre état
        // (`customer.subscription.*`). Rien à appliquer, donc traité.
        if (event.type !== "checkout.session.completed") {
          await markDone(tenantId);
          break;
        }

        // Cas 2 : Modification d'abonnement / forfait mensuel
        let plan: PlanId | null = null;
        let subscriptionId: string | null = null;
        let periodStart: number | null = null;
        let periodEnd: number | null = null;
        let interval: BillingInterval = "month";

        if (typeof checkout.subscription === "string") {
          subscriptionId = checkout.subscription;
          const subscription = await stripe().subscriptions.retrieve(subscriptionId);
          plan = planFromSubscription(subscription);
          interval = intervalFromSubscription(subscription);
          periodStart = subscription.items.data[0]?.current_period_start ?? null;
          periodEnd = subscription.items.data[0]?.current_period_end ?? null;
        }

        // Repli sur les métadonnées serveur seulement si le prix n'a rien donné
        // (tarif non configuré côté .env), et après validation.
        if (!plan && isPlanId(checkout.metadata?.plan)) {
          plan = checkout.metadata.plan;
        }

        if (!plan) {
          console.error(
            `[stripe webhook] ${event.id} : forfait indéterminable, aucun changement appliqué.`,
          );
          break;
        }

        if (typeof checkout.customer === "string") {
          await withTenant(tenantId, (tx) =>
            tx.query(
              "UPDATE tenants SET stripe_customer_id = $2, updated_at = now() WHERE id = $1",
              [tenantId, checkout.customer],
            ),
          );
        }

        // ⚠️  AVANT `applyPlan`, et l'ordre compte. `applyPlan` accorde les
        //     crédits et pose `credits_renewed_at` ; la périodicité doit déjà
        //     être en base à cet instant, sinon le déclencheur qui alimente
        //     `credits_annuels_lookup` ne verrait pas encore l'abonnement comme
        //     annuel, et le client attendrait un mois son premier
        //     renouvellement.
        await enregistrerPeriodicite(tenantId, interval);

        await applyPlan({
          tenantId,
          plan,
          subscriptionId,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          eventId: event.id,
        });

        // ⚠️  ACCROCHÉ ICI, ET PAS À `invoice.paid`. Le premier paiement produit
        //     les DEUX événements : brancher la bienvenue sur le second la
        //     ferait envoyer à chaque échéance mensuelle.
        //
        //     Après `applyPlan` : le message annonce un forfait actif, il ne
        //     doit donc pas partir avant qu'il le soit.
        await prevenir(tenantId, (d) => envoyerAbonnementActive(d, plan));

        await markDone(tenantId);
        break;
      }

      case "invoice.paid":
      case "customer.subscription.updated": {
        const object = event.data.object as
          | Stripe.Invoice
          | Stripe.Subscription;
        const customerId =
          typeof object.customer === "string" ? object.customer : null;
        if (!customerId) break;

        const tenantId = await tenantIdFromCustomer(customerId);

        let subscriptionId: string;
        if (event.type === "customer.subscription.updated") {
          subscriptionId = (object as Stripe.Subscription).id;
        } else {
          const origine = origineDeLaFacture(object);

          // ── Une facture qui ne vient pas d'un abonnement ───────────────────
          //
          // Celle d'une recharge de crédits, que Stripe émet après le paiement.
          // Elle ne dit rien de l'abonnement : rien à appliquer, donc traitée —
          // que l'entreprise soit connue ou non.
          //
          // ⚠️  AVANT l'effacement de `past_due_since`, et l'ordre compte.
          //     Depuis que les recharges sont rattachées au client Stripe de
          //     l'entreprise (12/10/2026), leur facture arrive ici avec une
          //     entreprise CONNUE : placée après, cette sortie laisserait une
          //     recharge de 10 € arrêter le compte à rebours d'un abonnement
          //     impayé.
          if (origine.nature === "autre") {
            await markDone(tenantId ?? undefined);
            break;
          }

          // ── Une facture dont l'origine ne se lit pas ───────────────────────
          //
          // ⚠️  Ni « abonnement », ni « autre chose » : on n'applique RIEN, et
          //     l'événement reste à reprendre. La clore ici ferait disparaître
          //     une échéance d'abonnement sans renouvellement — le jour où
          //     Stripe rendrait ses factures sous une forme que ce code ne
          //     connaît pas, plus aucun client ne serait renouvelé, en silence.
          if (origine.nature === "illisible") {
            console.error(
              `[stripe webhook] ${event.id} : facture dont l'origine ne se lit pas, aucun changement appliqué.`,
            );
            break;
          }
          subscriptionId = origine.abonnement;
        }

        if (!tenantId) {
          console.error(`[stripe webhook] client ${customerId} sans tenant connu.`);
          break;
        }

        const courant = await abonnementCourant(tenantId);

        // ── L'échéance payée de l'abonnement de l'entreprise solde l'impayé ──
        //
        // Tout de suite, avant de relire l'abonnement : si la suite s'arrête
        // (un prix que le catalogue ne reconnaît pas), le client qui vient de
        // payer ne doit pas voir son abonnement annulé dans trois jours.
        //
        // ⚠️  Seulement pour SON abonnement. L'échéance d'un autre abonnement
        //     du même client Stripe, qui ne serait pas en règle, n'arrête pas
        //     le compte à rebours de celui-ci.
        if (event.type === "invoice.paid" && concerneLAbonnementCourant(courant, subscriptionId)) {
          await solderLImpaye(tenantId);
        }

        const subscription = await stripe().subscriptions.retrieve(subscriptionId);
        const plan = planFromSubscription(subscription);
        if (!plan) {
          console.error(
            `[stripe webhook] ${event.id} : prix non reconnu, aucun changement appliqué.`,
          );
          break;
        }

        // Un abonnement qui n'est pas en règle n'applique pas son forfait.
        const suite = suiteDuWebhook(subscription.status);
        if (suite !== "appliquer") {
          // ⚠️  … et ne touche l'entreprise que si c'est le SIEN. Un autre
          //     abonnement du même client Stripe — une souscription abandonnée
          //     en route — ne retire rien : sans cette garde, il rétrograderait
          //     un espace dont le forfait a été accordé par l'exploitant.
          if (!concerneLAbonnementCourant(courant, subscription.id)) {
            console.warn(
              `[stripe webhook] ${event.id} : l'abonnement ${subscription.id} (${subscription.status}) ` +
                `n'est pas celui du tenant ${tenantId}, rien n'est retiré.`,
            );
            await markDone(tenantId);
            break;
          }

          // ── En RETARD de paiement : le délai de grâce décide, et lui seul ───
          //
          // ⚠️  Le défaut fermé le 13/10/2026. Stripe annonce `past_due` au
          //     moment même où il annonce l'échéance refusée ; ce cas
          //     rétrogradait aussitôt, et l'entreprise retombait en Freemium
          //     quelques minutes après le message « vous avez 3 jours ».
          //
          //     Rien n'est retiré, rien n'est appliqué non plus : un forfait
          //     supérieur dont le prorata n'est pas payé attend son paiement.
          //     Au bout du délai, la tâche de relance annule l'abonnement chez
          //     Stripe, et c'est l'annonce de sa fin qui rétrograde.
          if (suite === "attendre") {
            await ouvrirLeDelai(tenantId);
            console.warn(
              `[stripe webhook] ${event.id} : l'abonnement ${subscription.id} est en retard de paiement ` +
                `(${subscription.status}). Rien n'est retiré au tenant ${tenantId} : le délai de ` +
                `${JOURS_DE_GRACE} jours décide.`,
            );
            await markDone(tenantId);
            break;
          }

          await downgradeToFreemium(tenantId, event.id);
          await markDone(tenantId);
          break;
        }

        const debutDePeriode = subscription.items.data[0]?.current_period_start ?? null;
        const finDePeriode = subscription.items.data[0]?.current_period_end ?? null;

        // ── Un abonnement EN RÈGLE dont l'échéance est payée solde l'impayé ──
        //
        // ⚠️  Même quand ce n'était pas encore celui de l'entreprise : il le
        //     devient quelques lignes plus bas (`applyPlan`). Une entreprise en
        //     délai de grâce qui se réabonne par la caisse reçoit parfois cette
        //     échéance AVANT la fin de son parcours de paiement ; sans cet
        //     effacement, la tâche de relance annulerait dans trois jours
        //     l'abonnement qu'elle vient de payer.
        if (event.type === "invoice.paid") {
          await solderLImpaye(tenantId);
        }

        // Un changement de périodicité passe par ici (Stripe émet
        // `customer.subscription.updated`) : la base doit suivre, sans quoi un
        // client passé au mensuel continuerait d'être servi par la tâche
        // annuelle — ou l'inverse, bien plus grave.
        await enregistrerPeriodicite(tenantId, intervalFromSubscription(subscription));

        await applyPlan({
          tenantId,
          plan,
          subscriptionId,
          currentPeriodStart: debutDePeriode,
          currentPeriodEnd: finDePeriode,
          eventId: event.id,
        });

        // ── Le reçu ne part QUE pour un renouvellement ──────────────────────
        //
        // ⚠️  `billing_reason === "subscription_cycle"` est la seule condition
        //     qui distingue une échéance mensuelle du PREMIER paiement. Sans
        //     elle, un client qui souscrit recevrait deux messages en trente
        //     secondes : la bienvenue, puis un reçu de renouvellement pour un
        //     abonnement qui n'a rien renouvelé.
        //
        //     `customer.subscription.updated` passe aussi par cette branche et
        //     ne porte pas de `billing_reason` : le test l'écarte de lui-même,
        //     ce qui est correct — une montée en gamme n'est pas un
        //     renouvellement.
        if (
          event.type === "invoice.paid" &&
          (object as Stripe.Invoice).billing_reason === "subscription_cycle"
        ) {
          await prevenir(tenantId, (d) =>
            envoyerPaiementRecu(d, plan, finDePeriode ? new Date(finDePeriode * 1000) : null),
          );
        }

        await markDone(tenantId);
        break;
      }

      case "invoice.payment_failed": {
        const facture = event.data.object as Stripe.Invoice;
        const customerId =
          typeof facture.customer === "string" ? facture.customer : null;
        if (!customerId) break;

        const tenantId = await tenantIdFromCustomer(customerId);

        // ── Le délai de grâce est celui de l'ABONNEMENT ──────────────────────
        //
        // Une facture qui n'en vient pas ne l'ouvre pas. Les recharges étant
        // désormais rattachées au client Stripe de l'entreprise, une facture
        // de recharge en échec — si Stripe venait à en émettre une — lancerait
        // sans cette sortie le compte à rebours, puis l'annulation d'un
        // abonnement à jour de ses paiements.
        const origine = origineDeLaFacture(facture);
        if (origine.nature === "autre") {
          await markDone(tenantId ?? undefined);
          break;
        }
        // Une origine qui ne se lit pas : rien n'est ouvert, et l'événement
        // reste à reprendre (voir `invoice.paid`, plus haut).
        if (origine.nature === "illisible") {
          console.error(
            `[stripe webhook] ${event.id} : facture en échec dont l'origine ne se lit pas, aucun délai ouvert.`,
          );
          break;
        }

        if (!tenantId) {
          console.error(`[stripe webhook] client ${customerId} sans tenant connu.`);
          break;
        }

        // ⚠️  … et celui de l'abonnement que l'entreprise a AUJOURD'HUI. Le
        //     premier paiement raté d'une souscription qui n'a jamais abouti
        //     n'ouvre pas de compte à rebours sur un espace qui ne doit rien.
        if (!concerneLAbonnementCourant(await abonnementCourant(tenantId), origine.abonnement)) {
          console.warn(
            `[stripe webhook] ${event.id} : l'échéance impayée de l'abonnement ${origine.abonnement} ` +
              `n'est pas celle du tenant ${tenantId}, aucun délai ouvert.`,
          );
          await markDone(tenantId);
          break;
        }

        // Le compte à rebours part au PREMIER échec, pas au dernier : la
        // clause qui le garantit est dans `ouvrirLeDelai`.
        await ouvrirLeDelai(tenantId);

        console.warn(
          `[stripe webhook] ${event.id} : échéance impayée pour le tenant ${tenantId}. ` +
            `${JOURS_DE_GRACE} jours pour régulariser avant annulation.`,
        );

        // ── Le premier avis part TOUT DE SUITE, les relances suivront ────────
        //
        // ⚠️  Il n'est envoyé qu'au PREMIER échec de l'épisode. Stripe réessaie
        //     plusieurs fois une même échéance : sans cette condition, le client
        //     recevrait le même avertissement à chaque tentative.
        //
        //     La condition est lue sur la BASE et non sur l'événement :
        //     `ouvrirLeDelai` n'a écrit que la première fois, donc comparer la
        //     date au « maintenant » de cette requête distingue le premier
        //     échec des suivants.
        const premier = await withTenant(tenantId, async (tx) => {
          const { rows } = await tx.query<{ recent: boolean }>(
            `SELECT past_due_since > now() - interval '2 minutes' AS recent
               FROM tenants WHERE id = $1`,
            [tenantId],
          );
          return rows[0]?.recent === true;
        });

        if (premier) {
          const limite = new Date(Date.now() + JOURS_DE_GRACE * 86_400_000);
          await prevenir(tenantId, (d) => envoyerPaiementEchoue(d, limite));
        }

        await markDone(tenantId);
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId =
          typeof subscription.customer === "string" ? subscription.customer : null;
        if (!customerId) break;

        const tenantId = await tenantIdFromCustomer(customerId);
        if (!tenantId) {
          console.error(`[stripe webhook] client ${customerId} sans tenant connu.`);
          break;
        }

        // ⚠️  La fin d'un abonnement ne rétrograde que si c'était CELUI de
        //     l'entreprise. Stripe annonce aussi la fin d'une souscription
        //     jamais aboutie ; elle ne doit rien retirer à personne.
        if (!concerneLAbonnementCourant(await abonnementCourant(tenantId), subscription.id)) {
          console.warn(
            `[stripe webhook] ${event.id} : l'abonnement supprimé ${subscription.id} ` +
              `n'est pas celui du tenant ${tenantId}, rien n'est retiré.`,
          );
          await markDone(tenantId);
          break;
        }

        await downgradeToFreemium(tenantId, event.id);
        await markDone(tenantId);
        break;
      }
    }

    // ── Ce qui sort d'ici sans `markDone` reste `processing`, à dessein ──────
    //
    // `done` : tout ce que l'événement demandait est appliqué — ou il ne
    // demandait rien (la facture d'une recharge, un paiement différé encore en
    // attente, un abonnement qui n'est pas celui de l'entreprise). Un renvoi du
    // même événement depuis Stripe est alors ignoré : aucun reçu ne repart,
    // aucune rétrogradation ne rejoue.
    //
    // ⚠️  Les chemins réussis ne le marquaient pas tous : `invoice.paid`,
    //     `customer.subscription.updated`, `invoice.payment_failed` et
    //     `customer.subscription.deleted` sortaient d'ici après avoir tout
    //     appliqué, et leur ligne restait `processing` pour toujours. Un
    //     renvoi manuel les retraitait.
    //
    // `processing` : l'événement n'a pas été mené au bout, pour une cause qui
    // se corrige de NOTRE côté — client Stripe sans entreprise connue, prix
    // non reconnu, forfait indéterminable, recharge ou facture illisible. La
    // ligne reste visible, et l'événement se renvoie depuis Stripe une fois la
    // cause corrigée.
    //
    // ⚠️  « Pas mené au bout » ne veut pas dire « rien de fait » : une échéance
    //     payée au prix non reconnu a déjà arrêté le compte à rebours de
    //     l'impayé avant de s'arrêter. Et un renvoi REJOUE le traitement
    //     entier : il réapplique le forfait d'après l'abonnement tel qu'il est
    //     chez Stripe au moment du renvoi, pas tel qu'il était le jour de
    //     l'événement. Les crédits compris, eux, ne sont remis à plein que si
    //     la période en cours n'a pas encore été servie
    //     (`ops/PAIEMENTS-STRIPE.md`).
    return NextResponse.json({ received: true });
  } catch (error) {
    // La ligne reste en `processing` : le rejeu de Stripe la reprendra. C'est
    // exactement ce qui manquait avant — l'échec était indistinguable du succès.
    const message = error instanceof Error ? error.message : String(error);
    await withoutTenant((tx) =>
      tx.query("UPDATE stripe_events SET last_error = $2 WHERE event_id = $1", [
        event.id,
        message.slice(0, 2000),
      ]),
    ).catch(() => {});

    console.error(`[stripe webhook] échec de traitement ${event.id}`, error);
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}

/**
 * Rétrogradation en Freemium.
 *
 * ── Comportement retenu pour le sur-effectif ─────────────────────────────────
 *
 * Un tenant Pro Business (20 sièges) qui repasse en Freemium (2 sièges) se
 * retrouve en sur-effectif. Les comptes excédentaires sont DÉSACTIVÉS, du plus
 * récent au plus ancien, et le Dirigeant est toujours conservé.
 *
 * Le choix est explicite : ni blocage total (l'entreprise perdrait l'accès à ses
 * propres données), ni tolérance silencieuse (le plafond ne voudrait plus rien
 * dire). La désactivation est réversible — remonter de forfait puis réactiver les
 * comptes rend l'accès sans perte de données.
 */
/**
 * Ramène le nombre de comptes actifs sous le plafond du forfait.
 *
 * ── Désactiver, JAMAIS supprimer ────────────────────────────────────────────
 *
 * Décision de Matthias, et elle est juste : un compte désactivé garde son
 * historique, ses fiches, ses documents. Remonter de forfait puis le réactiver
 * rend l'accès sans aucune perte. Une suppression serait irréversible pour une
 * décision — la rétrogradation — qui est souvent temporaire, parfois subie
 * (un paiement qui échoue), et parfois une erreur.
 *
 * ── L'ordre de sortie ───────────────────────────────────────────────────────
 *
 * Les Dirigeants d'abord dans le tri, donc jamais désactivés : une entreprise
 * qui perdrait l'accès de son Dirigeant ne pourrait plus ni repayer, ni
 * réactiver qui que ce soit. Ensuite les plus ANCIENS sont conservés — les
 * derniers arrivés sont les premiers désactivés.
 *
 * ── Pourquoi cette fonction est extraite ────────────────────────────────────
 *
 * Elle ne servait qu'au passage en Freemium. Un Pro Business (20 sièges) qui
 * redescendait en Starter (7) gardait donc ses 20 comptes actifs : le plafond
 * était mis à jour en base et ne s'appliquait à personne. `applyPlan` l'appelle
 * désormais aussi.
 */
async function downgradeToFreemium(tenantId: string, eventId: string): Promise<void> {
  // ── LA CAUSE EST LUE EN PREMIER, ET C'EST OBLIGATOIRE ────────────────────
  //
  // Deux chemins mènent ici : le client a résilié depuis le portail, ou la tâche
  // de relance a annulé son abonnement faute de paiement. Le message n'est pas
  // le même — dire « bien résilié » à quelqu'un qu'on vient de couper pour
  // impayé serait à la fois faux et blessant.
  //
  // ⚠️  La distinction repose sur `past_due_since`, que cette fonction EFFACE
  //     quelques lignes plus bas. La lire après l'effacement rendrait toujours
  //     « faux », et tout impayé passerait pour une résiliation volontaire. Le
  //     défaut serait invisible : le message part, il est bien formé, il est
  //     simplement le mauvais.
  //
  // ── … et OÙ elle retombe (16/10/2026) ───────────────────────────────────
  //
  // En Freemium, gratuit, pour une entreprise inscrite avant la fin du
  // gratuit (`gratuit_garanti`) ; SANS FORFAIT pour les autres. Sans cette
  // distinction, résilier un Essentiel payant ouvrait le Freemium pour
  // toujours.
  const { impaye, cible } = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ du: boolean; gratuit_garanti: boolean }>(
      "SELECT past_due_since IS NOT NULL AS du, gratuit_garanti FROM tenants WHERE id = $1",
      [tenantId],
    );
    return {
      impaye: rows[0]?.du === true,
      // Ligne illisible : le cas le moins coûteux — fermer, jamais ouvrir.
      cible: forfaitApresAbonnement(rows[0]?.gratuit_garanti === true),
    };
  });

  // Le forfait, les crédits, le plafond de sièges et le retrait des rôles Frappe
  // passent par la MÊME fonction que la montée. Le plafond de sièges y était
  // recopié : deux implémentations du même geste, dont l'une aurait fini par
  // corriger un défaut que l'autre garderait.
  const rapport = await appliquerForfait({
    tenantId,
    plan: cible,
    ref: `stripe_event:${eventId}`,
    // Le libellé du journal des crédits garde son nom d'origine pour le
    // Freemium : les lignes passées restent comparables aux suivantes.
    raison: cible === "freemium" ? "stripe:downgrade_freemium" : "stripe:fin_abonnement",
    // ⚠️  Le lien d'abonnement est EFFACÉ, pas conservé. Un `null` passé sans ce
    //     drapeau le garderait (COALESCE), et la tâche de relance retenterait
    //     indéfiniment d'annuler un abonnement déjà supprimé chez Stripe.
    effacerAbonnement: true,
    origine: "stripe",
  });

  // `past_due_since = NULL` : la créance est SOLDÉE par la rétrogradation. Sans
  // cet effacement, la ligne restait dans `past_due_lookup` et la tâche
  // d'annulation retentait à chaque passage sur un dossier pourtant clos.
  //
  // Posé APRÈS `appliquerForfait`, qui ne connaît pas cette colonne : elle est
  // propre au recouvrement, donc à Stripe, et n'a rien à faire dans le module
  // partagé.
  await withTenant(tenantId, (tx) =>
    tx.query(
      "UPDATE tenants SET past_due_since = NULL, updated_at = now() WHERE id = $1",
      [tenantId],
    ),
  );

  console.warn(
    `[stripe] tenant=${tenantId} rétrogradé (${cible}) : ${rapport.accesMisAJour} accès réduits, ` +
      `${rapport.siegesDesactives} siège(s) désactivé(s)`,
  );

  await prevenir(tenantId, (d) => envoyerAbonnementResilie(d, impaye ? "impaye" : "demande", cible));
}
