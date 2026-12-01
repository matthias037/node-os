import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Un numéro de migration, une migration.
 *
 * Le 19/10/2026, la branche de l'accompagnement apportait `088_accompagnement`
 * alors que `088_mail_dossiers` était déjà appliquée en production.
 * `scripts/migrate.mjs` range les fichiers par numéro : les deux se fondaient
 * en une entrée, déjà marquée « appliquée », et la table `accompagnement`
 * n'aurait jamais été créée — sans un message. L'outil refuse désormais ; ce
 * test le dit avant même qu'on le lance.
 */
const MIGRATIONS = path.resolve(import.meta.dirname, "..", "migrations");

describe("les migrations", () => {
  const fichiers = readdirSync(MIGRATIONS).filter((f) => /^\d+_.+\.(up|down)\.sql$/.test(f));

  test("chaque numéro ne porte qu'un nom", () => {
    const noms = new Map<string, Set<string>>();
    for (const f of fichiers) {
      const [, numero, nom] = f.match(/^(\d+)_(.+)\.(up|down)\.sql$/)!;
      if (!noms.has(numero)) noms.set(numero, new Set());
      noms.get(numero)!.add(nom);
    }
    const doubles = [...noms].filter(([, n]) => n.size > 1).map(([numero, n]) => `${numero} : ${[...n].join(", ")}`);
    assert.deepEqual(doubles, []);
  });

  test("chaque migration a son aller et son retour", () => {
    const aller = fichiers.filter((f) => f.endsWith(".up.sql")).map((f) => f.replace(/\.up\.sql$/, ""));
    const retour = fichiers.filter((f) => f.endsWith(".down.sql")).map((f) => f.replace(/\.down\.sql$/, ""));
    assert.deepEqual(aller.sort(), retour.sort());
  });

  test("l'outil de migration refuse deux noms pour un même numéro", () => {
    const outil = readFileSync(path.resolve(import.meta.dirname, "..", "scripts", "migrate.mjs"), "utf8");
    assert.match(outil, /deux noms pour un même numéro/);
  });
});
