import { Pool, type PoolClient } from "pg";

/**
 * Pools PostgreSQL du launcher.
 *
 * ── Deux rôles, deux pools ───────────────────────────────────────────────────
 *
 *   DATABASE_URL         → nodeos_app     : requêtes issues d'une requête HTTP.
 *   DATABASE_URL_WORKER  → nodeos_worker  : tâches de fond (retry Frappe).
 *
 * Aucun des deux n'est propriétaire des tables, et aucun n'a BYPASSRLS. Le
 * compte propriétaire n'est PAS présent dans ce conteneur : il n'existe que
 * dans le service `migrate` du docker-compose.
 *
 * ── Pourquoi un singleton global ─────────────────────────────────────────────
 * En dev, le rechargement à chaud réévalue les modules : sans cette rétention
 * sur `globalThis`, chaque rechargement ouvrirait un pool de plus et finirait
 * par épuiser `max_connections`.
 */

const globalForDb = globalThis as unknown as {
  __nodeosAppPool?: Pool;
  __nodeosWorkerPool?: Pool;
};

function createPool(dsn: string, label: string): Pool {
  const pool = new Pool({
    connectionString: dsn,
    max: 10,
    idleTimeoutMillis: 30_000,
    // Sans plafond, une base saturée fait pendre les requêtes utilisateur
    // indéfiniment au lieu de renvoyer une erreur franche.
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });

  // Un pool sans gestionnaire d'erreur fait tomber le process Node entier sur
  // une simple coupure réseau côté base.
  pool.on("error", (err) => {
    console.error(`[db:${label}] erreur inattendue sur un client au repos`, err);
  });

  return pool;
}

function requireDsn(name: string): string {
  const dsn = process.env[name];
  if (!dsn) {
    throw new Error(
      `${name} manquant : le launcher ne peut pas joindre PostgreSQL. ` +
        "Copier .env.example en .env, puis appliquer les migrations.",
    );
  }
  return dsn;
}

export function appPool(): Pool {
  globalForDb.__nodeosAppPool ??= createPool(requireDsn("DATABASE_URL"), "app");
  return globalForDb.__nodeosAppPool;
}

export function workerPool(): Pool {
  globalForDb.__nodeosWorkerPool ??= createPool(
    requireDsn("DATABASE_URL_WORKER"),
    "worker",
  );
  return globalForDb.__nodeosWorkerPool;
}

/** Vrai si la configuration base est présente — pour dégrader proprement. */
export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export type { PoolClient };
