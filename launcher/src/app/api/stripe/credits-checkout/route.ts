import type Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import { withTenant } from "@/lib/db/tenant";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { CREDIT_PACKS, type CreditPackId } from "@/config/credit-packs";
import { piedDeFacture } from "@/config/legal";
import {
  isStripeConfigured,
  ouvrirPaiementAvecClient,
  stripe,
  stripeEnvironmentProblem,
  taxOptions,
} from "@/lib/billing/stripe";
import { addCredits } from "@/lib/credits/credits-service";

/**
 * POST /api/stripe/credits-checkout — Achat d'une recharge de crédits IA.
 * 
 * Si Stripe est configuré, ouvre une session de paiement Stripe Checkout (mode "payment").
 * Si Stripe n'est pas encore configuré (mode développement / démo local),
 * simule la recharge directe du pool de crédits du tenant avec traçabilité.
 */
export async function POST(request: NextRequest) {
  // ── Dirigeant seul ────────────────────────────────────────────────────────
  //
  // Un achat engage l'entreprise. `requireSession()` laissait n'importe quel
  // collaborateur ouvrir un paiement au nom de sa société.
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  // ── Limitation de débit ───────────────────────────────────────────────────
  //
  // Absente jusqu'ici : la route pouvait être appelée en boucle. C'est ce qui
  // transformait le défaut ci-dessous en épuisement instantané, et ce qui
  // permettrait, Stripe branché, d'ouvrir des centaines de sessions de paiement.
  const limited = await enforceRateLimit("purchase", session.tenantId);
  if (limited) return limited;

  // ⚠️  `demoSimulation` a été RETIRÉ du contrat.
  //
  // Il était lu ici et déclenchait, à lui seul, un crédit gratuit :
  //
  //     if (!isStripeConfigured() || body.demoSimulation) { addCredits(...) }
  //
  // Autrement dit, n'importe quel compte authentifié — y compris Freemium —
  // s'octroyait le pack de son choix en envoyant un drapeau depuis la console de
  // son navigateur, MÊME EN PRODUCTION avec Stripe correctement configuré, le
  // `||` court-circuitant la vérification.
  //
  // Mesuré avant correction : solde passé de 200 à 150 200 crédits en cinq
  // requêtes (5 × pack 30 000, soit 1 000 € HT), sans aucune limitation.
  //
  // Le mode simulation reste possible, mais il est désormais décidé par le
  // SERVEUR seul : il ne s'active que si Stripe n'est pas configuré.
  const body = (await request.json().catch(() => ({}))) as { packId?: string };

  if (!body.packId || !(body.packId in CREDIT_PACKS)) {
    return NextResponse.json({ error: "Pack de crédits inconnu." }, { status: 400 });
  }

  const pack = CREDIT_PACKS[body.packId as CreditPackId];
  const baseUrl = process.env.NODE_OS_PUBLIC_URL ?? "http://localhost:8899";

  // ── ⚠️ Le retour Stripe doit viser l'espace DU CLIENT ──────────────────────
  //
  // `NODE_OS_PUBLIC_URL` est l'adresse RACINE : aucun site Frappe n'y répond, et
  // le cookie `sid` — posé sans attribut `Domain` — n'y est jamais renvoyé. Le
  // client y arrivait DÉCONNECTÉ, juste après avoir payé.
  const entreprise = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      frappe_site: string | null;
      stripe_customer_id: string | null;
    }>(
      "SELECT frappe_site, stripe_customer_id FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0] ?? null;
  });
  const site = entreprise?.frappe_site ?? null;
  const retour = (chemin: string) =>
    site ? tenantUrl(site, chemin) : `${baseUrl}${chemin}`;

  // Mode simulation : UNIQUEMENT quand Stripe n'est pas configuré, c'est-à-dire
  // en développement. Aucune entrée du client n'intervient dans cette décision.
  if (!isStripeConfigured()) {
    const ref = `demo_topup_${pack.id}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const result = await addCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      amount: pack.credits,
      // ⚠️  `credit_transactions.reason` est un VARCHAR(64).
      //
      // Un libellé plus long fait échouer l'INSERT en 22001 (« string data,
      // right truncation ») — donc un 500 opaque à l'appelant, alors que la
      // recharge semblait légitime. Le détail complet appartient aux logs, pas
      // à cette colonne.
      reason: `Recharge ${pack.id} (simulation)`,
      ref,
    });

    return NextResponse.json({
      success: true,
      demoMode: true,
      creditsAdded: pack.credits,
      balanceAfter: result.balanceAfter,
      message: `Votre compte a été crédité de +${pack.credits.toLocaleString("fr-FR")} crédits (Mode Test NØDE OS).`,
    });
  }

  const envProblem = stripeEnvironmentProblem();
  if (envProblem) {
    console.error(`[stripe credits] ${envProblem}`);
    return NextResponse.json(
      { error: "billing_misconfigured", message: envProblem },
      { status: 503 },
    );
  }

  const stripePriceId = process.env[pack.stripePriceEnvVar];

  try {
    // ⚠️  Le vrai type de Stripe, et non `any`. Il était `any` : une clé mal
    //     orthographiée passait sans un mot, et l'erreur n'arrivait qu'à
    //     l'appel — chez le client, sur un écran de paiement.
    const checkoutOptions: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      // ── La carte, et elle seule ───────────────────────────────────────────
      //
      // Une recharge promet ses crédits tout de suite, et l'écran le dit au
      // retour du paiement. Un moyen de paiement différé (prélèvement SEPA,
      // virement) ne permettrait de les livrer qu'une fois l'argent acquis,
      // des jours plus tard — ou jamais, s'il est rejeté.
      //
      // ⚠️  Sans cette liste, Stripe propose ce qui est activé dans son tableau
      //     de bord, et prévient qu'il peut en activer d'autres de lui-même :
      //     la règle ne tiendrait qu'à un réglage que le code ne voit pas. Le
      //     webhook, de son côté, ne livre de toute façon que ce qui est payé.
      payment_method_types: ["card"],
      client_reference_id: session.tenantId,
      metadata: {
        type: "credit_pack",
        tenantId: session.tenantId,
        userId: session.userId,
        packId: pack.id,
        credits: pack.credits.toString(),
      },
      success_url: retour(`/ia/credits?checkout=success&pack=${pack.id}`),
      cancel_url: retour("/ia/credits?checkout=cancelled"),
      // Achat ponctuel : Stripe n'émet une facture que si on la demande. Sans
      // cela, le client n'a qu'un reçu de carte — insuffisant pour sa
      // comptabilité, et impossible d'y porter la mention légale.
      invoice_creation: {
        enabled: true,
        // Le pied COMPLET (EI, SIRET, 293 B, pénalités) : passé ici, il
        // remplace le pied par défaut posé dans Stripe — voir `piedDeFacture`.
        invoice_data: { footer: piedDeFacture() },
      },
    };

    if (stripePriceId) {
      checkoutOptions.line_items = [{ price: stripePriceId, quantity: 1 }];
    } else {
      // Tarif ad-hoc basé sur la configuration du pack si le Price ID spécifique n'est pas renseigné dans .env
      checkoutOptions.line_items = [
        {
          price_data: {
            currency: "eur",
            product_data: {
              name: `NØDE OS - ${pack.name} (+${pack.credits.toLocaleString("fr-FR")} Crédits IA)`,
              description: pack.description,
            },
            unit_amount: pack.priceEur * 100, // centimes
          },
          quantity: 1,
        },
      ];
    }

    // ── Le client Stripe de l'entreprise, jamais un nouveau ──────────────────
    //
    // ⚠️  `invoice_creation` EXIGE un client (référence de l'API,
    //     `customer_creation`) : avec `customer_email` seul, Stripe en crée un
    //     neuf à CHAQUE recharge, et rien ne le gardait — le 12/10/2026, une
    //     recharge avait été payée et aucune entreprise ne portait
    //     d'identifiant client. Les factures d'une même entreprise se
    //     dispersent alors sur autant de fiches, hors de portée du portail de
    //     facturation.
    //
    //     Même règle que pour les abonnements (`api/stripe/checkout`) : le
    //     client connu est réutilisé ; à défaut, Stripe en crée un, que le
    //     webhook enregistre une fois le paiement abouti.
    //
    // Les taxes : sans effet tant que l'éditeur est en franchise
    // (cf. config/legal.ts) — `taxOptions` rend alors un objet vide.
    //
    // ── Un identifiant périmé ne doit pas fermer la caisse ──────────────────
    //
    // Le client a pu être supprimé depuis le tableau de bord de Stripe. Le
    // paiement s'ouvre alors comme avant, sans lui, plutôt que de refuser une
    // vente ; l'identifiant en base n'est PAS touché — c'est peut-être celui
    // d'un abonnement, et l'effacer sur la foi d'une erreur couperait
    // l'entreprise de ses renouvellements.
    //
    // ⚠️  Une chaîne vide en base n'est pas un client : elle vaut « aucun ».
    //     Et UN seul test décide ensuite de `customer` et de ce que les taxes
    //     envoient — deux tests différents laisseraient partir
    //     `customer_update` sans `customer`, que Stripe refuse.
    const checkoutSession = await ouvrirPaiementAvecClient(
      entreprise?.stripe_customer_id || null,
      (client) =>
        stripe().checkout.sessions.create({
          ...checkoutOptions,
          ...(client !== null ? { customer: client } : { customer_email: session.email }),
          ...taxOptions({ clientExistant: client !== null }),
        }),
      () =>
        console.error(
          `[stripe credits] le client Stripe enregistré pour l'entreprise ${session.tenantId} ` +
            "est inconnu de Stripe : paiement ouvert sans lui. Identifiant à vérifier.",
        ),
    );

    return NextResponse.json({ url: checkoutSession.url });
  } catch (error) {
    console.error("[stripe credits checkout error]", error);
    return NextResponse.json(
      {
        error: "checkout_failed",
        message:
          error instanceof Error && error.message
            ? error.message
            : "Ouverture du paiement Stripe impossible.",
      },
      { status: 502 },
    );
  }
}
