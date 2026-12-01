import type { PoolClient, QueryResultRow } from "pg";
import { appPool, workerPool } from "./pool";

/**
 * Exécution de requêtes sous contexte de tenant, pour que la RLS s'applique.
 *
 * ── Le point à ne jamais casser ──────────────────────────────────────────────
 *
 * `SET LOCAL app.current_tenant_id` ne vaut que pour la transaction en cours,
 * SUR LA CONNEXION où il a été posé. Les policies lisent ce réglage.
 *
 * Conséquence : il est impossible de poser le tenant puis de requêter via
 * `pool.query()`, qui prend une connexion arbitraire du pool — la requête
 * partirait sans contexte et la RLS ne renverrait AUCUNE ligne (elle ne
 * renverrait pas tout : c'est le bon sens de l'échec, mais le code semblerait
 * simplement « ne rien trouver »).
 *
 * D'où cette API : on réserve un client, on ouvre une transaction, on pose le
 * tenant, et le callback ne reçoit QUE ce client. Il n'y a pas de chemin
 * permettant de requêter une table tenant hors contexte.
 *
 * `set_config(..., true)` est l'équivalent paramétrable de `SET LOCAL` — un
 * `SET LOCAL x = $1` n'est pas accepté par PostgreSQL.
 */

export interface TenantTx {
  query<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>;
}

function wrap(client: PoolClient): TenantTx {
  return {
    async query(sql, params) {
      const res = await client.query(sql, params as never[]);
      return { rows: res.rows as never[], rowCount: res.rowCount ?? 0 };
    },
  };
}

/**
 * Ouvre une transaction portant le contexte du tenant, et la valide si le
 * callback aboutit. Toute exception annule la transaction entière.
 */
export async function withTenant<T>(
  tenantId: string,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  const client = await appPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
      tenantId,
    ]);
    const result = await fn(wrap(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // La connexion est peut-être déjà perdue : l'erreur d'origine primait.
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transaction SANS contexte de tenant.
 *
 * Réservée aux tables globales qui n'en portent pas : `app_role_catalog`,
 * `stripe_events`, `rate_limits`. Sur une table protégée par RLS, une requête
 * lancée ici ne verra rien — ce qui est le comportement voulu, mais signale
 * alors une erreur d'appel.
 */
export async function withoutTenant<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  const client = await appPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(wrap(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* voir ci-dessus */
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transaction du worker de fond.
 *
 * Le rôle `nodeos_worker` dispose d'une policy d'accès inter-tenant sur la SEULE
 * table `frappe_sync_queue`. Pour toucher `users`, il doit poser le tenant de la
 * ligne qu'il traite — d'où le paramètre optionnel.
 */
export async function withWorker<T>(
  tenantId: string | null,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  const client = await workerPool().connect();
  try {
    await client.query("BEGIN");
    if (tenantId) {
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
        tenantId,
      ]);
    }
    const result = await fn(wrap(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* voir ci-dessus */
    }
    throw err;
  } finally {
    client.release();
  }
}
