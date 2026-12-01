import Stripe from "stripe";
import type { BillingInterval, PlanId } from "@/config/plans";

/**
 * Client Stripe et correspondance prix → forfait.
 *
 * ── Principe : le forfait ne vient JAMAIS du client ──────────────────────────
 *
 * L'inscription acceptait `plan` dans le corps de la requête : `plan:"enterprise"`
 * accordait 50 000 crédits sans paiement. Désormais un tenant naît `freemium`, et
 * seul le webhook Stripe — signature vérifiée — fait évoluer le forfait.
 *
 * La correspondance se fait par identifiant de PRIX Stripe, jamais par une valeur
 * transmise dans les métadonnées du navigateur.
 */

let client: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function isWebhookConfigured(): boolean {
  return Boolean(process.env.STRIPE_WEBHOOK_SECRET);
}

export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY absente : aucun abonnement ne peut être créé. " +
        "C'est volontaire — sans paiement vérifiable, aucun forfait payant ne " +
        "doit être attribué.",
    );
  }
  // Version d'API non précisée : le SDK utilise celle qu'il embarque, et pour
  // laquelle ses types sont générés. La figer à une valeur différente ferait
  // diverger types et réponses réelles.
  // Réutilisé entre requêtes : le SDK gère son propre pool de connexions.
  client ??= new Stripe(key);
  return client;
}

/**
 * Garde-fou d'environnement.
 *
 * Une clé de test active en production attribuerait de vrais forfaits contre des
 * paiements fictifs. L'audit demandait explicitement qu'aucune clé de test ne
 * puisse se retrouver active en prod par erreur de `.env`.
 */
/**
 * Cette instance est-elle le déploiement PUBLIC, ou une machine de travail ?
 *
 * ⚠️  Ne PAS se fier à `NODE_ENV`. Next.js le fixe à `"production"` dans tout
 *     build de production — y compris le conteneur qui tourne sur le portable
 *     du développeur. Mesuré : `NODE_ENV=production` dans `node-os-launcher`
 *     en local. Le garde-fou qui s'appuyait dessus ne se déclenchait donc
 *     JAMAIS, et une clé `sk_live_` posée pour essayer aurait débité de vraies
 *     cartes depuis une machine de développement.
 *
 * L'adresse publique, elle, dit la vérité : une instance servie sur
 * `localhost` n'encaisse pas de vrais clients. C'est une donnée de
 * configuration réelle, pas un drapeau que l'outillage renseigne tout seul.
 */
function isPublicDeployment(): boolean {
  const raw = process.env.NODE_OS_PUBLIC_URL;
  if (!raw) return false;

  let host: string;
  let protocol: string;
  try {
    const url = new URL(raw);
    host = url.hostname.toLowerCase();
    protocol = url.protocol;
  } catch {
    // Adresse illisible : on suppose le cas le moins dangereux, c'est-à-dire
    // « pas en production », ce qui interdit les clés live.
    return false;
  }

  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") return false;
  if (host.endsWith(".local")) return false;

  // Un vrai déploiement sert en HTTPS. Sans cela, les données de paiement
  // circuleraient en clair — et Stripe refuse d'ailleurs ce cas.
  return protocol === "https:";
}

export function stripeEnvironmentProblem(): string | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;

  const isTestKey = key.startsWith("sk_test_");
  const isLiveKey = key.startsWith("sk_live_");
  const publicDeployment = isPublicDeployment();

  if (publicDeployment && isTestKey) {
    return (
      "Clé Stripe de TEST sur un déploiement public : les paiements ne seraient " +
      "pas réels, et les clients recevraient un forfait sans avoir payé."
    );
  }
  if (!publicDeployment && isLiveKey) {
    return (
      "Clé Stripe LIVE sur une instance non publique (" +
      (process.env.NODE_OS_PUBLIC_URL || "adresse non configurée") +
      ") : un essai de paiement débiterait une VRAIE carte. Utilisez la clé sk_test_ en local."
    );
  }
  return null;
}

