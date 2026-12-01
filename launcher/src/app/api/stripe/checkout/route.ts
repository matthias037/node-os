import type Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { activeSeats } from "@/lib/tenancy/provisioning";
import {
  REMISE_PREMIER_MOIS,
  isBillingInterval,
  isPlanId,
  planOf,
  tranchesPourPeriodicite,
  type BillingInterval,
} from "@/config/plans";
import {
  isStripeConfigured,
  priceIdForPlan,
  stripe,
  stripeEnvironmentProblem,
  taxOptions,
} from "@/lib/billing/stripe";
import { ecartDePrix } from "@/lib/billing/tranches-stripe";
import { ecartDeRemise, premierMoisOffert } from "@/lib/billing/premier-mois";
import {
  abonnementInconnuDeStripe,
  lienDeLEcheance,
  suiteDeLaCaisse,
} from "@/lib/billing/abonnement";

/**
 * POST /api/stripe/checkout — ouvre une session de paiement pour un forfait.
 *
 * Réservé au Dirigeant : c'est un engagement financier pour l'entreprise.
 *
 * ⚠️  Cette route ne modifie PAS le forfait. Elle ouvre seulement le paiement.
 *     Le forfait n'est appliqué qu'à réception du webhook
 *     `checkout.session.completed`, dont la signature est vérifiée. Appliquer le
 *     forfait ici reviendrait à faire confiance au navigateur — c'est-à-dire à
 *     reproduire exactement la faille corrigée.
 */
