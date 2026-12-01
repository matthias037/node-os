import { withWorker, withoutTenant } from "@/lib/db/tenant";
import { isStripeConfigured, stripe } from "@/lib/billing/stripe";
import { dirigeantDuTenant } from "@/lib/billing/destinataire";
import { envoyerRelanceImpaye } from "@/lib/mail/abonnement";

/**
 * Annulation des abonnements impayés au-delà du délai de grâce.
 *
 * ── La règle ────────────────────────────────────────────────────────────────
 *
 * Trois jours après le PREMIER échec de paiement, l'abonnement est annulé.
 * Décision de Matthias, et volontairement courte : au-delà, on offrirait un
 * service payant à un client qui ne paie pas, et les crédits IA consommés dans
 * l'intervalle sont, eux, une dépense réelle chez le fournisseur.
 *
 * ── Pourquoi ne pas confier cela à Stripe ───────────────────────────────────
 *
 * Stripe possède sa propre politique de relance, mais elle se configure au
 * niveau du COMPTE, dans le tableau de bord, et n'est ni lisible ni pilotable
 * par l'API. Une règle produit ne doit pas vivre uniquement dans une case à
 * cocher qu'aucun code ne peut vérifier : ici elle est explicite, datée, et
 * testable.
 *
 * ── L'annulation ne fait rien d'autre ───────────────────────────────────────
 *
 * On annule chez Stripe, et c'est tout. Stripe émet alors
 * `customer.subscription.deleted`, que le webhook traite déjà : rétrogradation
 * en Freemium, désactivation — jamais suppression — des comptes en trop.
 * Dupliquer cette logique ici créerait deux chemins qui divergeraient.
 */

/** Jours accordés pour régulariser. Doit rester aligné sur le webhook. */
export const JOURS_DE_GRACE = 3;

/**
 * Les jours, après le début de l'impayé, où une relance part.
 *
 * ── Pourquoi 1 et 2, et pas 0 ───────────────────────────────────────────────
 *
 * Le jour 0 est déjà couvert : le webhook `invoice.payment_failed` envoie l'avis
 * initial dans la minute, avec la date limite. Ajouter une relance le même jour
 * ferait deux messages identiques à quelques heures d'intervalle.
 *
 * ⚠️  Le dernier palier tombe à J+2, soit la veille de l'annulation (J+3). Un
 *     palier à J+3 partirait en même temps que la résiliation, ou après — une
 *     relance qui arrive quand il est déjà trop tard est pire que pas de
 *     relance : elle donne l'impression qu'on avait le temps.
 */
const PALIERS_RELANCE = [1, 2] as const;

export interface DunningReport {
  examines: number;
  annules: number;
  echecs: number;
  /** Relances expédiées à ce passage. */
  relances: number;
}

export async function cancelExpiredUnpaid(): Promise<DunningReport> {
  const rapport: DunningReport = { examines: 0, annules: 0, echecs: 0, relances: 0 };

  if (!isStripeConfigured()) return rapport;

  // `withWorker(null)` : lecture transverse à tous les tenants, comme le reste
  // des tâches de fond. Aucune donnée métier n'en sort — seulement des
  // identifiants d'abonnement.
  // ⚠️  Lecture sur `past_due_lookup`, JAMAIS sur `tenants`. La politique RLS de
  //     `tenants` est `id = app_current_tenant()` : une tâche de fond n'a aucun
  //     tenant courant et voit donc ZÉRO ligne — sans erreur. Mesuré : la règle
  //     des 3 jours n'annulait rien du tout, en silence.
  // ── Les relances partent AVANT le tri des dossiers à annuler ──────────────
  //
  // Deux lectures distinctes, sur la même table : celle-ci prend les impayés
  // ENCORE dans le délai, l'autre ceux qui l'ont dépassé. Les fusionner en une
  // seule aurait paru économe et aurait produit le pire cas — une relance
  // expédiée dans la même passe que l'annulation.
  rapport.relances = await expedierRelances();

  const enRetard = await withoutTenant(async (tx) => {
    const { rows } = await tx.query<{
      tenant_id: string;
      stripe_subscription_id: string | null;
      past_due_since: Date;
    }>(
      `SELECT tenant_id, stripe_subscription_id, past_due_since
         FROM past_due_lookup
        WHERE past_due_since < now() - ($1 || ' days')::interval`,
      [JOURS_DE_GRACE],
    );
    return rows;
  });

  rapport.examines = enRetard.length;

  for (const tenant of enRetard) {
    if (!tenant.stripe_subscription_id) {
      // Impayé sans abonnement : incohérent, mais le laisser en l'état ferait
      // repasser la ligne à chaque tour. On efface la marque et on le signale.
      await withWorker(tenant.tenant_id, (tx) =>
        tx.query(
          "UPDATE tenants SET past_due_since = NULL, updated_at = now() WHERE id = $1",
          [tenant.tenant_id],
        ),
      );
      console.warn(
        `[dunning] tenant ${tenant.tenant_id} marqué impayé sans abonnement Stripe : marque effacée.`,
      );
      continue;
    }

    try {
      await stripe().subscriptions.cancel(tenant.stripe_subscription_id);
      // La marque n'est PAS effacée ici : c'est le webhook
      // `customer.subscription.deleted` qui remettra le tenant en Freemium et
      // videra `stripe_subscription_id`. Effacer maintenant masquerait un échec
      // de livraison du webhook.
      rapport.annules++;
      console.warn(
        `[dunning] abonnement ${tenant.stripe_subscription_id} ANNULÉ — ` +
          `impayé depuis plus de ${JOURS_DE_GRACE} jours (tenant ${tenant.tenant_id}).`,
      );
    } catch (error) {
      rapport.echecs++;
      console.error(`[dunning] annulation impossible pour ${tenant.tenant_id}`, error);
    }
  }

  return rapport;
}