/**
 * Options de TVA à appliquer à une session de paiement.
 *
 * ── ⚠️ INACTIVES, et c'est volontaire ───────────────────────────────────────
 *
 * L'éditeur de NØDE OS est auto-entrepreneur en FRANCHISE EN BASE DE TVA
 * (art. 293 B du CGI) : il n'a pas le droit de collecter la TVA.
 * `STRIPE_AUTOMATIC_TAX` doit donc rester à 0, et cette fonction rend un objet
 * vide. Ce n'est PAS un provisoire en attendant mieux — l'activer facturerait
 * au client 20 % que l'éditeur ne peut ni collecter ni reverser.
 *
 * J'avais initialement écrit ici qu'il fallait passer ce drapeau à 1 avant
 * d'encaisser un premier client, en croyant les tarifs assujettis. C'était faux.
 * La note est conservée pour que la correction ne se reperde pas.
 *
 * ── Le code reste prêt pour le jour du franchissement de seuil ──────────────
 *
 * `automatic_tax` exige que Stripe Tax soit activé sur le compte ; sans cela
 * Stripe REFUSE la session de paiement. D'où l'interrupteur plutôt qu'une
 * activation en dur : le jour où la franchise cesse, il suffit de l'activer
 * côté compte puis de passer la variable à 1. `tax_id_collection` permettra
 * alors au client professionnel de saisir son numéro de TVA intracommunautaire,
 * ce qui déclenche l'autoliquidation hors de France.
 *
 * Marche à suivre complète : `config/legal.ts`.
 *
 * ── `clientExistant` : la session porte-t-elle déjà un client Stripe ? ──────
 *
 * ⚠️  `customer_update` ne s'envoie QU'AVEC `customer`. La référence de l'API
 *     le dit en toutes lettres (« Can only be provided when `customer` is
 *     provided »), et cette fonction le rendait toujours : le jour où la taxe
 *     aurait été activée, tout PREMIER paiement — celui qui part avec
 *     `customer_email` — aurait été refusé par Stripe. Relevé le 12/10/2026 en
 *     relisant la documentation ; jamais constaté, la taxe n'ayant jamais été
 *     active.
 *
 *     Avec un client existant, les deux servent : sans `address: "auto"`,
 *     Stripe calcule la taxe sur l'adresse déjà enregistrée du client et non
 *     sur celle saisie au paiement ; sans `name: "auto"`, le nom saisi avec le
 *     numéro de TVA n'est pas reporté sur le client.
 */
export function taxOptions(session: { clientExistant: boolean }): {
  automatic_tax?: { enabled: true };
  tax_id_collection?: { enabled: true };
  customer_update?: { address: "auto"; name: "auto" };
} {
  if (process.env.STRIPE_AUTOMATIC_TAX !== "1") return {};
  return {
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
    ...(session.clientExistant
      ? { customer_update: { address: "auto" as const, name: "auto" as const } }
      : {}),
  };
}

/**
 * Stripe refuse-t-il l'identifiant de client qu'on lui a soumis ?
 *
 * Un client supprimé depuis le tableau de bord, ou créé dans l'autre mode
 * (essai / production) : `resource_missing` sur le paramètre `customer`. Sert
 * à l'ouverture d'un paiement — un identifiant périmé ne doit pas fermer la
 * caisse.
 *
 * ⚠️  Le PARAMÈTRE compte autant que le code : un prix inconnu rend le même
 *     `resource_missing`, et celui-là doit rester une erreur.
 *
 * Écrit d'après la documentation des erreurs de Stripe, jamais vu sur un vrai
 * refus. Si la forme réelle diffère, rien n'est reconnu et l'erreur remonte :
 * le pire cas est celui d'avant, une caisse qui refuse bruyamment.
 */
export function clientInconnuDeStripe(erreur: unknown): boolean {
  if (typeof erreur !== "object" || erreur === null) return false;
  const e = erreur as { code?: unknown; param?: unknown };
  return e.code === "resource_missing" && e.param === "customer";
}

/**
 * Ouvre un paiement avec le client Stripe connu de l'entreprise — et, si
 * Stripe ne le connaît plus, une seconde fois sans lui.
 *
 * ⚠️  Un seul repli, et pour cette seule cause : toute autre erreur remonte
 *     telle quelle. Rouvrir sans client sur n'importe quel refus créerait un
 *     client neuf à chaque incident — le défaut que la réutilisation ferme.
 */