export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error: "billing_unavailable",
        message:
          "Le paiement n'est pas configuré sur cette instance. Aucun forfait payant ne peut être attribué.",
      },
      { status: 503 },
    );
  }

  const envProblem = stripeEnvironmentProblem();
  if (envProblem) {
    // Refus franc : mieux vaut aucun paiement qu'un paiement dans le mauvais mode.
    console.error(`[stripe] ${envProblem}`);
    return NextResponse.json(
      { error: "billing_misconfigured", message: envProblem },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    plan?: string;
    interval?: string;
  };

  if (!isPlanId(body.plan)) {
    return NextResponse.json({ error: "Forfait inconnu." }, { status: 400 });
  }
  const plan = body.plan;

  // ⚠️  La périodicité demandée n'est qu'une INTENTION. Ce qui fera foi, côté
  //     forfait comme côté crédits, est le PRIX réellement payé, relu par le
  //     webhook. Ici elle ne sert qu'à choisir quel prix présenter.
  //
  //     Une valeur absente ou fantaisiste retombe sur le mensuel : c'est le
  //     comportement d'avant, et le moins cher pour le client à l'instant du
  //     clic — jamais l'inverse.
  const interval: BillingInterval = isBillingInterval(body.interval)
    ? body.interval
    : "month";

  // Ni le Freemium (gratuit, plus proposé), ni l'état « sans forfait » ne se
  // paient : il n'y a rien à vendre.
  if (plan === "freemium" || plan === "en_attente") {
    return NextResponse.json(
      { error: `Le forfait ${planOf(plan).labelFr} ne se souscrit pas en ligne.` },
      { status: 400 },
    );
  }
  // Essentiel se paie au mois : son premier mois est à 1 €, et il n'a pas de
  // prix annuel. Le dire plutôt que de répondre « pas encore configuré ».
  if (interval === "year" && planOf(plan).mensuelSeulement) {
    return NextResponse.json(
      {
        error: "mensuel_seulement",
        message: `Le forfait ${planOf(plan).labelFr} se paie au mois. Choisissez le paiement mensuel.`,
      },
      { status: 400 },
    );
  }
  if (plan === "enterprise") {
    return NextResponse.json(
      {
        error: "quote_required",
        message: "Le forfait Enterprise est établi sur devis. Contactez-nous.",
      },
      { status: 400 },
    );
  }

  const priceId = priceIdForPlan(plan, interval);
  if (!priceId) {
    // ⚠️  Aucun repli sur le prix mensuel. Facturer au mois quelqu'un à qui l'on
    //     vient d'annoncer deux mois offerts serait le pire des deux mondes : il
    //     paierait plus cher que promis, sans rien qui le lui dise.
    return NextResponse.json(
      {
        error: "price_not_configured",
        message:
          interval === "year"
            ? `Le paiement annuel du forfait ${planOf(plan).labelFr} n'est pas encore configuré. Choisissez le paiement mensuel.`
            : `Aucun tarif Stripe configuré pour le forfait ${planOf(plan).labelFr}.`,
      },
      { status: 503 },
    );
  }

  // ── Le prix que Stripe encaissera est-il celui que la page affiche ? ─────
  //
  // Le prix AFFICHÉ vient de `config/plans.ts` ; le prix ENCAISSÉ, d'un
  // identifiant Stripe rangé dans le `.env` du serveur. Rien ne les reliait.
  // Une hausse de tarif déployée sans ses nouveaux prix Stripe aurait affiché
  // 35 € et encaissé 29 ; l'inverse — les prix posés avant le code — aurait
  // affiché 29 et encaissé 35, c'est-à-dire prélevé un client de PLUS que ce
  // qu'on lui a montré. Relevé le 18/09/2026, en préparant la première hausse.
  //
  // On compare donc avant d'ouvrir le paiement, et l'on REFUSE en cas d'écart :
  // une caisse fermée dix minutes vaut mieux qu'un prélèvement faux.
  // Depuis le 29/09/2026 : une GRILLE par tranches, pas un montant unique.
  const attendu = tranchesPourPeriodicite(plan, interval);

  // ── La valeur a-t-elle seulement la FORME d'un identifiant de prix ? ───────
  //
  // Le 18/09/2026, une clé secrète `sk_live_…` s'est retrouvée dans
  // `STRIPE_PRICE_STARTER` (collée dans le mauvais champ d'une saisie masquée).
  // Sans ce contrôle, la ligne suivante l'envoyait à Stripe comme identifiant,
  // et le message d'erreur de Stripe — qui RÉPÈTE l'identifiant reçu — la
  // renvoyait droit dans les journaux du conteneur.
  //
  // On ne journalise donc JAMAIS la valeur, ni ici ni plus bas : seulement le
  // nom de la variable fautive et ce qu'on attendait d'elle.
  if (!/^price_[A-Za-z0-9]+$/.test(priceId)) {
    console.error(
      `[stripe] La variable de prix du forfait ${plan}/${interval} ne contient pas un identifiant ` +
        "de prix (attendu : price_…). Valeur NON journalisée. À corriger avec ops/set-vps-keys.sh.",
    );
    return NextResponse.json(
      { error: "price_malformed", message: "Le paiement est momentanément indisponible pour ce forfait. Écrivez-nous." },
      { status: 503 },
    );
  }

  try {
    // `expand: ["tiers"]` : sans lui, Stripe ne renvoie pas les tranches d'un
    // prix « tiered », et la comparaison ne verrait qu'une grille vide.
    const prix = await stripe().prices.retrieve(priceId, { expand: ["tiers"] });
    const ecart = ecartDePrix(prix, attendu, interval);
    if (ecart !== null) {
      console.error(
        `[stripe] ÉCART DE PRIX — ${plan}/${interval} (${priceId}) : ${ecart}. ` +
          "Paiement refusé. Relancer scripts/stripe-setup.mjs puis poser les variables STRIPE_PRICE_* du serveur.",
      );
      return NextResponse.json(
        {
          error: "price_mismatch",
          message:
            "Ce tarif est en cours de mise à jour : le paiement est momentanément fermé pour ce forfait. Réessayez dans quelques minutes, ou écrivez-nous.",
        },
        { status: 503 },
      );
    }
  } catch (err) {
    // ⚠️  PAS `err.message` : Stripe y recopie l'identifiant qu'on lui a soumis
    //     (« No such price: '…' »). Le type et le code suffisent au diagnostic.
    const e = err as { type?: string; code?: string; statusCode?: number };
    console.error(
      `[stripe] lecture du prix impossible pour ${plan}/${interval} : ` +
        `${e.type ?? "erreur"} ${e.code ?? ""} ${e.statusCode ?? ""}`.trim(),
    );
    return NextResponse.json(
      { error: "price_unreadable", message: "Le paiement est momentanément indisponible. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  // On facture les sièges réellement occupés. Le client ne choisit pas la
  // quantité : elle est comptée en base.
  const seats = Math.max(1, await activeSeats(session.tenantId));

  // ── ⚠️ Les retours Stripe doivent viser l'espace DU CLIENT ─────────────────
  //
  // `NODE_OS_PUBLIC_URL` est l'adresse RACINE de la plateforme. Aucun site
  // Frappe n'y répond : la session d'un client vit sur son sous-domaine, et le
  // cookie `sid` est posé sans attribut `Domain` — il n'est donc jamais renvoyé
  // à la racine.
  //
  // Résultat constaté : le client payait, Stripe le renvoyait sur la racine, et
  // il s'y retrouvait DÉCONNECTÉ — juste après avoir donné son argent. Le pire
  // moment possible pour perdre son utilisateur.
  const site = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ frappe_site: string | null }>(
      "SELECT frappe_site FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0]?.frappe_site ?? null;
  });
  // Sans site (tenant d'héritage), on retombe sur l'adresse racine : c'est le
  // comportement d'avant, et il n'y a rien de mieux à proposer.
  const retour = (chemin: string) =>
    site ? tenantUrl(site, chemin) : `${process.env.NODE_OS_PUBLIC_URL ?? ""}${chemin}`;

  // ── Ce tenant a-t-il DÉJÀ un abonnement ? ──────────────────────────────────
  //
  // Question vitale, et qui n'était pas posée. Sans elle, un client au Starter
  // qui cliquait sur « Pro Business » ouvrait une SECONDE session de paiement :
  // Stripe créait un second abonnement, et le client était prélevé 29 € ET
  // 69 € par siège, chaque mois, sans que rien ne le signale.
  //
  // Un changement de forfait n'est pas un nouvel achat : c'est la modification
  // de l'abonnement existant. Stripe la facture au prorata tout seul.
  const existant = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
    }>(
      "SELECT stripe_customer_id, stripe_subscription_id FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0] ?? null;
  });

  // ── … et dans quel ÉTAT est-il, chez Stripe ? ───────────────────────────────
  //
  // ⚠️  Le défaut fermé le 13/10/2026. Cette route ne modifiait l'abonnement
  //     que s'il était en règle, et ouvrait une souscription NEUVE dans tous
  //     les autres cas — un retard de paiement, mais aussi une simple panne
  //     de lecture, ou une modification refusée. L'ancien abonnement restait
  //     vivant chez Stripe : le client finissait prélevé deux fois.
  //
  //     Une souscription neuve ne s'ouvre plus que si Stripe dit l'ancien
  //     abonnement FINI, ou inexistant (`lib/billing/abonnement.ts`). Dans le
  //     doute, on n'ouvre rien, et on le dit.
  if (existant?.stripe_subscription_id) {
    let abonnement: Stripe.Subscription | null = null;
    try {
      // `expand` : l'échéance impayée est lue avec l'abonnement, pour pouvoir
      // y envoyer le client sans un second appel.
      abonnement = await stripe().subscriptions.retrieve(existant.stripe_subscription_id, {
        expand: ["latest_invoice"],
      });
    } catch (error) {
      if (!abonnementInconnuDeStripe(error)) {
        // ⚠️  PAS `error` entier : même règle que pour le prix, plus haut.
        const e = error as { type?: string; code?: string; statusCode?: number };
        console.error(
          "[stripe checkout] abonnement existant illisible, aucun paiement ouvert : " +
            `${e.type ?? "erreur"} ${e.code ?? ""} ${e.statusCode ?? ""}`.trim(),
        );
        return NextResponse.json(
          {
            error: "subscription_unreadable",
            message: "Votre abonnement n'a pas pu être relu. Réessayez dans un instant.",
          },
          { status: 502 },
        );
      }
      // Supprimé chez Stripe (à la main, ou base restaurée) : une souscription
      // neuve est juste, plutôt que de bloquer le client.
      console.warn("[stripe checkout] abonnement existant inconnu de Stripe : souscription neuve.");
    }

    const suite = abonnement ? suiteDeLaCaisse(abonnement.status) : "souscrire";

    if (abonnement && suite === "modifier") {
      try {
        const ligne = abonnement.items.data[0];
        if (!ligne) throw new Error("abonnement sans ligne de facturation");

        await stripe().subscriptions.update(existant.stripe_subscription_id, {
          items: [{ id: ligne.id, price: priceId, quantity: seats }],
          // Le client paie immédiatement la différence, au prorata des jours
          // restants. Sans cela, une montée de forfait serait gratuite jusqu'à
          // la prochaine échéance.
          proration_behavior: "always_invoice",
          metadata: { tenantId: session.tenantId, plan, interval },
        });
      } catch (error) {
        // ⚠️  Jamais de repli sur une souscription neuve : l'abonnement est en
        //     règle, en ouvrir un second le doublerait.
        const e = error as { type?: string; code?: string; statusCode?: number; message?: string };
        console.error(
          "[stripe checkout] modification de l'abonnement refusée : " +
            `${e.type ?? e.message ?? "erreur"} ${e.code ?? ""} ${e.statusCode ?? ""}`.trim(),
        );
        return NextResponse.json(
          {
            error: "subscription_update_failed",
            message:
              "Le changement de forfait n'a pas abouti, et rien n'a été prélevé. Réessayez dans un instant, ou écrivez-nous.",
          },
          { status: 502 },
        );
      }

      // Le forfait n'est PAS appliqué ici : c'est le webhook
      // `customer.subscription.updated`, signature vérifiée, qui fait foi.
      // Même règle que pour une première souscription.
      return NextResponse.json({
        url: retour("/settings/billing?checkout=updated"),
        updated: true,
      });
    }

    if (suite === "regulariser") {
      // Une échéance est impayée : on la règle, on n'en ouvre pas une autre.
      // Le forfait, lui, ne change pas tant qu'elle ne l'est pas.
      const lien = abonnement ? lienDeLEcheance(abonnement.latest_invoice) : null;
      return NextResponse.json(
        {
          error: "echeance_impayee",
          message: lien
            ? "Votre dernière échéance n'a pas été réglée. Réglez-la d'abord : votre forfait est gardé, et vous pourrez en changer aussitôt après."
            : "Votre dernière échéance n'a pas été réglée. Mettez votre moyen de paiement à jour depuis « Gérer mon abonnement » : votre forfait est gardé.",
          ...(lien ? { url: lien } : {}),
        },
        { status: 409 },
      );
    }

    if (suite === "patienter") {
      return NextResponse.json(
        {
          error: "paiement_en_cours",
          message:
            "Un paiement est déjà en cours pour votre abonnement. Attendez son issue avant d'en ouvrir un autre, ou écrivez-nous.",
        },
        { status: 409 },
      );
    }

    if (suite === "verifier") {
      console.error(
        `[stripe checkout] abonnement dans un état non prévu (${abonnement?.status}) : aucun paiement ouvert.`,
      );
      return NextResponse.json(
        {
          error: "abonnement_a_verifier",
          message: "Votre abonnement demande une vérification de notre part avant tout changement. Écrivez-nous.",
        },
        { status: 409 },
      );
    }
    // « souscrire » : l'abonnement est fini pour de bon, ou n'existe plus.
  }

  // ── Le premier mois d'Essentiel à 1 € (16/10/2026) ─────────────────────────
  //
  // Une fois par entreprise : on demande à Stripe si son client a déjà eu un
  // abonnement, quel qu'en soit l'état. La remise est relue avant d'être posée,
  // et la caisse REFUSE si elle ne dit pas « 9 €, une fois » : sans elle, on
  // prélèverait 10 € à qui l'on vient d'annoncer 1 €.
  let remise: { coupon: string } | null = null;
  if (plan === "essentiel") {
    try {
      const dejaAbonne = existant?.stripe_customer_id
        ? (await stripe().subscriptions.list({ customer: existant.stripe_customer_id, status: "all", limit: 1 }))
            .data.length > 0
        : false;
      if (premierMoisOffert(plan, dejaAbonne)) {
        const ecart = ecartDeRemise(await stripe().coupons.retrieve(REMISE_PREMIER_MOIS.id));
        if (ecart !== null) {
          console.error(
            `[stripe] ÉCART DE REMISE — ${REMISE_PREMIER_MOIS.id} : ${ecart}. Paiement refusé. ` +
              "Relancer scripts/stripe-setup.mjs.",
          );
          return NextResponse.json(
            {
              error: "remise_mismatch",
              message:
                "L'offre du premier mois est en cours de mise à jour : le paiement est momentanément fermé pour ce forfait. Réessayez dans quelques minutes, ou écrivez-nous.",
            },
            { status: 503 },
          );
        }
        remise = { coupon: REMISE_PREMIER_MOIS.id };
      }
    } catch (err) {
      // Même règle que pour le prix : jamais le message de Stripe, qui recopie
      // l'identifiant soumis.
      const e = err as { type?: string; code?: string; statusCode?: number };
      console.error(
        "[stripe] remise du premier mois illisible : " + `${e.type ?? "erreur"} ${e.code ?? ""} ${e.statusCode ?? ""}`.trim(),
      );
      return NextResponse.json(
        { error: "remise_unreadable", message: "Le paiement est momentanément indisponible. Réessayez dans un instant." },
        { status: 503 },
      );
    }
  }

  try {
    const checkout = await stripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: seats }],
      // 10 € moins 9 € la première fois : Stripe l'écrit tel quel sur la page
      // de paiement et sur la facture.
      ...(remise ? { discounts: [remise] } : {}),
      // Rattache le paiement au tenant. Ces métadonnées viennent du serveur, et
      // c'est le webhook qui les relira — pas le navigateur.
      client_reference_id: session.tenantId,
      metadata: { tenantId: session.tenantId, plan, interval },
      subscription_data: {
        metadata: { tenantId: session.tenantId, plan, interval },
      },
      // ── Réutiliser le client Stripe, ne JAMAIS en recréer un ───────────────
      //
      // `customer_email` seul fait créer un nouveau client à chaque paiement.
      // Conséquences constatables : l'historique de facturation se disperse sur
      // plusieurs fiches, et le portail — qui lit `stripe_customer_id`, écrit
      // une seule fois (`WHERE stripe_customer_id IS NULL`) — pointe la PREMIÈRE
      // fiche. Le client ne pouvait donc ni voir ni résilier ce qu'il venait de
      // souscrire.
      ...(existant?.stripe_customer_id
        ? { customer: existant.stripe_customer_id }
        : { customer_email: session.email }),
      success_url: retour("/settings?checkout=success"),
      cancel_url: retour("/settings?checkout=cancelled"),
      // Sans effet sous le régime actuel : l'éditeur est en franchise en base
      // de TVA (art. 293 B du CGI) et ne collecte donc aucune taxe.
      // `taxOptions` rend un objet vide. Cf. `config/legal.ts`.
      ...taxOptions({ clientExistant: Boolean(existant?.stripe_customer_id) }),
    });

    // Mémorise l'identifiant client Stripe dès qu'il est connu, pour retrouver le
    // tenant lors des webhooks de renouvellement.
    if (typeof checkout.customer === "string") {
      await withTenant(session.tenantId, (tx) =>
        tx.query(
          "UPDATE tenants SET stripe_customer_id = $2, updated_at = now() WHERE id = $1 AND stripe_customer_id IS NULL",
          [session.tenantId, checkout.customer],
        ),
      );
    }

    return NextResponse.json({ url: checkout.url });
  } catch (error) {
    console.error("[stripe checkout]", error);
    return NextResponse.json(
      { error: "checkout_failed", message: "Ouverture du paiement impossible." },
      { status: 502 },
    );
  }
}
