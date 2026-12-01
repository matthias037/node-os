import { withTenant, withWorker, type TenantTx } from "@/lib/db/tenant";
import { planIncludesErpnext } from "@/lib/tenancy/site-apps";
import { isPlanId } from "@/config/plans";

/**
 * File de synchronisation Frappe.
 *
 * ── Ce qu'elle remplace ──────────────────────────────────────────────────────
 *
 * Le code précédent se contentait d'un `console.warn` :
 *
 *   "[Provisioning] Frappe API status: … User flagged for background retry queue."
 *
 * Aucune file n'existait. Le compte était perdu, l'inscription renvoyait
 * néanmoins « Compte créé et logiciels configurés avec succès ! », et les logs
 * montraient un échec sur 100 % des inscriptions sans que rien ne le signale.
 *
 * ── Propriétés tenues ────────────────────────────────────────────────────────
 *
 *   • l'inscription n'est jamais bloquée par une panne Frappe ;
 *   • toute opération échouée laisse une ligne exploitable ;
 *   • les tentatives sont plafonnées (`max_attempts`), avec un recul
 *     exponentiel — pas de rejeu infini silencieux ;
 *   • au-delà du plafond, la ligne passe en `failed` et devient visible pour
 *     l'alerte (cf. `pendingAlerts`).
 */

export type SyncOperation =
  | "provision_site"
  | "provision_tenant"
  // Import des fiches proposées par l'assistant AVANT l'inscription. Enfilée
  // après `provision_tenant`, donc traitée après lui : la file est FIFO par
  // date de création, et le site existe quand cette opération démarre.
  | "import_fiches"
  | "create_user"
  | "update_app_roles"
  | "deactivate_user"
  | "apply_ai_settings"
  | "install_site_apps"
  // Une occurrence d'automatisation. UNE SEULE opération pour tout Autopilot,
  // quel que soit le nombre d'actions : c'est le payload qui dit laquelle, et le
  // registre en code qui la valide. Ajouter une action ne touche donc plus à la
  // base — voir migration 037.
  | "autopilot_run";

/**
 * Création du site Frappe dédié du tenant.
 *
 * Sans champ : tout ce qu'il faut (nom de l'entreprise, site déjà attribué ou
 * non) se lit dans `tenants` au moment du traitement. Recopier le nom ici
 * ouvrirait la porte à un payload périmé — une entreprise renommée entre
 * l'enfilement et le traitement donnerait un site dérivé d'un nom qui n'existe
 * plus.
 */
export type ProvisionSitePayload = Record<string, never>;

/**
 * Applications à installer sur le site EXISTANT du tenant, après une montée
 * de forfait.
 *
 * ⚠️  Les applications sont figées dans le payload, contrairement à
 *     `ProvisionSitePayload` qui relit tout au traitement. C'est délibéré : ce
 *     qu'il faut installer découle du forfait AVANT et du forfait APRÈS. Au
 *     moment où le worker traite la ligne, `tenants.plan` porte déjà le nouveau
 *     forfait et l'ancien est perdu — recalculer donnerait un écart vide, donc
 *     aucune installation. C'est exactement le défaut que cette opération
 *     corrige, il ne faut pas le réintroduire par la porte du payload.
 */
export interface InstallSiteAppsPayload {
  apps: string[];
  /** Détermine le plan comptable posé avec ERPNext. */
  country?: string;
}

export interface CreateUserPayload {
  email: string;
  fullName: string;
  roles: string[];
  /** Mot de passe initial, uniquement en attente de la première synchro. */
  password?: string;
  /**
   * Société sur laquelle cloisonner l'utilisateur.
   *
   * Portée par le payload plutôt que par une opération distincte : la permission
   * doit être posée APRÈS la création du compte, et les regrouper garantit cet
   * ordre sans introduire de dépendance entre deux lignes de file.
   */
  companyName?: string;
}

