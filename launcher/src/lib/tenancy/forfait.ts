import "server-only";

import { withTenant, type TenantTx } from "@/lib/db/tenant";
import { grantPlanCredits } from "@/lib/credits/credits-service";
import { isPlanId, planOf, type PlanId } from "@/config/plans";
import { applyPlanToTenantUsers, activeSeats } from "@/lib/tenancy/provisioning";
import { appsToAddOnUpgrade } from "@/lib/tenancy/site-apps";
import { enqueueSyncStandalone } from "@/lib/frappe-sync/queue";

/**
 * Appliquer un forfait à une entreprise — la SEULE définition.
 *
 * ── Pourquoi ce module existe ───────────────────────────────────────────────
 *
 * Cette logique vivait dans le webhook Stripe, en fonction privée. Elle est
 * pourtant nécessaire à un second appelant : l'exploitant qui accorde un
 * forfait sans passage en caisse — compte de démonstration, geste commercial,
 * compte interne.
 *
 * ⚠️  La recopier aurait été le geste naïf, et ce dépôt vient d'en payer le
 *     prix ailleurs : deux écrans écrivaient le même `Email Account` par deux
 *     chemins qui ne se connaissaient pas. Ici, l'écart aurait été pire, parce
 *     qu'il est INVISIBLE : un forfait accordé par un second chemin donnerait un
 *     client qui paie pour des logiciels que son site n'a pas, avec des rôles
 *     Frappe restés au niveau de l'ancien forfait. Rien ne planterait ; le
 *     client découvrirait « Non autorisé » en ouvrant sa comptabilité.
 *
 * ── Les cinq gestes, et pourquoi aucun n'est facultatif ─────────────────────
 *
 *   1. LE FORFAIT ET LE PLAFOND DE SIÈGES, en base.
 *   2. LES CRÉDITS, avec une référence d'idempotence — un rejeu ne recharge pas.
 *   3. LES LOGICIELS ACHETÉS. Un Freemium n'a que le CRM sur son site : ERPNext
 *      n'y est pas installé, pour ne pas tripler le disque de clients qui n'y
 *      ont pas droit. Sans cette étape, le client reçoit le rôle
 *      « Accounts User » sur un site où la comptabilité n'existe pas.
 *   4. LE PLAFOND DE SIÈGES, appliqué. Il changeait en base sans s'appliquer à
 *      personne.
 *   5. LES RÔLES FRAPPE. Sans eux, l'ERP apparaît dans le hub et refuse l'accès
 *      quand on l'ouvre.
 */

export interface ApplicationForfait {
  tenantId: string;
  plan: PlanId;
  /**
   * Référence d'idempotence du don de crédits.
   *
   * ⚠️  Deux appels portant la MÊME référence n'accordent les crédits qu'une
   *     fois. C'est ce qui protège des rejeux de Stripe, et c'est aussi ce qui
   *     permet à l'exploitant de rejouer sa commande sans doubler un pool.
   */
  ref: string;
  /** Motif inscrit au journal des crédits. */
  raison: string;
  subscriptionId?: string | null;
  /** Fin de période, en secondes epoch (format Stripe). */
  currentPeriodEnd?: number | null;
  /**
   * EFFACE le lien d'abonnement au lieu de le conserver.
   *
   * ⚠️  Nécessaire à la rétrogradation : par défaut les deux champs sont posés
   *     en `COALESCE`, donc un `null` les CONSERVE — ce qui est juste pour un
   *     renouvellement, et faux pour une résiliation. Sans ce drapeau, un tenant
   *     redescendu en Freemium garderait un identifiant d'abonnement supprimé
   *     chez Stripe, et la tâche de relance retenterait indéfiniment de
   *     l'annuler.
   */
  effacerAbonnement?: boolean;
  /**
   * Appelé quand des sièges ont été désactivés, pour resynchroniser la quantité
   * facturée. Absent hors contexte Stripe : il n'y a alors rien à facturer.
   */
  surSiegesReduits?: (sieges: number) => Promise<void>;
  /** Préfixe des messages de journal, pour distinguer les appelants. */
  origine?: string;
}

export interface RapportForfait {
  forfaitPrecedent: PlanId | null;
  logicielsEnfiles: string[];
  siegesDesactives: number;
  accesMisAJour: number;
  modules: string[];
}

