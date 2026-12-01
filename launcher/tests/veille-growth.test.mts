import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { CONSTAT_VERS_MISSION, ligneGrowth, relierAGrowth } from "@/lib/veille/growth";
import type { Constat } from "@/lib/veille/types";

/**
 * Le point du matin et Growth, sans doublon (26/10/2026) : ce qu'une mission
 * relance déjà ne se signale pas comme un travail à faire.
 */

const c = (cle: string, titre: string): Constat => ({
  cle, logiciel: cle.startsWith("erp") ? "erp" : "crm", titre, action: "Préparer", consigne: "…", lien: { href: "/erp/devis", libelle: "Voir" },
});
const DEVIS = c("erp.devis_sans_reponse", "12 devis attendent une réponse depuis plus de 7 jours");
const PISTES = c("crm.pistes_jamais_contactees", "5 pistes n'ont jamais été contactées");
const RETARD = c("erp.factures_en_retard", "2 factures sont en retard de paiement");

describe("la veille et Growth", () => {
  test("une mission en cours : le constat sort du message, et se dit en une ligne", () => {
    const r = relierAGrowth([DEVIS, RETARD], { growthOuvert: true, missionsActives: new Set(["devis"]) });
    assert.deepEqual(r.aFaire.map((x) => x.cle), ["erp.factures_en_retard"]);
    assert.deepEqual(r.prisEnCharge.map((x) => x.cle), ["erp.devis_sans_reponse"]);
    assert.match(ligneGrowth(r.prisEnCharge) ?? "", /Déjà pris en charge par Growth.*12 devis attendent/);
  });

  test("Growth au forfait, mission arrêtée : le constat mène à la mission", () => {
    const r = relierAGrowth([PISTES], { growthOuvert: true, missionsActives: new Set() });
    assert.equal(r.aFaire[0].lien.href, "/growth/mission/pistes");
    assert.equal(r.prisEnCharge.length, 0);
  });

  test("sans Growth au forfait, rien ne change", () => {
    const r = relierAGrowth([DEVIS, PISTES, RETARD], { growthOuvert: false, missionsActives: new Set(["devis"]) });
    assert.deepEqual(r.aFaire, [DEVIS, PISTES, RETARD]);
    assert.equal(ligneGrowth(r.prisEnCharge), null);
  });

  test("⚠️  les impayés restent à la veille : Growth ne relance pas les factures", () => {
    assert.equal(CONSTAT_VERS_MISSION["erp.factures_en_retard"], undefined);
  });
});
