#!/usr/bin/env node
/**
 * Runner de migrations NØDE OS.
 *
 *   node scripts/migrate.mjs status     état des migrations
 *   node scripts/migrate.mjs up         applique tout ce qui manque
 *   node scripts/migrate.mjs down <v>   annule UNE version (destructif)
 *
 * ── Pourquoi un runner dédié plutôt que le conteneur applicatif ──────────────
 *
 * Les migrations ont besoin du compte PROPRIÉTAIRE des tables. Ce compte peut
 * modifier le schéma et les policies — donc désactiver la RLS. Le conteneur
 * applicatif ne doit jamais en disposer : une exécution de code arbitraire dans
 * le launcher ne doit pas suffire à faire tomber l'isolation multi-tenant.
 *
 * D'où le service `migrate` (profil `tools`) du docker-compose : même image, mais
 * seul à recevoir DATABASE_URL_MIGRATE.
 *
 *   docker compose --profile tools run --rm migrate status
 *   docker compose --profile tools run --rm migrate up
 */

import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

const DSN = process.env.DATABASE_URL_MIGRATE;
if (!DSN) {
  console.error(
    "DATABASE_URL_MIGRATE manquant.\n" +
      "Ce script exige le compte propriétaire des tables. Lancer via :\n" +
      "  docker compose --profile tools run --rm migrate up",
  );
  process.exit(1);
}

/**
 * Les mots de passe des rôles applicatifs sont injectés dans le SQL : CREATE ROLE
 * n'accepte pas de paramètre lié. On restreint donc le jeu de caractères plutôt
 * que de tenter un échappement — un mot de passe généré n'a aucune raison de
 * contenir un quote, et refuser est plus sûr que d'échapper approximativement.
 */
const SAFE_PASSWORD = /^[A-Za-z0-9._~-]{16,}$/;

function substitutions() {
  const map = {
    __APP_DB_PASSWORD__: process.env.APP_DB_PASSWORD,
    __WORKER_DB_PASSWORD__: process.env.WORKER_DB_PASSWORD,
  };

  for (const [token, value] of Object.entries(map)) {
    const name = token.replaceAll("_", "").toLowerCase();
    if (!value) {
      throw new Error(
        `${token.slice(2, -2)} manquant : requis pour créer les rôles applicatifs.`,
      );
    }
    if (!SAFE_PASSWORD.test(value)) {
      throw new Error(
        `${token.slice(2, -2)} refusé (${name}) : au moins 16 caractères, ` +
          "et uniquement A-Z a-z 0-9 . _ ~ -",
      );
    }
  }

  return map;
}

function applySubstitutions(sql, map) {
  let out = sql;
  for (const [token, value] of Object.entries(map)) {
    out = out.replaceAll(token, value);
  }
  return out;
}

async function loadMigrations() {
  const files = await readdir(MIGRATIONS_DIR);
  const versions = new Map();

  for (const file of files) {
    const match = file.match(/^(\d+)_(.+)\.(up|down)\.sql$/);
    if (!match) continue;
    const [, version, name, direction] = match;
    if (!versions.has(version)) versions.set(version, { version, name });
    // Deux migrations au même numéro (19/10/2026 : `088_accompagnement` contre
    // `088_mail_dossiers`, déjà appliquée) se fondaient en une seule entrée : la
    // seconde n'aurait jamais tourné, sans un mot. On refuse.
    if (versions.get(version).name !== name) {
      throw new Error(
        `Migration ${version} : deux noms pour un même numéro (${versions.get(version).name}, ${name}). Renuméroter la plus récente.`,
      );
    }
    versions.get(version)[direction] = file;
  }

  const list = [...versions.values()].sort((a, b) => a.version.localeCompare(b.version));

  // Une migration sans `down` est une migration qu'on ne peut pas annuler en
  // production. On refuse dès le chargement plutôt que de le découvrir au
  // moment du rollback.
  for (const m of list) {
    if (!m.up) throw new Error(`Migration ${m.version} : fichier .up.sql manquant.`);
    if (!m.down) throw new Error(`Migration ${m.version} : fichier .down.sql manquant.`);
  }

  return list;
}

async function ensureRegistry(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function appliedVersions(client) {
  const { rows } = await client.query("SELECT version FROM schema_migrations");
  return new Set(rows.map((r) => r.version));
}

/** Le rôle qui lit la base pour la sauvegarder — créé à l'amorçage (`postgres/init/00-create-owner.sh`). */
const ROLE_DE_SAUVEGARDE = "nodeos_backup";

/**
 * La première migration tenue de laisser la base sauvegardable. Les précédentes
 * se rejouent telles qu'elles ont été écrites : sur une base amorcée avant le
 * 07/10/2026, la séquence de la 059 reste illisible jusqu'à la 064, qui répare.
 */
const SAUVEGARDE_EXIGEE_DEPUIS = 64;

/**
 * Ce que la sauvegarde ne peut pas lire : les tables et les séquences du schéma
 * sur lesquelles le rôle de sauvegarde n'a pas `SELECT`.
 *
 * ── Pourquoi l'outil de migration s'en mêle ──────────────────────────────────
 *
 * `pg_dump` verrouille chaque table et lit l'état de chaque séquence. UNE seule
 * qu'il ne peut pas lire, et il n'écrit RIEN : pas une sauvegarde partielle,
 * aucune sauvegarde de PostgreSQL.
 *
 * Le 06/10/2026, la migration 059 a créé la première séquence du schéma. Le
 * rôle de sauvegarde ne recevait d'office que les tables. La sauvegarde de la
 * nuit a échoué — et c'est le hasard qui l'a montré le lendemain.
 *
 * Le seul moment où ce défaut peut être refusé, c'est celui où il naît : la
 * migration. Elle est donc contrôlée DANS sa transaction, avant d'être validée.
 *
 * Rend une liste vide si le rôle n'existe pas : une installation sans rôle de
 * sauvegarde est signalée par `ops/backup.sh`, pas ici.
 */
async function illisiblesParLaSauvegarde(client) {
  const { rows: role } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [
    ROLE_DE_SAUVEGARDE,
  ]);
  if (role.length === 0) return [];

  const { rows } = await client.query(
    `SELECT c.relname AS nom, c.relkind = 'S' AS sequence
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p', 'S')
        AND NOT CASE WHEN c.relkind = 'S'
                     THEN has_sequence_privilege($1::name, c.oid, 'SELECT')
                     ELSE has_table_privilege($1::name, c.oid, 'SELECT')
                END
      ORDER BY c.relname`,
    [ROLE_DE_SAUVEGARDE],
  );
  return rows.map((r) => ({ nom: r.nom, sequence: r.sequence }));
}

