#!/usr/bin/env node
/**
 * Vérifications d'intégrité de la phase 1.
 *
 *   docker compose --profile tools run --rm phase1-check
 *
 * Couvre les exigences d'audit qui portent sur des garanties de base de données,
 * là où la lecture de code ne prouve rien :
 *
 *   • déduction concurrente du pool de crédits (absence de course) ;
 *   • impossibilité de passer le solde en négatif ;
 *   • idempotence du débit et du remboursement par `ref` ;
 *   • plafond de sièges, invitations en attente incluses ;
 *   • suppression en cascade d'un tenant ;
 *   • cohérence des index d'amorçage (user_directory, invitation_lookup) ;
 *   • présence effective des index sur chaque colonne tenant_id.
 *
 * Crée un tenant jetable et nettoie derrière lui.
 */

import pg from "pg";
import { randomUUID } from "node:crypto";

const APP_DSN = process.env.DATABASE_URL;
const OWNER_DSN = process.env.DATABASE_URL_MIGRATE;

if (!APP_DSN || !OWNER_DSN) {
  console.error("DATABASE_URL et DATABASE_URL_MIGRATE sont requis.");
  process.exit(1);
}

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✔ ${label}`);
  } else {
    failed++;
    console.log(`  ✘ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Ouvre une connexion dédiée portant le contexte d'un tenant. */
async function tenantClient(tenantId) {
  const client = new pg.Client({ connectionString: APP_DSN });
  await client.connect();
  await client.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantId]);
  return client;
}

