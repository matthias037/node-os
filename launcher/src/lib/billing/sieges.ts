import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { syncSubscriptionSeats } from "@/lib/billing/stripe";
import { activeSeats } from "@/lib/tenancy/provisioning";
import {
  PLANS,
  estPayant,
  estPropose,
  planRank,
  prixDuSiegeCents,
  prixMensuelCents,
  tranchesAffichees,
  type PlanId,
  type TrancheAffichee,
} from "@/config/plans";

/**
 * Aligner l'abonnement sur le nombre de collaborateurs.
 *
 * ── Ce qui déclenche un réalignement, et ce qui n'en déclenche pas ─────────
 *
 * Décision du propriétaire : **un siège se facture à l'ACCEPTATION**, pas à
 * l'invitation. Un client ne paie donc que les personnes qui utilisent
 * réellement le logiciel — c'est la position la plus difficile à contester
 * quand la facture arrive.
 *
 *     invitation envoyée   → rien. Le siège est RÉSERVÉ (il compte au plafond),
 *                            il n'est pas facturé ;
 *     invitation annulée   → rien, symétriquement ;
 *     invitation acceptée  → +1. La personne existe et travaille ;
 *     retrait              → −1, avec avoir immédiat ;
 *     réintégration        → +1.
 *
 * ⚠️  NE PAS AJOUTER D'APPEL À L'INVITATION. Ce serait le réflexe — le plafond,
 *     lui, compte bien les invitations en attente — et cela facturerait des
 *     personnes qui n'ont jamais rejoint. Les deux décomptes DIVERGENT
 *     volontairement : `max_seats` protège du dépassement, la facture suit
 *     l'usage.
 *
 * ── Pourquoi cette fonction n'échoue jamais bruyamment ────────────────────
 *
 * ⚠️  Elle est appelée APRÈS que le geste a été enregistré en base. Faire
 *     échouer un retrait parce que Stripe est indisponible serait absurde et
 *     dangereux : le Dirigeant a le droit de retirer quelqu'un — c'est parfois
 *     urgent, un départ conflictuel — et un écart de facturation se rattrape.
 *     L'inverse ne se rattrape pas : quelqu'un qui garde son accès parce que
 *     Stripe ne répondait pas, c'est un incident de sécurité.
 *
 *     Elle rend donc un verdict que l'appelant PEUT afficher, sans jamais lever.
 */

export interface EffetFacturation {
  /** Sièges facturés avant le geste. */
  avant: number;
  /** Sièges facturés après. */
  apres: number;
  /**
   * Prix mensuel de la DERNIÈRE place occupée, en centimes (les places ne
   * coûtent plus toutes la même chose). `null` pour un forfait sans tarif.
   */
  prixParSiegeCents: number | null;
  /** L'alignement chez Stripe a-t-il abouti ? */
  aligne: boolean;
  /** Motif quand il n'a pas abouti : `no_subscription`, `stripe_absent`… */
  motif?: string;
}

/**
 * Réaligne la facturation sur les sièges réellement occupés.
 *
 * `avant` est le nombre AU MOMENT DE L'APPEL tel que Stripe le portait — pas une
 * valeur recalculée : c'est ce qui permet d'annoncer honnêtement « votre facture
 * passe de X à Y » sans le déduire.
 */
export async function realignerSieges(tenantId: string): Promise<EffetFacturation> {
  // ── ⚠️  LE FORFAIT EST LU ICI, JAMAIS REÇU EN PARAMÈTRE ───────────────────
  //
  //     Il l'était, depuis `session.plan`. Or une session vit plusieurs heures :
  //     un client qui monte de forfait puis retire un collaborateur dans la
  //     foulée aurait vu le tarif de son ANCIEN forfait annoncé à l'écran.
  //
  //     Et surtout, l'acceptation d'une invitation n'a AUCUNE session de
  //     Dirigeant sous la main — c'est l'invité qui agit. Le paramètre rendait
  //     donc l'appel le plus important de tous le plus difficile à écrire.
  const [contexte, sieges] = await Promise.all([
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{
        stripe_subscription_id: string | null;
        plan: PlanId;
      }>("SELECT stripe_subscription_id, plan FROM tenants WHERE id = $1", [tenantId]);
      return rows[0] ?? null;
    }),
    activeSeats(tenantId),
  ]);

  const abonnement = contexte?.stripe_subscription_id ?? null;
  // Prix de la DERNIÈRE place occupée : depuis les prix dégressifs (29/09/2026),
  // toutes les places ne coûtent plus la même chose.
  const prix = contexte ? prixDuSiegeCents(contexte.plan, Math.max(1, sieges)) : null;
  const r = await syncSubscriptionSeats({ subscriptionId: abonnement, seats: sieges });

  return {
    // `syncSubscriptionSeats` ne rend pas l'ancienne quantité ; on ne l'invente
    // pas. L'appelant qui a besoin du « avant » le lit avant d'agir — voir
    // `effetDuRetrait`.
    avant: sieges,
    apres: sieges,
    prixParSiegeCents: prix,
    aligne: r.synced,
    motif: r.reason,
  };
}

