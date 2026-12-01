import { Pool } from "pg";
import type { TenantTx } from "@/lib/db/tenant";

/**
 * Pool de LECTURE GLOBALE, réservé au tableau de bord d'exploitation.
 *
 * ── Pourquoi un troisième pool ──────────────────────────────────────────────
 *
 * Le tableau de bord compte les entreprises, les utilisateurs et les coûts sur
 * l'ENSEMBLE de la population. C'est précisément ce que la RLS interdit : sous
 * contexte de tenant, il ne verrait qu'un client ; sans contexte, rien du tout.
 *
 * L'alternative aurait été d'ajouter « OU mode administrateur » à chaque policy,
 * pilotée par un paramètre de session. Ce serait le pire choix : le pool
 * applicatif — celui qui sert toutes les requêtes des clients — aurait alors le
 * pouvoir de désactiver son propre cloisonnement. La RLS est la défense de
 * dernier recours contre une faille dans ce pool ; l'affaiblir pour un écran
 * d'administration reviendrait à troquer la protection contre le confort.
 *
 * `nodeos_admin` porte donc BYPASSRLS, mais :
 *   • n'est pas superutilisateur ;
 *   • n'a que le SELECT — un tableau de bord LIT, il ne corrige rien ;
 *   • a ses propres identifiants, révocables sans toucher au reste.
 *
 * ⚠️  Ce DSN donne la lecture de toutes les données de tous les clients. Il ne
 *     doit jamais servir à autre chose qu'à ce tableau de bord : chaque appelant
 *     supplémentaire élargit d'autant la surface où une erreur de filtre
 *     mélangerait les données de deux entreprises.
 */

const globalForAdminDb = globalThis as unknown as { __nodeosAdminPool?: Pool };

export function isAdminDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL_ADMIN);
}

function adminPool(): Pool {
  const dsn = process.env.DATABASE_URL_ADMIN;
  if (!dsn) {
    throw new Error(
      "DATABASE_URL_ADMIN manquant : le tableau de bord d'exploitation ne peut " +
        "pas lire au-delà d'un seul client.",
    );
  }

  globalForAdminDb.__nodeosAdminPool ??= (() => {
    const pool = new Pool({
      connectionString: dsn,
      // Deux connexions suffisent : un seul écran, consulté par une personne.
      // Un pool large immobiliserait des connexions au détriment des clients.
      max: 2,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Plus large que le pool applicatif : ce sont des agrégats sur toute la
      // population, pas des lectures d'une ligne.
      statement_timeout: 30_000,
    });
    pool.on("error", (err) => {
      console.error("[db:admin] erreur inattendue sur un client au repos", err);
    });
    return pool;
  })();

  return globalForAdminDb.__nodeosAdminPool;
}

/**
 * Lecture agrégée sur toute la population.
 *
 * La transaction est explicitement `READ ONLY` : le rôle n'a déjà que le SELECT,
 * mais l'annoncer à PostgreSQL fait échouer toute écriture au plus tôt et rend
 * l'intention lisible depuis les journaux de la base.
 */
/**
 * Transaction d'exploitation EN ÉCRITURE.
 *
 * ── Pourquoi elle existe, et pourquoi elle reste minuscule ──────────────────
 *
 * `withAdminRead` ouvre `BEGIN READ ONLY` à dessein : le rôle d'exploitation a
 * BYPASSRLS, et lui interdire d'écrire garantit qu'aucun chemin d'administration
 * ne peut modifier la donnée d'un client en contournant l'isolation.
 *
 * Un seul travail a besoin d'écrire avec ce rôle : l'instantané quotidien des
 * abonnements. Il photographie TOUS les tenants, donc aucun contexte de tenant
 * ne peut être posé — et `withoutTenant` (rôle applicatif, soumis à RLS) serait
 * refusé par la politique de la table.
 *
 * ⚠️  N'ÉLARGISSEZ PAS L'USAGE. Un seul appelant :
 *     `lib/admin/instantanes.ts`. Toute autre écriture d'exploitation doit
 *     passer par `withTenant`, avec le contexte du client concerné — c'est ce
 *     qui garantit qu'on écrit chez le bon.
 */
export async function withAdminWrite<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  const client = await adminPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn({
      query: (text: string, values?: unknown[]) => client.query(text, values),
    } as TenantTx);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // La connexion est peut-être déjà tombée ; l'erreur d'origine prime.
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function withAdminRead<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  const client = await adminPool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    const result = await fn({
      query: (text: string, values?: unknown[]) => client.query(text, values),
    } as TenantTx);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // La connexion est peut-être déjà tombée ; l'erreur d'origine prime.
    }
    throw err;
  } finally {
    client.release();
  }
}