export async function appliquerForfait(
  params: ApplicationForfait,
): Promise<RapportForfait> {
  const { tenantId, plan, ref, raison } = params;
  const origine = params.origine ?? "forfait";
  const definition = planOf(plan);

  // ── L'ANCIEN forfait doit être lu AVANT d'être écrasé ─────────────────────
  //
  // C'est l'écart entre l'ancien et le nouveau qui dit quels logiciels
  // installer. Une fois `plan` mis à jour, l'ancien est définitivement perdu et
  // l'écart se calculerait à vide.
  //
  // Lecture puis écriture dans la MÊME transaction, avec `FOR UPDATE` : la ligne
  // est verrouillée entre les deux, donc deux applications concurrentes ne
  // peuvent pas lire le même « ancien forfait » et enfiler deux installations.
  const precedent = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: string }>(
      "SELECT plan FROM tenants WHERE id = $1 FOR UPDATE",
      [tenantId],
    );
    const avant = rows[0]?.plan ?? null;

    await tx.query(
      params.effacerAbonnement
        ? `UPDATE tenants
              SET plan = $2, max_seats = $3,
                  stripe_subscription_id = NULL,
                  current_period_end = NULL,
                  updated_at = now()
            WHERE id = $1`
        : `UPDATE tenants
              SET plan = $2, max_seats = $3,
                  stripe_subscription_id = COALESCE($4, stripe_subscription_id),
                  current_period_end = COALESCE($5, current_period_end),
                  updated_at = now()
            WHERE id = $1`,
      params.effacerAbonnement
        ? [tenantId, plan, definition.maxSeats]
        : [
            tenantId,
            plan,
            definition.maxSeats,
            params.subscriptionId ?? null,
            params.currentPeriodEnd ? new Date(params.currentPeriodEnd * 1000) : null,
          ],
    );

    return avant;
  });

  await grantPlanCredits({ tenantId, plan, reason: raison, ref });

  // ── Installer les logiciels que le forfait ouvre ──────────────────────────
  //
  // ENFILÉ, jamais appelé en direct : `bench install-app erpnext` prend ~40 s.
  // Stripe abandonne à ~10 s puis rejoue, et un appel direct produirait un
  // webhook en échec permanent et des installations concurrentes.
  //
  // Enfilé AVANT `applyPlanToTenantUsers`, qui enfile les `update_app_roles` :
  // sa transaction étant postérieure, son `created_at` l'est aussi, et l'ordre
  // de traitement est garanti.
  let logicielsEnfiles: string[] = [];
  if (precedent && isPlanId(precedent)) {
    const manquants = appsToAddOnUpgrade(precedent, plan);
    if (manquants.length > 0) {
      const pays = await withTenant(tenantId, async (tx) => {
        const { rows } = await tx.query<{ country: string | null }>(
          "SELECT country FROM tenants WHERE id = $1",
          [tenantId],
        );
        return rows[0]?.country ?? "France";
      });

      await enqueueSyncStandalone({
        tenantId,
        operation: "install_site_apps",
        payload: { apps: manquants, country: pays },
      });
      logicielsEnfiles = manquants;

      console.info(
        `[${origine}] tenant=${tenantId} ${precedent} → ${plan} : ` +
          `installation enfilée [${manquants.join(", ")}]`,
      );
    }
  }

  // ── Rétrogradation entre forfaits PAYANTS ────────────────────────────────
  //
  // Pro Business (20 sièges) → Starter (7) : le plafond changeait en base sans
  // s'appliquer à personne. Les comptes en trop sont désactivés — jamais
  // supprimés.
  let siegesDesactives = 0;
  if (definition.maxSeats > 0) {
    siegesDesactives = await withTenant(tenantId, (tx) =>
      appliquerPlafondSieges(tx, tenantId, definition.maxSeats, origine),
    );

    if (siegesDesactives > 0 && params.surSiegesReduits) {
      await params.surSiegesReduits(await activeSeats(tenantId));
    }
  }

  const rapport = await applyPlanToTenantUsers(tenantId, plan);
  console.info(
    `[${origine}] tenant=${tenantId} → ${plan} : ${rapport.usersUpdated} accès mis à jour, ` +
      `logiciels [${rapport.modules.join(", ")}]`,
  );

  return {
    forfaitPrecedent: precedent && isPlanId(precedent) ? precedent : null,
    logicielsEnfiles,
    siegesDesactives,
    accesMisAJour: rapport.usersUpdated,
    modules: rapport.modules,
  };
}

/**
 * Ramène le nombre de comptes actifs sous le plafond du forfait.
 *
 * Les Dirigeants sont conservés en priorité, puis les plus anciens : un
 * plafond atteint ne doit jamais laisser une entreprise sans administrateur.
 * Les comptes en trop sont DÉSACTIVÉS, jamais supprimés — leurs données et
 * leur historique restent, et un retour au forfait supérieur les réactive.
 */
async function appliquerPlafondSieges(
  tx: TenantTx,
  tenantId: string,
  maxSeats: number,
  origine: string,
): Promise<number> {
  const enTrop = await tx.query<{ id: string; email: string }>(
    `SELECT id, email FROM users
      WHERE deactivated_at IS NULL
      ORDER BY (role = 'manager') DESC, created_at ASC
      OFFSET $1`,
    [maxSeats],
  );

  for (const user of enTrop.rows) {
    await tx.query(
      "UPDATE users SET deactivated_at = now(), updated_at = now() WHERE id = $1",
      [user.id],
    );
    await tx.query(
      `INSERT INTO frappe_sync_queue (tenant_id, user_id, operation, payload)
       VALUES ($1, $2, 'deactivate_user', $3)`,
      [tenantId, user.id, JSON.stringify({ email: user.email })],
    );
  }

  if (enTrop.rowCount > 0) {
    console.warn(
      `[${origine}] tenant ${tenantId} — ${enTrop.rowCount} compte(s) DÉSACTIVÉ(S) ` +
        `(non supprimés) pour respecter le plafond de ${maxSeats} sièges.`,
    );
  }

  return enTrop.rowCount;
}
