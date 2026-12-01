import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { regrouperLesTravaux, type MouvementBrut } from "@/lib/credits/historique";

/**
 * L'historique des crédits : un travail de l'agent sur une ligne.
 *
 * « À chaque fois ça me dit utilisation de 1 crédit alors que l'agent en a
 * utilisé beaucoup plus » (19/10/2026) : huit lignes « −1 » pour une demande.
 */

let heure = 0;
function m(ref: string | null, delta: number, solde: number, reason = "assistant_crm", model: string | null = "niveau:moyen"): MouvementBrut {
  heure++;
  return { delta, balanceAfter: solde, reason, feature: "crm", model, ref, at: new Date(Date.UTC(2026, 9, 19, 10, 0, 60 - heure)).toISOString() };
}

describe("l'historique des crédits", () => {
  test("les étapes d'un travail, et l'étape rendue, ne font qu'une ligne : le vrai total", () => {
    heure = 0;
    // Du plus récent au plus ancien, comme le journal se lit.
    const lignes = regrouperLesTravaux([
      m("atelier:c1:p1:3", -1, 10255),
      m("atelier:c1:p1:2:refund", 1, 10256, "assistant_crm_rembourse", null),
      m("atelier:c1:p1:2", -1, 10255),
      m("atelier:c1:p1:1", -1, 10256),
      m("atelier:c1:p1:0", -1, 10257),
    ]);
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0].delta, -3);
    assert.equal(lignes[0].balanceAfter, 10255, "le solde à la FIN du travail");
    assert.deepEqual(lignes[0].travail, { etapes: 4, rendues: 1 });
    assert.equal(lignes[0].reason, "assistant_crm", "le motif d'une étape, pas celui du remboursement");
    assert.equal(lignes[0].model, "niveau:moyen");
  });

  test("deux travaux, deux lignes — même entremêlés (deux onglets)", () => {
    heure = 0;
    const lignes = regrouperLesTravaux([
      m("atelier:c1:p2:1", -1, 100),
      m("atelier:c2:p9:0", -1, 101, "assistant_gantt"),
      m("atelier:c1:p2:0", -1, 102),
      m("atelier:c1:p1:0", -1, 103),
    ]);
    assert.deepEqual(
      lignes.map((l) => [l.reason, l.delta, l.travail?.etapes]),
      [
        ["assistant_crm", -2, 2],
        ["assistant_gantt", -1, 1],
        ["assistant_crm", -1, 1],
      ],
    );
  });

  test("le supplément d'une étape Expert s'additionne, sans compter une étape de plus", () => {
    heure = 0;
    const lignes = regrouperLesTravaux([
      m("atelier:c1:p1:0:niveau", -1, 98, "assistant_crm", "niveau:fort"),
      m("atelier:c1:p1:0", -1, 99, "assistant_crm", "niveau:fort"),
    ]);
    assert.equal(lignes[0].delta, -2);
    assert.deepEqual(lignes[0].travail, { etapes: 1, rendues: 0 });
  });

  test("le reste du journal est rendu tel quel", () => {
    heure = 0;
    const lignes = regrouperLesTravaux([
      m("atelier:c1:p1:0", -1, 1099),
      m("cs_test_123", 1000, 1100, "Recharge de crédits", null),
      m(null, -2, 100, "chat", null),
    ]);
    assert.deepEqual(
      lignes.map((l) => [l.reason, l.delta, Boolean(l.travail)]),
      [
        ["assistant_crm", -1, true],
        ["Recharge de crédits", 1000, false],
        ["chat", -2, false],
      ],
    );
  });

  test("lu jusqu'à sa limite : le travail le plus ancien, peut-être incomplet, n'est pas montré", () => {
    heure = 0;
    const lus = [m("atelier:c1:p2:0", -1, 10), m("atelier:c1:p1:5", -1, 11), m("atelier:c1:p1:4", -1, 12)];
    assert.equal(regrouperLesTravaux(lus, true).length, 1);
    assert.equal(regrouperLesTravaux(lus, false).length, 2);
    // Le plus ancien n'est pas un travail : rien n'est retiré.
    assert.equal(regrouperLesTravaux([...lus, m(null, 5, 13, "Recharge")], true).length, 3);
  });
});

describe("le libellé d'un travail de l'agent", () => {
  test("dit « travail de l'agent », pas « étape de travail »", async () => {
    const { libelleDuTravail } = await import("@/lib/credits/motifs");
    assert.equal(libelleDuTravail("assistant_crm"), "Assistant CRM — travail de l'agent");
    assert.equal(libelleDuTravail("assistant_gantt"), "Assistant Projets — travail de l'agent");
    assert.equal(libelleDuTravail("atelier"), "Autopilot — travail de l'agent");
    assert.equal(libelleDuTravail("Recharge de crédits"), "Recharge de crédits");
  });
});
