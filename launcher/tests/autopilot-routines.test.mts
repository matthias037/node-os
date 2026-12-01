import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { CONSIGNE_BILAN, ROUTINES, routineDeTache, routineParCle } from "@/config/autopilot-routines";
import { analyserCron, cronEnFrancais } from "@/lib/autopilot/recurrence";

/**
 * Les routines d'Autopilot (26/10/2026) : trois automatisations prêtes, pour
 * qui n'a jamais programmé quoi que ce soit. Elles passent par `creerTache`
 * comme les autres ; ce qui se vérifie ici, c'est ce qu'elles promettent.
 */

describe("les routines d'Autopilot", () => {
  test("trois, chacune sur une action différente", () => {
    assert.deepEqual(ROUTINES.map((r) => r.cle), ["matin", "impayes", "bilan"]);
    assert.equal(new Set(ROUTINES.map((r) => r.action)).size, 3);
  });

  for (const r of ROUTINES) {
    test(`« ${r.titre} » : une récurrence valide, aux heures de bureau, jamais le week-end`, () => {
      const c = analyserCron(r.cron);
      assert.ok(c);
      const [m, h, , , jours] = r.cron.split(" ");
      assert.ok(Number(h) >= 7 && Number(h) <= 18, `${r.cle} : ${h} h`);
      assert.ok(Number(m) >= 0 && Number(m) < 60);
      assert.doesNotMatch(jours, /[06]|\*/, `${r.cle} : pas le week-end`);
      assert.ok(cronEnFrancais(r.cron).length > 0);
    });

    test(`« ${r.titre} » ne porte ni destinataire ni boîte : posés à l'activation`, () => {
      assert.equal("destinataires" in r.parametres, false);
      assert.equal("boite" in r.parametres, false);
    });
  }

  test("⚠️  les deux premières ne font tourner aucun modèle : la promesse « gratuit » ne ment pas", () => {
    assert.equal(routineParCle("matin")?.action, "veille_quotidienne");
    assert.match(routineParCle("matin")!.cout, /Gratuit/);
    assert.equal(routineParCle("impayes")?.action, "factures_en_retard");
    assert.equal(routineParCle("impayes")?.feature, "erp");
  });

  test("le bilan ne laisse pas le modèle estimer ce qui manque", () => {
    assert.match(CONSIGNE_BILAN, /uniquement sur mes données/);
    assert.match(CONSIGNE_BILAN, /dis-le au lieu de l'estimer/);
  });

  test("une tâche existante remplit sa routine : jamais de doublon", () => {
    assert.equal(routineDeTache({ action: "veille_quotidienne", parametres: {} }), "matin");
    assert.equal(routineDeTache({ action: "factures_en_retard", parametres: { jours: 30 } }), "impayes");
    assert.equal(routineDeTache({ action: "executer_consigne", parametres: { consigne: CONSIGNE_BILAN } }), "bilan");
    assert.equal(routineDeTache({ action: "executer_consigne", parametres: { consigne: "Autre chose" } }), null);
    assert.equal(routineDeTache({ action: "envoyer_resume", parametres: {} }), null);
  });
});