/**
 * Provisionnement complet d'un nouvel espace, en une seule opération.
 *
 * ── Pourquoi une opération composite ─────────────────────────────────────────
 *
 * Société, utilisateur et cloisonnement doivent réussir ENSEMBLE pour qu'un
 * espace soit utilisable, et dans cet ordre : la `User Permission` référence la
 * société, qui doit donc exister d'abord.
 *
 * Trois lignes de file reliées par des dépendances auraient imposé un
 * ordonnanceur à écrire et à maintenir. Une seule ligne rejouée en entier donne
 * le même résultat, parce que chaque écriture Frappe est idempotente : la
 * société existante est laissée telle quelle, l'utilisateur est mis à jour et la
 * permission n'est pas dupliquée.
 */
export interface ProvisionTenantPayload {
  company: {
    name: string;
    abbr: string;
    country: string;
    currency: string;
    domain?: string;
  };
  manager: {
    email: string;
    fullName: string;
    roles: string[];
    password?: string;
  };
}

export interface UpdateRolesPayload {
  email: string;
  roles: string[];
}

export interface DeactivateUserPayload {
  email: string;
  /**
   * Vrai pour RÉACTIVER le compte Frappe, faux pour le désactiver.
   *
   * ── Une opération pour les deux sens, et c'est voulu ───────────────────────
   *
   * ⚠️  Deux opérations distinctes se seraient dépilées dans l'ordre de la file,
   *     mais leurs ÉCHECS auraient divergé : un « désactiver » abandonné suivi
   *     d'un « réactiver » réussi laisserait un compte actif que le Dirigeant
   *     croit retiré, ou l'inverse. Un seul verbe, une seule ligne par geste,
   *     et le dernier enfilé gagne.
   *
   * Optionnel pour ne pas invalider les charges déjà en file au moment du
   * déploiement : leur absence vaut « désactiver », le seul sens qui existait.
   */
  actif?: boolean;
}

/**
 * Réglages IA à répercuter sur le site.
 *
 * Sans champ : la valeur est relue dans `tenants` au moment du traitement. La
 * recopier dans le payload créerait un réglage périmé si le client la change
 * deux fois de suite avant que la file ne soit dépilée.
 */
export type ApplyAiSettingsPayload = Record<string, never>;

/**
 * Une occurrence d'automatisation à exécuter.
 *
 * ⚠️  Ne porte QUE des identifiants. Le nom de la tâche, ses paramètres et son
 *     créateur sont relus à l'exécution : recopiés ici, ils seraient périmés dès
 *     que le client modifie son automatisation entre l'enfilement et le
 *     traitement — et il le fait justement quand elle ne lui convient pas.
 */
export interface AutopilotRunPayload {
  executionId: string;
  tacheId: string;
}

export type SyncPayload =
  | ApplyAiSettingsPayload
  | ProvisionSitePayload
  | ProvisionTenantPayload
  | CreateUserPayload
  | UpdateRolesPayload
  | DeactivateUserPayload
  | InstallSiteAppsPayload
  | AutopilotRunPayload;

export interface QueueItem {
  id: string;
  tenantId: string;
  userId: string | null;
  operation: SyncOperation;
  payload: SyncPayload;
  attempts: number;
  maxAttempts: number;
}

/**
 * Ajoute une opération à la file, dans la transaction de l'appelant.
 *
 * Prend une `TenantTx` plutôt que d'ouvrir la sienne : l'enfilement doit être
 * atomique avec la création de l'utilisateur en base. Sinon un incident entre les
 * deux laisserait un utilisateur sans opération de synchro — précisément le cas
 * qu'on cherche à éliminer.
 */
export async function enqueueSync(
  tx: TenantTx,
  params: {
    tenantId: string;
    userId?: string | null;
    operation: SyncOperation;
    payload: SyncPayload;
  },
): Promise<void> {
  await tx.query(
    `INSERT INTO frappe_sync_queue (tenant_id, user_id, operation, payload)
     VALUES ($1, $2, $3, $4)`,
    [
      params.tenantId,
      params.userId ?? null,
      params.operation,
      JSON.stringify(params.payload),
    ],
  );
}

/** Variante hors transaction, pour les appels isolés. */
export async function enqueueSyncStandalone(params: {
  tenantId: string;
  userId?: string | null;
  operation: SyncOperation;
  payload: SyncPayload;
}): Promise<void> {
  await withTenant(params.tenantId, (tx) => enqueueSync(tx, params));
}