/**
 * Expédie les relances dues, une seule fois chacune.
 *
 * ── Ce que la table `billing_relances` empêche ──────────────────────────────
 *
 * ⚠️  Cette tâche tourne toutes les CINQ MINUTES. Sans mémoire de ce qui a déjà
 *     été envoyé, un client en impayé recevrait la même relance 288 fois par
 *     jour. Le résultat ne serait pas seulement pénible : notre domaine serait
 *     classé en indésirable en une matinée, emportant avec lui les invitations
 *     et les réinitialisations de mot de passe de tous les autres clients.
 *
 *     La clé primaire `(tenant_id, episode, palier)` porte cette garantie EN
 *     BASE, et non dans une condition qu'une refonte pourrait déplacer : deux
 *     passages concurrents ne peuvent pas insérer la même ligne, et
 *     `ON CONFLICT DO NOTHING` fait de la seconde tentative un non-événement.
 *
 * ── L'écriture précède l'envoi, à dessein ───────────────────────────────────
 *
 * ⚠️  On marque D'ABORD, on expédie ENSUITE. L'ordre inverse serait le réflexe
 *     — n'inscrire que ce qui est réellement parti — et il est faux ici : si le
 *     serveur SMTP répond lentement puis aboutit, mais que le processus est
 *     interrompu avant l'écriture, le passage suivant réenverrait. Un message
 *     perdu vaut mieux qu'un message en boucle, et l'avis initial du webhook
 *     porte déjà la date limite.
 */
async function expedierRelances(): Promise<number> {
  const dus = await withoutTenant(async (tx) => {
    const { rows } = await tx.query<{
      tenant_id: string;
      past_due_since: Date;
      jours: number;
    }>(
      // `FLOOR` sur les jours écoulés : un impayé de 26 heures vaut palier 1.
      // Comparer des dates entières décalerait tout d'une journée selon
      // l'heure à laquelle le prélèvement a échoué.
      `SELECT tenant_id, past_due_since,
              FLOOR(EXTRACT(EPOCH FROM (now() - past_due_since)) / 86400)::int AS jours
         FROM past_due_lookup
        WHERE past_due_since >= now() - ($1 || ' days')::interval`,
      [JOURS_DE_GRACE],
    );
    return rows;
  });

  let envoyees = 0;

  for (const t of dus) {
    // Le palier le plus élevé atteint, et lui seul : un client dont l'impayé
    // dure depuis deux jours ne doit pas recevoir d'un coup les relances de J+1
    // et de J+2 — ce qui arriverait si la tâche avait été à l'arrêt.
    const palier = [...PALIERS_RELANCE].reverse().find((p) => t.jours >= p);
    if (palier === undefined) continue;

    const aPrendre = await withWorker(t.tenant_id, async (tx) => {
      const { rowCount } = await tx.query(
        `INSERT INTO billing_relances (tenant_id, episode, palier)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, episode, palier) DO NOTHING`,
        [t.tenant_id, t.past_due_since, palier],
      );
      return (rowCount ?? 0) > 0;
    });
    if (!aPrendre) continue;

    try {
      const dirigeant = await dirigeantDuTenant(t.tenant_id);
      if (!dirigeant) {
        console.warn(`[dunning] tenant ${t.tenant_id} : aucun Dirigeant actif à relancer.`);
        continue;
      }
      const echeance = new Date(
        t.past_due_since.getTime() + JOURS_DE_GRACE * 86_400_000,
      );
      const restants = Math.max(JOURS_DE_GRACE - palier, 1);
      if (await envoyerRelanceImpaye(dirigeant, echeance, restants)) envoyees++;
    } catch (error) {
      // La ligne reste posée : on ne réessaie pas. Voir le commentaire ci-dessus
      // sur l'ordre marquer-puis-envoyer.
      console.error(`[dunning] relance non expédiée pour ${t.tenant_id}`, error);
    }
  }

  return envoyees;
}
