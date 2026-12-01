/**
 * Ce que l'état d'un abonnement Stripe veut dire chez nous — pour le webhook,
 * qui applique, et pour la caisse, qui ouvre un paiement. Rien n'est écrit
 * ici : ces deux-là appliquent.
 *
 * ── Les trois défauts que ce module ferme (13/10/2026) ──────────────────────
 *
 *   1. LE DÉLAI DE GRÂCE N'EXISTAIT PAS. Un paiement refusé ouvre trois jours
 *      (`invoice.payment_failed`), et le Dirigeant le lit dans son courrier.
 *      Mais Stripe annonce au même instant que l'abonnement passe `past_due`,
 *      et le webhook rétrogradait tout état qui n'était pas « en règle » :
 *      l'entreprise retombait en Freemium, ses collègues désactivés, quelques
 *      minutes après avoir lu « vous avez trois jours ».
 *
 *   2. UN SECOND ABONNEMENT S'OUVRAIT PAR ERREUR. La caisse ne modifiait
 *      l'abonnement existant que s'il était en règle ; dans tout autre cas —
 *      un retard de paiement, mais aussi une simple panne de lecture chez
 *      Stripe — elle ouvrait une souscription NEUVE. L'ancien abonnement
 *      restait vivant chez Stripe, qui continuait de le relancer : payé, le
 *      client était prélevé deux fois chaque mois.
 *
 *   3. LES CRÉDITS DU MOIS SE REMPLISSAIENT À CHAQUE ÉVÉNEMENT. La référence
 *      d'idempotence était celle de l'événement : inviter un collègue, changer
 *      de carte, tout ce qui touche l'abonnement remettait le compris à plein.
 *
 * ── D'où viennent les règles ────────────────────────────────────────────────
 *
 * De la documentation de Stripe, relue le 13/10/2026 (« Fonctionnement des
 * abonnements », tableau des états ; « Annuler un abonnement » ; « Page de
 * facture hébergée »). Aucun vrai impayé n'a traversé ce code : ce que Stripe
 * envoie vraiment n'est pas éprouvé (`ops/PAIEMENTS-STRIPE.md`).
 */

/* ───────────────────── Ce que le webhook fait d'un état ───────────────────── */

/** Ce que le webhook doit faire de l'abonnement d'une entreprise, selon son état. */
export type SuiteDuWebhook =
  /** En règle : le forfait s'applique. */
  | "appliquer"
  /** En retard de paiement : rien n'est retiré, le délai de grâce décide. */
  | "attendre"
  /** Fini, ou jamais abouti : retour au Freemium. */
  | "retirer";

/**
 * ⚠️  « attendre » ne se dit que de ce que Stripe appelle un RETARD : `past_due`
 *     (« le paiement de la dernière facture finalisée a échoué ») et `unpaid`
 *     (« l'abonnement reste en place »). Les deux se régularisent en payant la
 *     facture, et les deux finissent de la même façon : au bout de trois jours,
 *     la tâche de relance annule l'abonnement chez Stripe, qui annonce sa fin,
 *     et c'est CETTE annonce qui rétrograde (`lib/billing/dunning.ts`).
 *
 *     Stripe conseille de couper l'accès dès `unpaid`, parce qu'il a alors
 *     épuisé ses propres relances. Ici la règle est la nôtre — trois jours
 *     après le premier refus — et elle a déjà joué bien avant : un `unpaid`
 *     n'arrive que si la tâche de relance n'a pas pu annuler.
 *
 * Tout autre état, y compris un état que Stripe ajouterait un jour, retire :
 * la liste est celle de ce qui GARDE un forfait payant, pas de ce qui l'ôte.
 */
export function suiteDuWebhook(etat: string): SuiteDuWebhook {
  if (etat === "active" || etat === "trialing") return "appliquer";
  if (etat === "past_due" || etat === "unpaid") return "attendre";
  return "retirer";
}

/* ───────────────────── Ce que la caisse fait d'un état ───────────────────── */

/** Ce que la caisse doit faire quand l'entreprise a déjà un abonnement. */
export type SuiteDeLaCaisse =
  /** En règle : c'est CET abonnement qu'on modifie. */
  | "modifier"
  /** Une échéance est impayée : la régler, pas en ouvrir une autre. */
  | "regulariser"
  /** Un premier paiement est en cours : attendre son issue. */
  | "patienter"
  /** L'abonnement est fini pour de bon : une souscription neuve est juste. */
  | "souscrire"
  /** Un état que ce code ne connaît pas : ne rien ouvrir, et le dire. */
  | "verifier";

/**
 * ⚠️  Une souscription NEUVE ne s'ouvre que sur un état que Stripe dit
 *     définitif : `canceled` (« cet état est définitif ») et
 *     `incomplete_expired` (« définitif et irréversible »). Sur tout le reste,
 *     l'abonnement vit encore chez Stripe : en ouvrir un second, c'est
 *     prélever le client deux fois.
 */