export async function ouvrirPaiementAvecClient<T>(
  clientConnu: string | null,
  ouvrir: (client: string | null) => Promise<T>,
  surClientInconnu: () => void,
): Promise<T> {
  try {
    return await ouvrir(clientConnu);
  } catch (erreur) {
    if (clientConnu === null || !clientInconnuDeStripe(erreur)) throw erreur;
    surClientInconnu();
    return ouvrir(null);
  }
}

/**
 * D'où vient une facture : d'un abonnement, d'autre chose, ou on ne sait pas.
 *
 * ── Pourquoi trois réponses, et pas deux ────────────────────────────────────
 *
 * La facture d'une recharge de crédits, que Stripe émet après le paiement, ne
 * dit rien de l'abonnement : le webhook la clôt sans rien appliquer. Mais
 * « pas d'abonnement LU » n'est pas « pas d'abonnement ». Une première
 * écriture ne lisait que la forme actuelle de l'objet
 * (`parent.subscription_details.subscription`) : rendue dans la forme d'avant
 * — voir plus bas —, TOUTE échéance d'abonnement aurait passé pour une
 * recharge, close sans renouvellement ni délai de grâce, et sans une ligne
 * d'erreur.
 *
 * Donc : « autre » ne se dit que sur PREUVE (Stripe écrit en toutes lettres
 * qu'il n'y a pas de parent), et ce qui ne se lit pas est « illisible » — le
 * webhook n'applique rien, l'écrit au journal, et laisse l'événement à
 * reprendre.
 *
 * ── Les deux formes de l'objet (documentation de Stripe, relue le 12/10/2026) ──
 *
 *   • depuis la version `2025-03-31.basil` : `parent` — « The parent that
 *     generated this invoice », nul pour une facture qui ne vient de rien — et
 *     `parent.subscription_details.subscription` ;
 *   • avant : `subscription` à la racine, nul quand la facture ne vient pas
 *     d'un abonnement. Ce champ a été RETIRÉ de la version actuelle.
 *
 * ⚠️  Le contenu d'un événement est rendu à la version d'API du POINT DE
 *     TERMINAISON (ou, à défaut, à celle du compte) — pas à celle de notre
 *     bibliothèque. Je ne vois pas ce réglage : il est dans le tableau de bord
 *     de Stripe. Les deux formes sont donc lues.
 *
 * `billing_reason` sert de recoupement : une facture qui dit « pas de parent »
 * ET « née d'un abonnement » se contredit, on ne tranche pas.
 */
export type OrigineDeFacture =
  | { nature: "abonnement"; abonnement: string }
  | { nature: "autre" }
  | { nature: "illisible" };

/** L'identifiant d'un objet Stripe, donné seul ou développé. */
function identifiantStripe(valeur: unknown): string | null {
  if (typeof valeur === "string") return valeur === "" ? null : valeur;
  if (typeof valeur === "object" && valeur !== null) {
    const id = (valeur as { id?: unknown }).id;
    return typeof id === "string" && id !== "" ? id : null;
  }
  return null;
}

export function origineDeLaFacture(facture: unknown): OrigineDeFacture {
  if (typeof facture !== "object" || facture === null) return { nature: "illisible" };
  const f = facture as { parent?: unknown; subscription?: unknown; billing_reason?: unknown };

  // ── La forme actuelle ────────────────────────────────────────────────────
  if (typeof f.parent === "object" && f.parent !== null) {
    const details = (f.parent as { subscription_details?: unknown }).subscription_details;
    const abonnement =
      typeof details === "object" && details !== null
        ? identifiantStripe((details as { subscription?: unknown }).subscription)
        : null;
    // Un parent qui n'est pas un abonnement lisible — un devis, une forme à
    // venir : on ne devine pas.
    return abonnement ? { nature: "abonnement", abonnement } : { nature: "illisible" };
  }

  // ── La forme d'avant le 31/03/2025 ───────────────────────────────────────
  const ancien = identifiantStripe(f.subscription);
  if (ancien) return { nature: "abonnement", abonnement: ancien };

  // ── « Autre », sur preuve — et si rien ne dit le contraire ───────────────
  const ditSansParent = f.parent === null || ("subscription" in f && f.subscription === null);
  const ditAbonnement = typeof f.billing_reason === "string" && f.billing_reason.startsWith("subscription");
  return ditSansParent && !ditAbonnement ? { nature: "autre" } : { nature: "illisible" };
}