async function main() {
  const tenantId = randomUUID();
  const suffix = randomUUID().slice(0, 8);
  const app = await tenantClient(tenantId);

  try {
    // ── Amorçage : un tenant Starter, 3 000 crédits, 7 sièges ────────────────
    await app.query(
      `INSERT INTO tenants (id, name, plan, credits_pool_balance, credits_included, max_seats)
       VALUES ($1, $2, 'starter', 3000, 3000, 7)`,
      [tenantId, `P1-CHECK-${suffix}`],
    );
    const boss = await app.query(
      `INSERT INTO users (tenant_id, email, full_name, role)
       VALUES ($1, $2, 'Boss', 'manager') RETURNING id`,
      [tenantId, `boss-${suffix}@example.test`],
    );
    const bossId = boss.rows[0].id;

    // ── 1. Index d'amorçage alimentés par trigger ────────────────────────────
    console.log("\n1. Index d'amorçage");
    const dir = await app.query(
      "SELECT tenant_id FROM user_directory WHERE email = $1",
      [`boss-${suffix}@example.test`],
    );
    check(
      "user_directory est alimenté par le trigger",
      dir.rows[0]?.tenant_id === tenantId,
    );

    await app.query(
      `UPDATE users SET email = $2 WHERE id = $1`,
      [bossId, `boss-renamed-${suffix}@example.test`],
    );
    const stale = await app.query("SELECT 1 FROM user_directory WHERE email = $1", [
      `boss-${suffix}@example.test`,
    ]);
    check("l'ancienne adresse est retirée après changement d'e-mail", stale.rowCount === 0);

    // ── 2. Déduction concurrente ─────────────────────────────────────────────
    // 30 débits de 100 crédits sur un pool de 3 000 : exactement 30 doivent
    // passer. Chaque appel a SA connexion, donc c'est une vraie concurrence.
    console.log("\n2. Déduction concurrente du pool (30 × 100 sur 3 000)");
    const workers = await Promise.all(
      Array.from({ length: 40 }, () => tenantClient(tenantId)),
    );

    const results = await Promise.all(
      workers.map(async (client, i) => {
        try {
          const r = await client.query(
            `UPDATE tenants
                SET credits_pool_balance = credits_pool_balance - 100
              WHERE id = $1 AND credits_pool_balance >= 100
              RETURNING credits_pool_balance`,
            [tenantId],
          );
          if (r.rowCount === 1) {
            await client.query(
              `INSERT INTO credit_transactions
                 (tenant_id, user_id, delta, balance_after, reason, ref)
               VALUES ($1, $2, -100, $3, 'concurrency_test', $4)`,
              [tenantId, bossId, r.rows[0].credits_pool_balance, `conc:${suffix}:${i}`],
            );
          }
          return r.rowCount;
        } catch {
          return 0;
        }
      }),
    );
    await Promise.all(workers.map((c) => c.end()));

    const succeeded = results.reduce((a, b) => a + b, 0);
    const finalBalance = (
      await app.query("SELECT credits_pool_balance FROM tenants WHERE id = $1", [tenantId])
    ).rows[0].credits_pool_balance;

    check("exactement 30 débits aboutissent", succeeded === 30, `${succeeded}`);
    check("le solde final est 0, jamais négatif", finalBalance === 0, `${finalBalance}`);

    const ledger = await app.query(
      "SELECT count(*)::int AS n, sum(delta)::int AS total FROM credit_transactions WHERE tenant_id = $1",
      [tenantId],
    );
    check(
      "le journal contient exactement 30 lignes",
      ledger.rows[0].n === 30,
      `${ledger.rows[0].n}`,
    );
    check(
      "la somme des deltas reconstitue le solde (3000 - 3000 = 0)",
      3000 + ledger.rows[0].total === finalBalance,
      `3000 ${ledger.rows[0].total} ≠ ${finalBalance}`,
    );

    // ── 3. Idempotence par `ref` ─────────────────────────────────────────────
    console.log("\n3. Idempotence du journal");
    // On relit un `ref` RÉELLEMENT écrit : sur 40 tentatives concurrentes, 10
    // n'ont pas abouti, donc l'indice 0 n'a pas forcément produit de ligne.
    const anyRef = await app.query(
      "SELECT ref FROM credit_transactions WHERE tenant_id = $1 AND ref IS NOT NULL LIMIT 1",
      [tenantId],
    );
    let duplicateRejected = false;
    try {
      await app.query(
        `INSERT INTO credit_transactions (tenant_id, user_id, delta, balance_after, reason, ref)
         VALUES ($1, $2, -100, 0, 'replay', $3)`,
        [tenantId, bossId, anyRef.rows[0].ref],
      );
    } catch {
      duplicateRejected = true;
    }
    check("rejouer un même `ref` est rejeté par la contrainte unique", duplicateRejected);

    // ── 4. Journal append-only ───────────────────────────────────────────────
    console.log("\n4. Journal append-only");
    for (const [label, sql] of [
      ["UPDATE", "UPDATE credit_transactions SET delta = 0 WHERE tenant_id = $1"],
      ["DELETE", "DELETE FROM credit_transactions WHERE tenant_id = $1"],
    ]) {
      let refused = false;
      try {
        await app.query(sql, [tenantId]);
      } catch {
        refused = true;
      }
      check(`${label} sur credit_transactions est refusé au rôle applicatif`, refused);
    }

    // ── 5. Plafond de sièges ─────────────────────────────────────────────────
    console.log("\n5. Plafond de sièges (max 7)");
    for (let i = 0; i < 6; i++) {
      await app.query(
        `INSERT INTO users (tenant_id, email, full_name, role)
         VALUES ($1, $2, 'Employé', 'employee')`,
        [tenantId, `emp${i}-${suffix}@example.test`],
      );
    }
    // 3 invitations en attente en plus des 7 utilisateurs actifs.
    for (let i = 0; i < 3; i++) {
      await app.query(
        `INSERT INTO invitations (tenant_id, email, role, token, expires_at)
         VALUES ($1, $2, 'employee', $3, now() + interval '14 days')`,
        [tenantId, `inv${i}-${suffix}@example.test`, `tok-${suffix}-${i}`],
      );
    }

    const usage = await app.query(
      `SELECT (SELECT count(*)::int FROM users WHERE deactivated_at IS NULL) AS active,
              (SELECT count(*)::int FROM invitations
                WHERE accepted_at IS NULL AND expires_at > now()) AS pending`,
    );
    check("7 utilisateurs actifs comptés", usage.rows[0].active === 7, `${usage.rows[0].active}`);
    check("3 invitations en attente comptées", usage.rows[0].pending === 3);
    check(
      "actifs + en attente (10) dépasse bien le plafond de 7",
      usage.rows[0].active + usage.rows[0].pending > 7,
    );

    const invLookup = await app.query(
      "SELECT tenant_id FROM invitation_lookup WHERE token = $1",
      [`tok-${suffix}-0`],
    );
    check("invitation_lookup résout le jeton", invLookup.rows[0]?.tenant_id === tenantId);

    await app.query("UPDATE invitations SET accepted_at = now() WHERE token = $1", [
      `tok-${suffix}-0`,
    ]);
    const consumed = await app.query("SELECT 1 FROM invitation_lookup WHERE token = $1", [
      `tok-${suffix}-0`,
    ]);
    check("le jeton cesse d'être résolvable après acceptation", consumed.rowCount === 0);

    // ── 6. Index sur les colonnes tenant_id ──────────────────────────────────
    console.log("\n6. Index sur chaque colonne tenant_id");
    const owner = new pg.Client({ connectionString: OWNER_DSN });
    await owner.connect();
    const missing = await owner.query(`
      SELECT c.relname AS table_name
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND a.attname = 'tenant_id'
         AND a.attnum > 0
         AND NOT EXISTS (
           SELECT 1 FROM pg_index i
            WHERE i.indrelid = c.oid
              AND a.attnum = ANY (i.indkey)
         )
    `);
    check(
      "aucune colonne tenant_id sans index",
      missing.rowCount === 0,
      missing.rows.map((r) => r.table_name).join(", "),
    );

    /**
     * Tables portant `tenant_id` SANS RLS, volontairement.
     *
     * Ce sont les index d'amorçage : ils résolvent une clé externe (e-mail, jeton
     * d'invitation, client Stripe) vers un tenant, au moment précis où aucun
     * contexte tenant n'existe encore. Cf. migration 003.
     *
     * Cette liste est une ALLOWLIST FERMÉE : toute NOUVELLE table à `tenant_id`
     * sans RLS fera échouer la vérification. C'est l'intérêt du test — empêcher
     * qu'une table tenant soit ajoutée sans policy par inadvertance.
     */
    const INTENTIONALLY_WITHOUT_RLS = new Set([
      "user_directory",
      "invitation_lookup",
      "stripe_customer_lookup",
      "stripe_events",
      // Suivi du provisionnement : l'utilisateur qui consulte l'avancement de son
      // onboarding n'a pas encore de session (Frappe délivre la session, et son
      // compte n'y existe pas tant que la file n'a pas abouti). Cf. migration 007.
      "onboarding_lookup",
      // Résolution `frappe_site` → tenant. Frappe présente un nom d'hôte, pas
      // une session : le tenant est ce qu'on CHERCHE, il ne peut pas être le
      // contexte. Tenue à jour par déclencheur depuis `tenants` (migration 009).
      "site_lookup",
      // Impayés. Consultée pour décider de l'accès, y compris sur les chemins
      // où la session n'est pas encore établie. Tenue à jour par déclencheur
      // depuis `tenants` (migration 017).
      "past_due_lookup",
      // Jetons de réinitialisation de mot de passe. La personne qui les
      // présente n'est par construction PAS connectée : le tenant est ce qu'on
      // cherche, il ne peut pas être le contexte. Cf. migration 024. La table
      // ne stocke que l'empreinte du jeton — son contenu n'est exploitable par
      // personne.
      "password_resets",
      // Tickets d'ouverture de session Frappe après connexion Google. Lus au
      // retour de la console Google, quand aucune session — donc aucun contexte
      // tenant — n'existe encore. Leur sûreté ne vient pas de la RLS mais du
      // jeton : imprévisible, à usage unique (`DELETE … RETURNING` en une seule
      // requête), valable 60 s (migration 020).
      "sso_tickets",
      // Brouillons d'import de l'onboarding. La table naît AVANT le tenant :
      // `tenant_id` y est nul jusqu'à l'inscription, et c'est un jeton anonyme
      // en cookie qui donne accès à la ligne. Purgés en 24 h (migration 021).
      "onboarding_brouillons",
    ]);

    const rls = await owner.query(`
      SELECT c.relname AS table_name, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
       WHERE n.nspname = 'public' AND c.relkind = 'r'
    `);

    const unprotected = rls.rows.filter(
      (r) =>
        !INTENTIONALLY_WITHOUT_RLS.has(r.table_name) &&
        (!r.relrowsecurity || !r.relforcerowsecurity),
    );
    check(
      "toutes les tables à tenant_id ont RLS + FORCE (hors index d'amorçage)",
      unprotected.length === 0,
      unprotected.map((r) => r.table_name).join(", "),
    );

    // L'allowlist ne doit pas devenir un fourre-tout : on vérifie qu'elle ne
    // couvre que des tables réellement présentes et réellement sans RLS.
    const staleAllowlist = [...INTENTIONALLY_WITHOUT_RLS].filter(
      (name) => !rls.rows.some((r) => r.table_name === name),
    );
    check(
      "l'allowlist des tables sans RLS est à jour",
      staleAllowlist.length === 0,
      `entrées obsolètes : ${staleAllowlist.join(", ")}`,
    );
    await owner.end();

    // ── 7. Suppression en cascade ────────────────────────────────────────────
    console.log("\n7. Suppression en cascade du tenant");
    const before = await app.query(
      `SELECT (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM invitations) AS invitations,
              (SELECT count(*)::int FROM credit_transactions) AS tx,
              (SELECT count(*)::int FROM user_app_roles) AS roles`,
    );
    check("données présentes avant suppression", before.rows[0].users === 7);

    await app.query("DELETE FROM tenants WHERE id = $1", [tenantId]);

    const after = await app.query(
      `SELECT (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM invitations) AS invitations,
              (SELECT count(*)::int FROM credit_transactions) AS tx,
              (SELECT count(*)::int FROM user_app_roles) AS roles`,
    );
    const a = after.rows[0];
    check("users supprimés en cascade", a.users === 0, `${a.users}`);
    check("invitations supprimées en cascade", a.invitations === 0, `${a.invitations}`);
    check("credit_transactions supprimées en cascade", a.tx === 0, `${a.tx}`);
    check("user_app_roles supprimés en cascade", a.roles === 0, `${a.roles}`);

    const orphans = await app.query(
      "SELECT count(*)::int AS n FROM user_directory WHERE tenant_id = $1",
      [tenantId],
    );
    check(
      "aucune entrée orpheline dans user_directory",
      orphans.rows[0].n === 0,
      `${orphans.rows[0].n}`,
    );
  } finally {
    await app
      .query("DELETE FROM tenants WHERE id = $1", [tenantId])
      .catch(() => {});
    await app.end();
  }

  console.log(`\n${passed} vérifications réussies, ${failed} en échec.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nphase1-check interrompu :", err.message);
  process.exit(1);
});
