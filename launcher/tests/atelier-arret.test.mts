import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { arreterTravail, ouvrirTravail, raisonDeLArret } from "@/lib/atelier/arret";

/**
 * Le registre des travaux en cours, que le bouton « Arrêter » arrête.
 *
 * Ce qu'il ne doit jamais faire : couper le travail d'une AUTRE entreprise sur
 * la foi d'un identifiant de conversation, ni rester plein de travaux finis.
 */

describe("arrêter un travail en cours", () => {
  test("le bouton arrête le travail de la conversation, pour « personne »", () => {
    const t = ouvrirTravail("t1", "conv-a");
    assert.equal(arreterTravail("t1", "conv-a"), true);
    assert.equal(t.signal.aborted, true);
    assert.equal(raisonDeLArret(t.signal), "personne");
    t.liberer();
  });

  test("jamais celui d'une autre entreprise", () => {
    const t = ouvrirTravail("t1", "conv-b");
    assert.equal(arreterTravail("t2", "conv-b"), false);
    assert.equal(t.signal.aborted, false);
    t.liberer();
  });

  test("deux onglets, deux travaux : les deux s'arrêtent", () => {
    const a = ouvrirTravail("t1", "conv-c");
    const b = ouvrirTravail("t1", "conv-c");
    assert.equal(arreterTravail("t1", "conv-c"), true);
    assert.ok(a.signal.aborted && b.signal.aborted);
    a.liberer();
    b.liberer();
  });

  test("un travail fini n'est plus dans le registre", () => {
    const t = ouvrirTravail("t1", "conv-d");
    t.liberer();
    assert.equal(arreterTravail("t1", "conv-d"), false);
    assert.equal(t.signal.aborted, false);
  });

  test("l'onglet fermé coupe pour « parti » ; le clic d'après ne change plus rien", () => {
    const t = ouvrirTravail("t1", "conv-e");
    t.couper("parti");
    assert.equal(raisonDeLArret(t.signal), "parti");
    assert.equal(arreterTravail("t1", "conv-e"), false, "déjà arrêté");
    assert.equal(raisonDeLArret(t.signal), "parti");
    t.liberer();
  });

  test("la raison, lue d'un signal", () => {
    assert.equal(raisonDeLArret(undefined), null);
    assert.equal(raisonDeLArret(new AbortController().signal), null);
    const sansMotif = new AbortController();
    sansMotif.abort();
    assert.equal(raisonDeLArret(sansMotif.signal), "parti", "un abandon sans motif n'est pas un clic");
  });
});