/**
 * Réserve un lot d'opérations à traiter.
 *
 * `FOR UPDATE SKIP LOCKED` est le point important : deux workers concurrents ne
 * réservent jamais la même ligne, et aucun n'attend l'autre. Le passage immédiat
 * en `processing` évite qu'une ligne soit reprise après un redémarrage brutal
 * pendant son traitement (elle sera récupérée par `requeueStale`).
 */
export async function claimBatch(limit = 10): Promise<QueueItem[]> {
  return withWorker(null, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      tenant_id: string;
      user_id: string | null;
      operation: SyncOperation;
      payload: SyncPayload;
      attempts: number;
      max_attempts: number;
    }>(
      `UPDATE frappe_sync_queue
          SET status = 'processing', updated_at = now()
        WHERE id IN (
          SELECT id FROM frappe_sync_queue
           WHERE status = 'pending'
             AND next_attempt_at <= now()
           -- provision_site d'abord, à égalité d'ancienneté : il est enfilé dans
           -- la MÊME transaction que provision_tenant, donc avec le même
           -- created_at (now() est figé sur la transaction). Trier sur la seule
           -- date rendrait l'ordre indéterminé, et le tenant serait traité avant
           -- que son site existe.
           --
           -- install_site_apps relève de la même règle, à la montée de forfait :
           -- il doit précéder les update_app_roles qu'applyPlanToTenantUsers
           -- enfile juste après. Poser « Accounts User » sur un site où ERPNext
           -- n'est pas encore installé attribue un rôle qui n'existe pas.
           -- (Pas de backtick dans ce commentaire : il terminerait le gabarit TS.)
           ORDER BY created_at,
                    CASE operation
                      WHEN 'provision_site' THEN 0
                      WHEN 'install_site_apps' THEN 0
                      ELSE 1
                    END
           LIMIT $1
           FOR UPDATE SKIP LOCKED
        )
        RETURNING id, tenant_id, user_id, operation, payload, attempts, max_attempts`,
      [limit],
    );

    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      operation: r.operation,
      payload: r.payload,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
    }));
  });
}

/** Marque l'opération réussie et met à jour le drapeau de synchro du user. */
export async function markDone(item: QueueItem): Promise<void> {
  await withWorker(item.tenantId, async (tx) => {
    // ⚠️  Le mot de passe du Dirigeant (`provision_tenant`) ou de l'invité
    //     (`create_user`) voyage EN CLAIR dans la charge utile, et il y
    //     restait après usage : relevé le 25/09/2026, treize lignes « done »
    //     gardaient le mot de passe de leur titulaire, lisible par quiconque
    //     lit cette table. Une fois l'opération aboutie, il ne sert plus à rien
    //     — il est effacé dans la même écriture.
    await tx.query(
      `UPDATE frappe_sync_queue
          SET status = 'done', last_error = NULL, updated_at = now(),
              payload = payload #- '{manager,password}' #- '{password}'
        WHERE id = $1`,
      [item.id],
    );

    // `users` reste protégé par RLS pour le worker : le contexte tenant posé par
    // withWorker est ce qui autorise cette écriture, et rien d'autre.
    if (item.userId && (item.operation === "create_user" || item.operation === "provision_tenant")) {
      await tx.query(
        `UPDATE users
            SET frappe_synced = TRUE, frappe_synced_at = now(), updated_at = now()
          WHERE id = $1`,
        [item.userId],
      );
    }

    // Le provisionnement complet marque aussi la fin de l'onboarding et rattache
    // le tenant à sa société ERPNext : c'est ce couple que l'écran de suivi et
    // le reste de l'application interrogent pour savoir si l'espace est prêt.
    if (item.operation === "provision_tenant") {
      const payload = item.payload as ProvisionTenantPayload;

      // `frappe_company` n'est renseigné QUE si la société existe réellement,
      // c'est-à-dire si le forfait comprend ERPNext. L'écrire sans condition
      // faisait afficher « Société créée dans l'ERP ✓ » à un client Freemium
      // dont le site n'a même pas ERPNext installé.
      const { rows } = await tx.query<{ plan: string }>(
        "SELECT plan FROM tenants WHERE id = $1",
        [item.tenantId],
      );
      const plan = rows[0]?.plan ?? "en_attente";
      const withErpnext = isPlanId(plan) && planIncludesErpnext(plan);

      await tx.query(
        `UPDATE tenants
            SET frappe_company = CASE WHEN $3 THEN $2 ELSE frappe_company END,
                onboarding_completed_at = COALESCE(onboarding_completed_at, now()),
                updated_at = now()
          WHERE id = $1`,
        [item.tenantId, payload.company.name, withErpnext],
      );
    }
  });
}

