#!/usr/bin/env node
/**
 * Vérification de l'isolation multi-tenant (RLS).
 *
 *   docker compose --profile tools run --rm rls-check
 *
 * Répond aux exigences d'audit :
 *   • une requête SANS `app.current_tenant_id` ne renvoie rien ;
 *   • un tenant A ne peut ni lire, ni modifier, ni écrire chez un tenant B,
 *     même en désignant explicitement l'identifiant de B ;
 *   • le propriétaire des tables est lui aussi soumis aux policies (FORCE RLS) ;
 *   • le solde de crédits ne peut pas devenir négatif.
 *
 * Le script crée deux tenants jetables, vérifie, puis nettoie derrière lui.
 * À relancer après toute migration touchant une policy.
 */

import pg from "pg";
import { randomUUID } from "node:crypto";

const OWNER_DSN = process.env.DATABASE_URL_MIGRATE;
const APP_DSN = process.env.DATABASE_URL;

if (!OWNER_DSN || !APP_DSN) {
  console.error("DATABASE_URL_MIGRATE et DATABASE_URL sont requis.");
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

/** Exécute un bloc sous contexte de tenant, comme le fait lib/db/tenant.ts. */
async function asTenant(client, tenantId, fn) {
  await client.query("BEGIN");
  try {
    if (tenantId) {
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
        tenantId,
      ]);
    }
    const out = await fn();
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

async function main() {
  const owner = new pg.Client({ connectionString: OWNER_DSN });
  const app = new pg.Client({ connectionString: APP_DSN });
  await owner.connect();
  await app.connect();

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const suffix = randomUUID().slice(0, 8);

  try {
    // ── Amorçage : chaque tenant est créé sous SON propre contexte ────────────
    for (const [id, name] of [
      [tenantA, `RLS-CHECK-A-${suffix}`],
      [tenantB, `RLS-CHECK-B-${suffix}`],
    ]) {
      await asTenant(app, id, async () => {
        await app.query(
          "INSERT INTO tenants (id, name, plan, credits_pool_balance, credits_included, max_seats) VALUES ($1,$2,'starter',3000,3000,7)",
          [id, name],
        );
        await app.query(
          "INSERT INTO users (tenant_id, email, full_name, role) VALUES ($1,$2,$3,'manager')",
          [id, `boss-${name.toLowerCase()}@example.test`, `Boss ${name}`],
        );
      });
    }

    const userB = await asTenant(app, tenantB, async () => {
      const { rows } = await app.query("SELECT id FROM users WHERE tenant_id = $1", [
        tenantB,
      ]);
      return rows[0].id;
    });

    // ── 1. Aucun contexte → aucune ligne ─────────────────────────────────────
    console.log("\n1. Requête sans app.current_tenant_id");
    await asTenant(app, null, async () => {
      const t = await app.query("SELECT count(*)::int AS n FROM tenants");
      const u = await app.query("SELECT count(*)::int AS n FROM users");
      const c = await app.query("SELECT count(*)::int AS n FROM credit_transactions");
      check("tenants ne renvoie rien", t.rows[0].n === 0, `${t.rows[0].n} ligne(s)`);
      check("users ne renvoie rien", u.rows[0].n === 0, `${u.rows[0].n} ligne(s)`);
      check("credit_transactions ne renvoie rien", c.rows[0].n === 0);
    });

    // ── 2. Le contexte A ne voit que A ───────────────────────────────────────
    console.log("\n2. Contexte tenant A");
    await asTenant(app, tenantA, async () => {
      const t = await app.query("SELECT id FROM tenants");
      check("voit exactement 1 tenant", t.rowCount === 1, `${t.rowCount}`);
      check("et c'est bien A", t.rows[0]?.id === tenantA);

      const u = await app.query("SELECT tenant_id FROM users");
      check(
        "ne voit que ses propres utilisateurs",
        u.rows.every((r) => r.tenant_id === tenantA),
      );
    });

    // ── 3. Lecture ciblée des lignes de B depuis A ────────────────────────────
    console.log("\n3. Tentative de lecture croisée A → B (identifiant explicite)");
    await asTenant(app, tenantA, async () => {
      const t = await app.query("SELECT * FROM tenants WHERE id = $1", [tenantB]);
      check("SELECT sur le tenant B renvoie 0 ligne", t.rowCount === 0, `${t.rowCount}`);

      const u = await app.query("SELECT * FROM users WHERE id = $1", [userB]);
      check("SELECT sur l'utilisateur de B renvoie 0 ligne", u.rowCount === 0);

      // Le cas « injection de paramètre » : forcer le tenant_id dans le WHERE
      // ne contourne pas la policy, qui s'applique en amont du prédicat.
      const inj = await app.query("SELECT * FROM users WHERE tenant_id = $1", [tenantB]);
      check("filtrer explicitement sur tenant_id = B renvoie 0 ligne", inj.rowCount === 0);
    });

    // ── 4. Écritures croisées ────────────────────────────────────────────────
    console.log("\n4. Tentative d'écriture croisée A → B");
    await asTenant(app, tenantA, async () => {
      const upd = await app.query(
        "UPDATE users SET full_name = 'PIRATÉ' WHERE id = $1",
        [userB],
      );
      check("UPDATE sur l'utilisateur de B n'affecte 0 ligne", upd.rowCount === 0);

      const del = await app.query("DELETE FROM users WHERE id = $1", [userB]);
      check("DELETE sur l'utilisateur de B n'affecte 0 ligne", del.rowCount === 0);

      const drain = await app.query(
        "UPDATE tenants SET credits_pool_balance = 0 WHERE id = $1",
        [tenantB],
      );
      check("vider les crédits de B n'affecte 0 ligne", drain.rowCount === 0);
    });

    // INSERT chez le voisin : doit être REFUSÉ par le WITH CHECK, pas ignoré.
    let insertRejected = false;
    try {
      await asTenant(app, tenantA, async () => {
        await app.query(
          "INSERT INTO users (tenant_id, email, full_name, role) VALUES ($1,$2,'Intrus','employee')",
          [tenantB, `intrus-${suffix}@example.test`],
        );
      });
    } catch {
      insertRejected = true;
    }
    check("INSERT d'une ligne attribuée à B est rejeté", insertRejected);

    // ── 5. Le propriétaire est aussi soumis à la RLS (FORCE) ─────────────────
    console.log("\n5. FORCE ROW LEVEL SECURITY sur le propriétaire des tables");
    const ownerRows = await owner.query("SELECT count(*)::int AS n FROM users");
    check(
      "le propriétaire sans contexte ne voit aucun utilisateur",
      ownerRows.rows[0].n === 0,
      `${ownerRows.rows[0].n} ligne(s) visibles`,
    );

    // ── 6. Le rôle applicatif ne peut pas désarmer la RLS ────────────────────
    console.log("\n6. Le rôle applicatif ne peut pas désarmer les policies");
    for (const [label, sql] of [
      ["ALTER TABLE … DISABLE ROW LEVEL SECURITY", "ALTER TABLE users DISABLE ROW LEVEL SECURITY"],
      ["DROP POLICY", "DROP POLICY tenant_isolation ON users"],
      ["SET ROLE vers le propriétaire", "SET ROLE nodeos_owner"],
    ]) {
      let refused = false;
      try {
        await app.query("BEGIN");
        await app.query(sql);
        await app.query("ROLLBACK");
      } catch {
        refused = true;
        await app.query("ROLLBACK").catch(() => {});
      }
      check(`${label} est refusé`, refused);
    }

    // ── 7. Garde-fou de solde négatif ────────────────────────────────────────
    console.log("\n7. Contrainte CHECK sur le solde de crédits");
    let checkFired = false;
    try {
      await asTenant(app, tenantA, async () => {
        await app.query(
          "UPDATE tenants SET credits_pool_balance = -1 WHERE id = $1",
          [tenantA],
        );
      });
    } catch {
      checkFired = true;
    }
    check("passer le solde à -1 est refusé", checkFired);

    // Le débit conditionnel : ne doit rien faire si le solde est insuffisant.
    await asTenant(app, tenantA, async () => {
      const r = await app.query(
        `UPDATE tenants SET credits_pool_balance = credits_pool_balance - $2
         WHERE id = $1 AND credits_pool_balance >= $2
         RETURNING credits_pool_balance`,
        [tenantA, 999_999],
      );
      check("un débit supérieur au solde n'affecte 0 ligne", r.rowCount === 0);
    });
  } finally {
    // ── Nettoyage : le propriétaire doit poser le contexte, FORCE oblige ─────
    for (const id of [tenantA, tenantB]) {
      await owner
        .query("SELECT set_config('app.current_tenant_id', $1, false)", [id])
        .then(() => owner.query("DELETE FROM tenants WHERE id = $1", [id]))
        .catch((err) => console.error("nettoyage:", err.message));
    }
    await owner.end();
    await app.end();
  }

  console.log(`\n${passed} vérifications réussies, ${failed} en échec.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nrls-check interrompu :", err.message);
  process.exit(1);
});
