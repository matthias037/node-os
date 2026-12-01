import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  STATUTS,
  ONGLETS_FILE,
  LIBELLES_CLIENT,
  LIBELLES_EXPLOITANT,
  accepteReponse,
  estATraiter,
  estStatut,
  peutSupprimer,
} from "@/lib/support/statuts";

/**
 * Clôturer, archiver, supprimer une demande de support (16/09/2026).
 *
 * Ce que ces tests fixent : « résolu » reste réversible par le client, « clos »
 * ne l'est pas ; seule une demande sortie du cycle se supprime ; la
 * contrainte SQL et le code connaissent les MÊMES états.
 */

const RACINE = path.resolve(import.meta.dirname, "..");

describe("le cycle d'une demande", () => {
  test("le client répond tant que la demande n'est pas close", () => {
    assert.equal(accepteReponse("ouvert"), true);
    assert.equal(accepteReponse("resolu"), true, "répondre à une demande résolue la rouvre");
    assert.equal(accepteReponse("clos"), false);
    assert.equal(accepteReponse("archive"), false);
  });

  test("⚠️  on ne supprime qu'une demande close ou archivée", () => {
    for (const s of ["ouvert", "en_cours", "resolu"] as const) assert.equal(peutSupprimer(s), false, s);
    assert.equal(peutSupprimer("clos"), true);
    assert.equal(peutSupprimer("archive"), true);
  });

  test("la file « à traiter » ne retient que ce qui attend le support", () => {
    assert.deepEqual(STATUTS.filter(estATraiter), ["ouvert", "en_cours"]);
    assert.deepEqual(ONGLETS_FILE[0].statuts, ["ouvert", "en_cours"]);
    // Chaque état a son onglet, et un seul.
    for (const s of STATUTS) {
      assert.equal(ONGLETS_FILE.filter((o) => o.statuts.includes(s)).length, 1, s);
    }
  });

  test("le client lit une archive comme une demande close", () => {
    assert.equal(LIBELLES_CLIENT.archive, LIBELLES_CLIENT.clos);
    assert.notEqual(LIBELLES_EXPLOITANT.archive, LIBELLES_EXPLOITANT.clos);
    assert.equal(estStatut("archive"), true);
    assert.equal(estStatut("supprime"), false);
  });
});

describe("⚠️  la base et le code connaissent les mêmes états", () => {
  test("la contrainte de la migration 051 liste exactement STATUTS", () => {
    const sql = readFileSync(path.join(RACINE, "migrations/051_support_cloture.up.sql"), "utf8");
    const m = /CHECK \(statut IN \(([^)]*)\)\)/.exec(sql);
    assert.ok(m, "contrainte introuvable");
    const valeurs = m[1].split(",").map((v) => v.trim().replace(/'/g, ""));
    assert.deepEqual(valeurs, [...STATUTS]);
  });

  test("l'annulation ne perd aucune demande", () => {
    const sql = readFileSync(path.join(RACINE, "migrations/051_support_cloture.down.sql"), "utf8");
    assert.match(sql, /UPDATE support_tickets SET statut = 'resolu' WHERE statut IN \('clos', 'archive'\)/);
    assert.ok(!/DELETE FROM support_tickets/.test(sql));
  });
});