/**
 * Un événement qui RETIRE quelque chose — une rétrogradation, l'ouverture du
 * délai de grâce — ne vaut que s'il parle de l'abonnement que l'entreprise a
 * AUJOURD'HUI.
 *
 * ── Ce que la réutilisation du client Stripe a rendu possible ───────────────
 *
 * Avant ce correctif, une entreprise n'avait de client Stripe connu qu'après
 * avoir souscrit. Depuis qu'une recharge garde le sien, des événements
 * d'abonnement retrouvent des entreprises qui n'ont PAS d'abonnement chez
 * nous : celle à qui l'exploitant a accordé un forfait, par exemple. Une
 * souscription commencée puis abandonnée — Stripe en annonce la fin — aurait
 * rétrogradé cet espace en Freemium, et écrit « votre abonnement est
 * terminé » à quelqu'un qui n'en avait pas.
 *
 * `courant` nul (Freemium, forfait accordé) : aucun événement ne retire rien.
 */
export function concerneLAbonnementCourant(courant: string | null, abonnement: string | null): boolean {
  return courant !== null && courant !== "" && courant === abonnement;
}

/**
 * Le catalogue : un prix Stripe par forfait ET par périodicité.
 *
 * ⚠️  Les quatre entrées doivent rester ensemble. `planForPriceId` est ce que
 *     le webhook interroge pour savoir quel forfait appliquer : un prix annuel
 *     absent de cette table donnerait « prix non reconnu, aucun changement
 *     appliqué » — le client paie une année d'avance et reste en Freemium,
 *     sans qu'aucune erreur ne remonte jusqu'à lui.
 */
const CATALOGUE: Array<{ plan: PlanId; interval: BillingInterval; env: string }> = [
  // Essentiel (16/10/2026) : au mois seulement — son premier mois est à 1 €.
  { plan: "essentiel", interval: "month", env: "STRIPE_PRICE_ESSENTIEL" },
  { plan: "starter", interval: "month", env: "STRIPE_PRICE_STARTER" },
  { plan: "starter", interval: "year", env: "STRIPE_PRICE_STARTER_ANNUEL" },
  { plan: "pro_business", interval: "month", env: "STRIPE_PRICE_PRO_BUSINESS" },
  { plan: "pro_business", interval: "year", env: "STRIPE_PRICE_PRO_BUSINESS_ANNUEL" },
];

/**
 * L'étiquette `nodeos_id` que `scripts/stripe-setup.mjs` pose sur CHAQUE prix
 * qu'il crée : « plan_starter », « plan_pro_business_annuel »…
 *
 * ── Pourquoi elle sert : les abonnés des anciens prix ───────────────────────
 *
 * Le catalogue ci-dessus ne connaît que les prix ACTUELS, ceux du `.env`. Or un
 * prix Stripe est immuable : à chaque changement de tarif (29 € → 35 € le
 * 18/09/2026, puis la grille dégressive le 29/09/2026), les abonnés déjà en
 * place GARDENT leur ancien prix. Sans cette reconnaissance, leur prochain
 * événement d'abonnement répondrait « prix non reconnu » : plus aucun
 * changement de forfait appliqué, en silence.
 *
 * Ce n'est pas se fier aux métadonnées d'un ABONNEMENT (écrites à la
 * souscription) : l'étiquette est celle du PRIX, posée par notre script avec la
 * clé secrète — le client ne peut ni créer ni modifier un prix.
 */
function etiquetteDePrix(nodeosId: string | null | undefined): { plan: PlanId; interval: BillingInterval } | null {
  const m = /^plan_(essentiel|starter|pro_business)(_annuel)?$/.exec(nodeosId ?? "");
  if (!m) return null;
  return { plan: m[1] as PlanId, interval: m[2] ? "year" : "month" };
}

/** Prix Stripe (objet) → forfait : le catalogue d'abord, l'étiquette des anciens prix ensuite. */
export function planForPrice(price: { id: string; metadata?: Record<string, string> | null }): PlanId | null {
  return planForPriceId(price.id) ?? etiquetteDePrix(price.metadata?.nodeos_id)?.plan ?? null;
}

/** Prix Stripe (objet) → périodicité, même ordre que `planForPrice`. */
export function intervalForPrice(price: {
  id: string;
  metadata?: Record<string, string> | null;
}): BillingInterval | null {
  return intervalForPriceId(price.id) ?? etiquetteDePrix(price.metadata?.nodeos_id)?.interval ?? null;
}

