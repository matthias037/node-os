import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { pistesAPasserContactees } from "@/lib/crm/contactee-regle";

/**
 * « J'en ai contacté plein et rien n'a changé » (21/10/2026) : une piste à qui
 * l'on écrit passe de « Nouvelle » à « Contactée », et jamais au-delà.
 */
describe("une piste à qui l'on écrit devient « Contactée »", () => {
  const pistes = [
    { name: "L1", status: "New", email: "Contact@Atelier-Pont.fr" },
    { name: "L2", status: "Qualified", email: "jean@garage.fr" },
    { name: "L3", status: "New", email: "autre@exemple.fr" },
    { name: "L4", status: "Junk", email: "contact@atelier-pont.fr" },
    { name: "L5", status: "New", email: null },
  ];

  test("seule une piste « Nouvelle » dont l'adresse est visée bouge, à la casse près", () => {
    assert.deepEqual(pistesAPasserContactees(pistes, ["contact@atelier-pont.fr", "jean@garage.fr"]), ["L1"]);
  });

  test("une piste qualifiée ou sans suite ne redescend jamais", () => {
    assert.deepEqual(pistesAPasserContactees(pistes, ["jean@garage.fr"]), []);
  });

  test("un message parti de la fiche d'une piste la contacte, même sans adresse", () => {
    assert.deepEqual(pistesAPasserContactees(pistes, [], "L5"), ["L5"]);
    assert.deepEqual(pistesAPasserContactees(pistes, [], "L2"), []);
  });

  test("sans destinataire, rien ne bouge", () => {
    assert.deepEqual(pistesAPasserContactees(pistes, []), []);
  });

  test("tout envoi passe par là : `expedier` appelle la règle, sauf pour un envoi programmé", () => {
    const envoi = readFileSync(new URL("../src/lib/mail/envoi.ts", import.meta.url), "utf8");
    assert.match(envoi, /if \(!d\.envoyerLe\) \{[\s\S]*?marquerPistesContactees\(/);
  });
});