/**
 * Enregistre un échec et programme le prochain essai.
 *
 * Recul exponentiel plafonné à 1 h : 30 s, 1 min, 2 min, 4 min… Au-delà de
 * `max_attempts`, la ligne bascule en `failed` — c'est ce qui met fin au rejeu
 * et rend l'incident visible.
 */
export async function markFailure(
  item: QueueItem,
  error: string,
  retryable: boolean,
): Promise<{ exhausted: boolean }> {
  const attempts = item.attempts + 1;
  const exhausted = !retryable || attempts >= item.maxAttempts;
  const backoffSeconds = Math.min(3600, 30 * 2 ** (attempts - 1));

  await withWorker(item.tenantId, async (tx) => {
    await tx.query(
      `UPDATE frappe_sync_queue
          SET status = $2,
              attempts = $3,
              last_error = $4,
              next_attempt_at = now() + ($5 || ' seconds')::interval,
              updated_at = now()
        WHERE id = $1`,
      [
        item.id,
        exhausted ? "failed" : "pending",
        attempts,
        error.slice(0, 2000),
        backoffSeconds,
      ],
    );
  });

  return { exhausted };
}

/**
 * Remet une ligne en attente SANS consommer de tentative.
 *
 * Réservé aux défauts de configuration (clé d'API refusée) : le problème n'est ni
 * dans la donnée ni transitoire, et pénaliser la ligne épuiserait toute la file
 * en un passage alors que corriger la clé suffit.
 */
export async function releaseWithoutPenalty(
  item: QueueItem,
  error: string,
): Promise<void> {
  await withWorker(item.tenantId, async (tx) => {
    await tx.query(
      `UPDATE frappe_sync_queue
          SET status = 'pending',
              last_error = $2,
              next_attempt_at = now() + interval '60 seconds',
              updated_at = now()
        WHERE id = $1`,
      [item.id, error.slice(0, 2000)],
    );
  });
}

/**
 * Récupère les lignes restées en `processing` : un worker tué en cours de
 * traitement les laisserait bloquées à jamais.
 */
export async function requeueStale(olderThanMinutes = 15): Promise<number> {
  return withWorker(null, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE frappe_sync_queue
          SET status = 'pending', updated_at = now()
        WHERE status = 'processing'
          AND updated_at < now() - ($1 || ' minutes')::interval`,
      [olderThanMinutes],
    );
    return rowCount;
  });
}

export interface QueueAlert {
  id: string;
  tenantId: string;
  operation: SyncOperation;
  attempts: number;
  lastError: string | null;
}

/**
 * Opérations définitivement en échec et pas encore signalées.
 *
 * Le marquage `alerted_at` garantit qu'un même incident n'alerte qu'une fois,
 * sans quoi le bruit ferait ignorer l'alerte.
 */
export async function pendingAlerts(): Promise<QueueAlert[]> {
  return withWorker(null, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      tenant_id: string;
      operation: SyncOperation;
      attempts: number;
      last_error: string | null;
    }>(
      `UPDATE frappe_sync_queue
          SET alerted_at = now()
        WHERE status = 'failed' AND alerted_at IS NULL
        RETURNING id, tenant_id, operation, attempts, last_error`,
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      operation: r.operation,
      attempts: r.attempts,
      lastError: r.last_error,
    }));
  });
}

/** Compteurs par statut, pour `/api/health` et le diagnostic. */
export async function queueStats(): Promise<Record<string, number>> {
  return withWorker(null, async (tx) => {
    const { rows } = await tx.query<{ status: string; n: number }>(
      "SELECT status, count(*)::int AS n FROM frappe_sync_queue GROUP BY status",
    );
    const stats: Record<string, number> = {
      pending: 0,
      processing: 0,
      done: 0,
      failed: 0,
    };
    for (const r of rows) stats[r.status] = r.n;
    return stats;
  });
}