/**
 * Ce que coûterait — ou rendrait — un geste, AVANT de le faire.
 *
 * ── Pourquoi l'annoncer avant, et seulement pour le retrait ────────────────
 *
 * Décision du propriétaire : « ne pas trop forcer les doubles étapes pour les
 * invitations, mais demander une validation pour supprimer ». C'est le bon
 * arbitrage, et pour une raison qui dépasse le confort :
 *
 *   • INVITER est réversible et sans perte. Une confirmation à chaque invitation
 *     transforme la croissance d'une équipe en corvée, sur le geste même que le
 *     produit veut encourager ;
 *   • RETIRER coupe l'accès de quelqu'un à son outil de travail ET modifie la
 *     facture. Deux conséquences, dont une irréversible sur le moment.
 *
 * Le montant est donc calculé ici, montré dans la confirmation, et l'écran
 * n'invente rien.
 */
export interface EffetRetrait {
  siegesAvant: number;
  siegesApres: number;
  /** Prix mensuel de la place retirée — la dernière, donc la moins chère. */
  prixParSiegeCents: number | null;
  /** Montant mensuel avant, en centimes. `null` si le forfait n'a pas de tarif. */
  mensuelAvantCents: number | null;
  mensuelApresCents: number | null;
  /** Vrai si un abonnement Stripe existe — sinon rien ne changera de facture. */
  abonnementActif: boolean;
}

export async function effetDuRetrait(
  tenantId: string,
  plan: PlanId,
): Promise<EffetRetrait> {
  const [abonnement, sieges] = await Promise.all([
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ stripe_subscription_id: string | null }>(
        "SELECT stripe_subscription_id FROM tenants WHERE id = $1",
        [tenantId],
      );
      return rows[0]?.stripe_subscription_id ?? null;
    }),
    activeSeats(tenantId),
  ]);

  // ⚠️  Un abonnement porte AU MOINS un siège : `syncSubscriptionSeats` plafonne
  //     à `Math.max(1, …)`. Retirer l'avant-dernier collaborateur ne fait donc
  //     pas tomber la facture à zéro, et l'annoncer serait faux.
  const avant = Math.max(1, sieges);
  const apres = Math.max(1, sieges - 1);

  // Prix DÉGRESSIFS par tranches (29/09/2026) : le retrait enlève la DERNIÈRE
  // place, celle de la tranche la moins chère — les montants se lisent donc sur
  // la grille, jamais « prix × sièges ».
  return {
    siegesAvant: avant,
    siegesApres: apres,
    prixParSiegeCents: prixDuSiegeCents(plan, avant),
    mensuelAvantCents: prixMensuelCents(plan, avant),
    mensuelApresCents: prixMensuelCents(plan, apres),
    abonnementActif: Boolean(abonnement),
  };
}

/**
 * Le forfait immédiatement supérieur, s'il existe.
 *
 * ── À quoi il sert : ne pas transformer le plafond en mur ──────────────────
 *
 * Décision du propriétaire : au plafond, on PROPOSE la montée en un clic.
 *
 * ⚠️  Le plafond n'est pas retiré, et c'est délibéré. Il reste le seul
 *     garde-fou contre une facture qui s'emballe — un enchaînement
 *     d'invitations, ou un défaut, produirait sinon un montant que personne n'a
 *     validé. Mais un refus sec au moment précis où l'entreprise grandit est la
 *     façon la plus sûre de perdre un client : on lui dit donc ce que coûte la
 *     marche suivante, et on la lui fait franchir d'un bouton.
 *
 * `enterprise` n'a pas de tarif public : on ne propose alors rien à cliquer, on
 * renvoie vers un contact.
 */
