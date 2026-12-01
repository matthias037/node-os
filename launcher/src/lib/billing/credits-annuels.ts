import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import { grantPlanCredits } from "@/lib/credits/credits-service";
import { isPlanId } from "@/config/plans";

/**
 * Le renouvellement MENSUEL des crédits, pour les abonnements ANNUELS.
 *
 * ── Pourquoi cette tâche existe ─────────────────────────────────────────────
 *
 * Les crédits sont accordés au rythme des factures : `invoice.paid` du webhook
 * Stripe. Un abonnement mensuel produit douze factures par an, donc douze
 * octrois. Un abonnement annuel n'en produit qu'UNE.
 *
 * Sans cette tâche, un client Starter qui paie l'année d'avance recevrait
 * 3 000 crédits pour douze mois au lieu de 36 000 — un douzième de ce qu'il a
 * acheté. Aucune erreur ne serait levée : ses assistants cesseraient
 * simplement de répondre au bout de quelques semaines, et le journal ne
 * montrerait rien d'anormal.
 *
 * Le forfait promet « 3 000 crédits par mois ». La périodicité de PAIEMENT ne
 * change pas ce que le client reçoit — elle ne change que quand il paie.
 *
 * ── Ce qui garantit qu'un mois n'est ni sauté ni servi deux fois ────────────
 *
 * La référence d'idempotence porte le MOIS : `credits_mensuels:AAAA-MM`. Deux
 * passages le même mois ne créditent qu'une fois, quelle que soit la cadence de
 * l'ordonnanceur — et un mois manqué (serveur arrêté trois jours) est rattrapé
 * au passage suivant, puisque la référence de ce mois-là n'existe pas encore.
 *
 * ⚠️  C'est bien le mois CALENDAIRE et non « 30 jours après le dernier
 *     octroi ». Un décalage de quelques heures à chaque passage finirait par
 *     faire glisser l'octroi d'un mois sur l'autre, et un client perdrait un
 *     mois de crédits une fois par an sans que personne ne sache pourquoi.
 *
 * ── Pourquoi la découverte passe par un index sans RLS ──────────────────────
 *
 * `tenants` porte la RLS forcée : une lecture sans contexte de tenant y rend
 * ZÉRO LIGNE, pas une erreur. Une tâche de fond qui l'interrogerait
 * directement ne servirait donc jamais personne, en silence. D'où
 * `credits_annuels_lookup`, tenue par déclencheur — même motif que
 * `past_due_lookup`.
 */

export interface RapportCreditsAnnuels {
  examines: number;
  servis: number;
  echecs: number;
}

/** Le mois courant, en `AAAA-MM`, à Paris. */
function moisCourant(maintenant: Date): string {
  // `fr-CA` rend « AAAA-MM-JJ », le seul format ISO parmi les locales usuelles.
  const [annee, mois] = new Intl.DateTimeFormat("fr-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(maintenant)
    .split("-");
  return `${annee}-${mois}`;
}

export async function renouvelerCreditsAnnuels(
  maintenant: Date = new Date(),
): Promise<RapportCreditsAnnuels> {
  const mois = moisCourant(maintenant);

  // Lecture par le rôle d'administration : BYPASSRLS mais SELECT seul. La table
  // ne contient que des identifiants, un forfait et une date.
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string; plan: string; credits_renewed_at: Date | null }>(
      `SELECT tenant_id, plan, credits_renewed_at
         FROM credits_annuels_lookup
        ORDER BY credits_renewed_at NULLS FIRST`,
    ),
  );

  const rapport: RapportCreditsAnnuels = { examines: rows.length, servis: 0, echecs: 0 };

  for (const ligne of rows) {
    if (!isPlanId(ligne.plan)) {
      // Un forfait inconnu en base ne doit pas faire échouer la passe entière :
      // les autres clients attendent leurs crédits.
      console.error(
        `[credits annuels] tenant=${ligne.tenant_id} : forfait « ${ligne.plan} » inconnu, ignoré.`,
      );
      rapport.echecs += 1;
      continue;
    }

    // Filtre de balayage : si le dernier octroi tombe dans le mois courant,
    // rien à faire. L'idempotence dure reste la référence, en base.
    if (ligne.credits_renewed_at && moisCourant(ligne.credits_renewed_at) === mois) {
      continue;
    }

    try {
      await grantPlanCredits({
        tenantId: ligne.tenant_id,
        plan: ligne.plan,
        reason: `Crédits mensuels du forfait (abonnement annuel, ${mois})`,
        ref: `credits_mensuels:${mois}`,
      });
      rapport.servis += 1;
    } catch (error) {
      // Un client qui échoue ne doit pas priver les suivants. L'échec est
      // compté : l'ordonnanceur lève une alerte si le compte n'est pas nul.
      console.error(
        `[credits annuels] tenant=${ligne.tenant_id} : octroi mensuel impossible.`,
        error,
      );
      rapport.echecs += 1;
    }
  }

  return rapport;
}

/**
 * Enregistre la périodicité réellement souscrite.
 *
 * ⚠️  Appelée avec la valeur lue sur le PRIX de l'abonnement Stripe, jamais
 *     avec ce que le navigateur a demandé : c'est le paiement qui fait foi, pas
 *     l'intention. Un client qui ouvrirait un paiement annuel puis paierait
 *     autre chose ne doit pas se retrouver marqué « annuel ».
 */
export async function enregistrerPeriodicite(
  tenantId: string,
  interval: "month" | "year",
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      "UPDATE tenants SET billing_interval = $2, updated_at = now() WHERE id = $1",
      [tenantId, interval],
    ),
  );
}