export function suiteDeLaCaisse(etat: string): SuiteDeLaCaisse {
  if (etat === "active" || etat === "trialing") return "modifier";
  if (etat === "past_due" || etat === "unpaid") return "regulariser";
  if (etat === "incomplete") return "patienter";
  if (etat === "canceled" || etat === "incomplete_expired") return "souscrire";
  return "verifier";
}

/**
 * Stripe dit-il que cet abonnement n'existe pas ?
 *
 * Supprimé depuis le tableau de bord, ou créé dans l'autre mode (essai /
 * production) : `resource_missing`. C'est le SEUL refus qui autorise la caisse
 * à ouvrir une souscription neuve.
 *
 * ⚠️  Toute autre erreur — une panne, un délai dépassé, une limite de débit —
 *     ne dit RIEN de l'abonnement. La caisse les prenait toutes pour « il
 *     n'existe plus » : une lecture manquée suffisait à ouvrir un second
 *     abonnement à un client en règle.
 *
 * Écrit d'après la documentation des erreurs de Stripe, jamais vu sur un vrai
 * refus. Si la forme réelle diffère, rien n'est reconnu : la caisse répond
 * « réessayez », et n'ouvre rien.
 */
export function abonnementInconnuDeStripe(erreur: unknown): boolean {
  if (typeof erreur !== "object" || erreur === null) return false;
  return (erreur as { code?: unknown }).code === "resource_missing";
}

/**
 * L'adresse où régler l'échéance impayée — la page que Stripe héberge pour
 * cette facture — ou `null` si elle ne se lit pas.
 *
 * ⚠️  Rendue seulement pour une facture encore OUVERTE, et pour une adresse en
 *     `https://`. Une facture payée, annulée ou en brouillon n'a rien à régler ;
 *     et cette adresse part au navigateur, qui y envoie le client.
 */
export function lienDeLEcheance(facture: unknown): string | null {
  if (typeof facture !== "object" || facture === null) return null;
  const f = facture as { status?: unknown; hosted_invoice_url?: unknown };
  if (f.status !== "open" || typeof f.hosted_invoice_url !== "string") return null;
  try {
    const adresse = new URL(f.hosted_invoice_url);
    return adresse.protocol === "https:" ? adresse.href : null;
  } catch {
    return null;
  }
}

/* ───────────────────── Les crédits compris, une fois par période ───────────────────── */

/**
 * La référence sous laquelle les crédits compris d'un forfait sont accordés.
 *
 * ── Pourquoi la PÉRIODE, et plus l'événement ────────────────────────────────
 *
 * `grantPlanCredits` remet le compris à plein, une fois par référence. Avec
 * une référence par événement, chaque `customer.subscription.updated` valait
 * un plein : retirer puis remettre un collègue, changer de carte, et le mois
 * repartait de zéro.
 *
 * Ce qui donne droit à un plein, c'est une période de facturation — et, dans
 * une période, un changement de forfait. La référence porte donc l'abonnement,
 * le début de sa période, et le forfait :
 *
 *   • dix événements dans le même mois, au même forfait : un seul plein ;
 *   • l'échéance suivante : la période change, le plein revient — quel que
 *     soit l'événement qui l'annonce le premier ;
 *   • du Starter au Pro Business en cours de mois : le forfait change, le
 *     client reçoit aussitôt ce qu'il paie.
 *
 * ⚠️  Revenir dans la même période à un forfait déjà servi ne redonne rien : ce
 *     qui a été accordé reste acquis jusqu'à l'échéance, rien de plus. Un
 *     aller-retour entre deux forfaits ne remplit donc plus le mois.
 *
 * ⚠️  Sans période lisible, la référence retombe sur l'ÉVÉNEMENT, comme avant :
 *     un client qui paie reçoit ses crédits, quitte à les recevoir une fois de
 *     trop. L'inverse — une référence fixe faute de mieux — priverait de ses
 *     crédits un client dont on ne sait pas lire l'abonnement.
 */
export function referenceDesCredits(params: {
  /** L'abonnement Stripe, ou `null` s'il n'y en a pas (forfait lu sur les métadonnées). */
  abonnement: string | null;
  /** Début de la période en cours, en secondes epoch — tel que Stripe le rend. */
  debutDePeriode: unknown;
  forfait: string;
  evenement: string;
}): string {
  const { abonnement, debutDePeriode, forfait, evenement } = params;
  if (abonnement && typeof debutDePeriode === "number" && Number.isInteger(debutDePeriode) && debutDePeriode > 0) {
    return `stripe_periode:${abonnement}:${debutDePeriode}:${forfait}`;
  }
  return `stripe_event:${evenement}`;
}