const nommer = (illisibles) =>
  illisibles.map((i) => `${i.sequence ? "la séquence" : "la table"} ${i.nom}`).join(", ");

/** Ce qu'il faut écrire dans la migration pour que la sauvegarde lise de nouveau tout. */
const remede = (illisibles) =>
  illisibles
    .map((i) => `  GRANT SELECT ON ${i.sequence ? "SEQUENCE " : ""}${i.nom} TO ${ROLE_DE_SAUVEGARDE};`)
    .join("\n");

/**
 * Hors d'une migration (état, retour arrière, schéma déjà à jour) : on ne peut
 * plus rien refuser, alors on le dit, sur la sortie d'erreur, sans changer le
 * code de sortie — l'état d'une base déjà abîmée ne doit pas bloquer la
 * commande qui sert à la réparer.
 */
async function avertirSiLaSauvegardeNeLitPasTout(client) {
  const illisibles = await illisiblesParLaSauvegarde(client);
  if (illisibles.length === 0) return;
  console.error(
    `\n⚠️  LA SAUVEGARDE NE PEUT PAS LIRE ${nommer(illisibles)}.\n` +
      "    pg_dump n'écrit rien s'il ne peut pas tout lire : tant que c'est le cas,\n" +
      "    la sauvegarde nocturne de PostgreSQL est VIDE. À corriger par une migration :\n" +
      remede(illisibles).replace(/^/gm, "  "),
  );
}

async function main() {
  const command = process.argv[2] ?? "status";
  const migrations = await loadMigrations();

  const client = new pg.Client({ connectionString: DSN });
  await client.connect();

  try {
    await ensureRegistry(client);
    const applied = await appliedVersions(client);

    if (command === "status") {
      console.log("version  état      nom");
      for (const m of migrations) {
        console.log(
          `${m.version.padEnd(8)} ${(applied.has(m.version) ? "appliquée" : "EN ATTENTE").padEnd(9)} ${m.name}`,
        );
      }
      await avertirSiLaSauvegardeNeLitPasTout(client);
      return;
    }

    if (command === "up") {
      const pending = migrations.filter((m) => !applied.has(m.version));
      if (pending.length === 0) {
        console.log("Rien à appliquer : le schéma est à jour.");
        await avertirSiLaSauvegardeNeLitPasTout(client);
        return;
      }

      const map = substitutions();

      for (const m of pending) {
        const raw = await readFile(join(MIGRATIONS_DIR, m.up), "utf8");
        // Chaque migration dans SA transaction : un échec n'en laisse aucune
        // à moitié appliquée.
        await client.query("BEGIN");
        try {
          await client.query(applySubstitutions(raw, map));
          // AVANT de valider : une migration qui rend la base insauvegardable
          // est annulée avec le reste de sa transaction.
          if (Number(m.version) >= SAUVEGARDE_EXIGEE_DEPUIS) {
            const illisibles = await illisiblesParLaSauvegarde(client);
            if (illisibles.length > 0) {
              throw new Error(
                `après elle, la sauvegarde ne pourrait plus lire ${nommer(illisibles)}.\n` +
                  "pg_dump n'écrit rien s'il ne peut pas tout lire : la sauvegarde de cette nuit serait vide.\n" +
                  `Ajouter à la migration :\n${remede(illisibles)}`,
              );
            }
          }
          await client.query(
            "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
            [m.version, m.name],
          );
          await client.query("COMMIT");
          console.log(`✔ ${m.version} ${m.name}`);
        } catch (err) {
          await client.query("ROLLBACK");
          console.error(`✘ ${m.version} ${m.name} — échec, transaction annulée`);
          throw err;
        }
      }
      await avertirSiLaSauvegardeNeLitPasTout(client);
      return;
    }

    if (command === "down") {
      const target = process.argv[3];
      if (!target) {
        console.error("Usage : node scripts/migrate.mjs down <version>");
        process.exit(1);
      }
      const m = migrations.find((x) => x.version === target);
      if (!m) throw new Error(`Version inconnue : ${target}`);
      if (!applied.has(target)) {
        console.log(`${target} n'est pas appliquée, rien à faire.`);
        return;
      }

      const raw = await readFile(join(MIGRATIONS_DIR, m.down), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(raw);
        await client.query("DELETE FROM schema_migrations WHERE version = $1", [target]);
        await client.query("COMMIT");
        console.log(`✔ ${target} annulée`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
      await avertirSiLaSauvegardeNeLitPasTout(client);
      return;
    }

    console.error(`Commande inconnue : ${command}. Attendu : status | up | down <version>`);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`\nMigration interrompue : ${err.message}`);
  process.exit(1);
});