/** Prix Stripe → forfait. Enterprise reste hors ligne (sur devis). */
export function planForPriceId(priceId: string): PlanId | null {
  for (const entree of CATALOGUE) {
    const configure = process.env[entree.env];
    if (configure && configure === priceId) return entree.plan;
  }
  return null;
}

/** Prix Stripe → périodicité, pour savoir ce que le client a réellement acheté. */
export function intervalForPriceId(priceId: string): BillingInterval | null {
  for (const entree of CATALOGUE) {
    const configure = process.env[entree.env];
    if (configure && configure === priceId) return entree.interval;
  }
  return null;
}

/**
 * L'identifiant de prix d'un forfait, pour une périodicité.
 *
 * Rend `null` — jamais le prix mensuel en repli — quand l'annuel n'est pas
 * configuré : facturer au mois quelqu'un qui a demandé l'année, en lui
 * annonçant deux mois offerts, serait le pire des deux mondes.
 */
export function priceIdForPlan(
  plan: PlanId,
  interval: BillingInterval = "month",
): string | null {
  const entree = CATALOGUE.find((e) => e.plan === plan && e.interval === interval);
  if (!entree) return null; // rien à payer en Freemium ni sans forfait ; enterprise passe par un devis.
  return process.env[entree.env] ?? null;
}

/**
 * Aligne la quantité facturée sur les sièges réellement occupés.
 *
 * ── Le manque à gagner que cette fonction supprime ──────────────────────────
 *
 * La quantité était figée au moment de la souscription : `activeSeats()` était
 * lue une fois, à l'ouverture du paiement, puis plus jamais. Un client qui
 * souscrivait seul puis invitait six collaborateurs continuait donc à payer UN
 * siège, indéfiniment. Le plafond `max_seats` l'empêchait bien de dépasser son
 * forfait, mais rien ne facturait ce qu'il consommait à l'intérieur.
 *
 * Rien, dans tout le code, ne touchait Stripe en dehors du paiement initial —
 * ni l'invitation, ni la désactivation d'un collaborateur.
 *
 * ── Pourquoi elle n'échoue jamais bruyamment ────────────────────────────────
 *
 * Elle est appelée APRÈS une invitation déjà enregistrée. Faire échouer
 * l'invitation parce que Stripe est indisponible serait absurde : le client a
 * le droit d'inviter, et un écart de facturation se rattrape à l'échéance
 * suivante. On journalise et on continue.
 */
export async function syncSubscriptionSeats(params: {
  subscriptionId: string | null;
  seats: number;
}): Promise<{ synced: boolean; reason?: string }> {
  if (!params.subscriptionId) return { synced: false, reason: "no_subscription" };
  if (!isStripeConfigured()) return { synced: false, reason: "stripe_absent" };

  try {
    const abonnement = await stripe().subscriptions.retrieve(params.subscriptionId);
    if (abonnement.status !== "active" && abonnement.status !== "trialing") {
      return { synced: false, reason: abonnement.status };
    }

    const ligne = abonnement.items.data[0];
    if (!ligne) return { synced: false, reason: "no_item" };

    const voulu = Math.max(1, params.seats);
    if (ligne.quantity === voulu) return { synced: true };

    await stripe().subscriptions.update(params.subscriptionId, {
      items: [{ id: ligne.id, quantity: voulu }],
      // ── Remboursement IMMÉDIAT, décision de Matthias ────────────────────────
      //
      // `always_invoice` émet la facture (ou l'avoir) sur-le-champ, au prorata
      // des jours restants. `create_prorations` se contenterait d'inscrire la
      // ligne en attente de la prochaine échéance : un client qui retire un
      // collaborateur en début de mois attendrait presque trente jours son
      // remboursement, alors qu'il a cessé d'utiliser le siège le jour même.
      //
      // Vaut dans les deux sens : un siège ajouté est facturé aussitôt.
      proration_behavior: "always_invoice",
    });

    console.info(
      `[stripe] sièges facturés : ${ligne.quantity} → ${voulu} (${params.subscriptionId})`,
    );
    return { synced: true };
  } catch (error) {
    console.error("[stripe] synchronisation des sièges échouée", error);
    return { synced: false, reason: "error" };
  }
}
