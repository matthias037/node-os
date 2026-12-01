import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { MISSIONS, missionDeObjectif, missionParCle, repereDeMission } from "@/config/growth-missions";
import { audienceParCle, ETAPES_MAX } from "@/config/growth";
import { champsInconnus, rendre, donneesExemple } from "@/lib/growth/fusion";
import { normaliserAudience, normaliserEtapes } from "@/lib/growth/validation";

/**
 * Les missions de Growth (26/10/2026) : des séquences prêtes à lancer pour qui
 * n'a jamais réglé une relance. Ce qui est vérifié ici, c'est qu'une mission
 * passe EXACTEMENT les mêmes contrôles qu'une séquence faite à la main — le
 * serveur ne leur fait aucune faveur.
 */

describe("les missions", () => {
  test("une par audience, quatre en tout, dans l'ordre de ce qu'elles rapportent", () => {
    assert.deepEqual(MISSIONS.map((m) => m.cle), ["devis", "clients", "affaires", "pistes"]);
    assert.equal(new Set(MISSIONS.map((m) => m.audience.type)).size, MISSIONS.length);
  });

  for (const m of MISSIONS) {
    test(`« ${m.titre} » passe la validation d'une séquence ordinaire`, () => {
      const audience = normaliserAudience(m.audience);
      const etapes = normaliserEtapes(m.etapes, audience);
      assert.equal(etapes.length, m.etapes.length);
      assert.ok(etapes.length >= 2 && etapes.length <= Math.min(3, ETAPES_MAX), "deux ou trois messages, pas plus");
    });

    test(`« ${m.titre} » n'utilise que les champs de son audience`, () => {
      const connus = (audienceParCle(m.audience.type)?.champs ?? []).map((c) => c.cle);
      for (const e of m.etapes) assert.deepEqual(champsInconnus(`${e.objet}\n${e.corps}`, connus), []);
    });

    test(`⚠️  « ${m.titre} » n'invente ni remise, ni délai, ni chiffre`, () => {
      const textes = m.etapes.map((e) => `${e.objet} ${e.corps}`).join(" ");
      assert.doesNotMatch(textes, /\d+\s*%|remise|offert|gratuit|promotion|réduction/i);
      // Le seul montant cité est celui du devis, lu dans l'ERP.
      assert.doesNotMatch(textes.replace(/\{\{[a-z_]+\}\}/g, ""), /€/);
    });

    test(`« ${m.titre} » se lit sans champ resté brut`, () => {
      const connus = (audienceParCle(m.audience.type)?.champs ?? []).map((c) => c.cle);
      const exemple = donneesExemple(connus);
      for (const e of m.etapes) assert.doesNotMatch(rendre(`${e.objet}\n${e.corps}`, exemple), /\{\{|\}\}/);
    });
  }

  test("le repère d'objectif retrouve la mission, et rien d'autre", () => {
    assert.equal(missionDeObjectif(repereDeMission("devis")), "devis");
    assert.equal(missionDeObjectif("mission:inconnue"), null);
    assert.equal(missionDeObjectif("Relancer les devis de l'été"), null);
    assert.equal(missionParCle("clients")?.audience.type, "erp_clients_dormants");
  });
});