export interface Montee {
  plan: PlanId;
  labelFr: string;
  maxSeats: number;
  /** Prix de la PREMIÈRE place du forfait supérieur (le plus élevé de sa grille). */
  prixParSiegeCents: number | null;
  /** Sa grille dégressive, bornée à son plafond de places. */
  tranches: TrancheAffichee[];
  /** Faux quand le forfait se négocie : aucun bouton, un contact. */
  souscriptibleEnLigne: boolean;
}

export function monteeDepuis(plan: PlanId): Montee | null {
  const rangCourant = planRank(plan);
  // Seulement les forfaits PROPOSÉS : ni le Freemium (plus vendu), ni l'état
  // « sans forfait » ne sont une montée (16/10/2026).
  const suivants = (Object.keys(PLANS) as PlanId[])
    .filter((p) => estPropose(p) && planRank(p) > rangCourant)
    .sort((a, b) => planRank(a) - planRank(b));

  const suivant = suivants[0];
  if (!suivant) return null;

  const def = PLANS[suivant];
  return {
    plan: suivant,
    labelFr: def.labelFr,
    maxSeats: def.maxSeats,
    prixParSiegeCents: prixDuSiegeCents(suivant, 1),
    tranches: tranchesAffichees(suivant),
    souscriptibleEnLigne: estPayant(suivant),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Le rattrapage
// ═══════════════════════════════════════════════════════════════════════════

export interface Rattrapage {
  examines: number;
  corriges: number;
  echecs: number;
}

/**
 * Recale tous les abonnements sur les sièges réellement occupés.
 *
 * ── Pourquoi ce filet est NÉCESSAIRE et non prudentiel ────────────────────
 *
 * `realignerSieges` est appelée après chaque geste, et elle NE LÈVE JAMAIS :
 * c'est indispensable — un retrait ne doit pas échouer parce que Stripe ne
 * répond pas, sans quoi quelqu'un garderait son accès à cause d'un incident de
 * paiement.
 *
 * ⚠️  Mais ce choix a une conséquence qu'on ne peut pas laisser en l'air : un
 *     échec silencieux laisse l'abonnement DÉCALÉ, indéfiniment. Le commentaire
 *     d'origine affirmait qu'« un écart de facturation se rattrape à l'échéance
 *     suivante » — rien, dans tout le code, ne le rattrapait. Le client
 *     continuait de payer un siège libéré, ou d'en occuper un non facturé, sans
 *     que personne ne s'en aperçoive.
 *
 * Appelé par l'ordonnanceur, avec l'instantané quotidien (toutes les six
 * heures). L'écart maximal devient donc six heures, sur une facturation
 * mensuelle — négligeable, et surtout BORNÉ.
 *
 * ── Il ne touche que ce qui a un abonnement ───────────────────────────────
 *
 * Un client Freemium n'a rien chez Stripe : l'appeler pour lui produirait une
 * requête réseau par passage, pour rien. Le filtre est dans le SQL.
 *
 * ── Lecture globale en SELECT SEUL ────────────────────────────────────────
 *
 * `withAdminRead` (`nodeos_admin`, BYPASSRLS mais lecture seule) pour la liste
 * des abonnements ; `activeSeats` sous le contexte de CHAQUE client pour le
 * décompte. Le rôle d'administration ne peut rien écrire, ce qui garantit que
 * ce rattrapage ne modifie aucune donnée de client — il ne parle qu'à Stripe.
 */
export async function rattraperSieges(): Promise<Rattrapage> {
  const abonnements = await withAdminRead(async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      plan: string;
      stripe_subscription_id: string;
    }>(
      `SELECT id, plan, stripe_subscription_id
         FROM tenants
        WHERE stripe_subscription_id IS NOT NULL`,
    );
    return rows;
  });

  let corriges = 0;
  let echecs = 0;

  for (const t of abonnements) {
    try {
      const sieges = await activeSeats(t.id);
      const r = await syncSubscriptionSeats({
        subscriptionId: t.stripe_subscription_id,
        seats: sieges,
      });
      // `synced` vaut vrai aussi quand la quantité était DÉJÀ juste : on ne
      // compte donc pas les corrections ici, on compte les non-échecs. Stripe
      // ne dit pas s'il a modifié quoi que ce soit, et l'inventer serait faux.
      if (r.synced) corriges++;
      else echecs++;
    } catch (err) {
      // Un client qui échoue n'interrompt pas les autres : c'est un travail de
      // fond, et l'abandonner au premier incident laisserait tous les suivants
      // décalés.
      console.error(`[sieges] rattrapage impossible pour le tenant ${t.id}`, err);
      echecs++;
    }
  }

  return { examines: abonnements.length, corriges, echecs };
}
