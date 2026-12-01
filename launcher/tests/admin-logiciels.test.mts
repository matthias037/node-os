import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ACTIVITE_DU_LOGICIEL,
  APPLICATIONS_DU_LOGICIEL,
  LIBELLES_STATUT_NODE_IA,
  TARIF_NODE_IA,
  cheminDuLogiciel,
  coutNodeIaEuros,
  logicielDeLApplication,
  logicielDeLaFonction,
} from "@/lib/admin/correspondance-logiciels";
import { LOGICIELS } from "@/config/vitrine";
import { CHEMINS_PUBLICS } from "@/lib/audience/chemins";

/**
 * /admin/logiciels (25/10/2026) : chaque mesure brute retrouve son logiciel,
 * et la page tient les règles de l'espace d'exploitation.
 */

describe("d'une mesure à son logiciel", () => {
  test("chaque logiciel du catalogue a sa ligne, et rien d'autre", () => {
    assert.deepEqual(Object.keys(APPLICATIONS_DU_LOGICIEL).sort(), LOGICIELS.map((l) => l.id).sort());
  });

  test("un logiciel sans écrans mesurés dit ce qui se compte à la place", () => {
    for (const [id, applications] of Object.entries(APPLICATIONS_DU_LOGICIEL)) {
      if (applications.length === 0) assert.ok(ACTIVITE_DU_LOGICIEL[id], id);
    }
  });

  test("les applications relevées dans la base le 25/10/2026 retrouvent toutes leur logiciel", () => {
    // crm, erp, gantt, rh, mail, sessions, marketseek, growth, discussions : vues_ecrans sur 90 jours.
    const attendu: Record<string, string> = {
      crm: "crm",
      erp: "erp",
      gantt: "projets",
      rh: "rh",
      mail: "mail",
      sessions: "sessions",
      marketseek: "marketseek",
      growth: "growth",
      discussions: "discussions",
    };
    for (const [application, logiciel] of Object.entries(attendu)) assert.equal(logicielDeLApplication(application), logiciel, application);
    assert.equal(logicielDeLApplication("os"), null);
  });

  test("les fonctions facturées à l'IA relevées le 25/10/2026 retrouvent leur logiciel", () => {
    const attendu: Record<string, string> = {
      "assistant:crm": "crm",
      "assistant:mail": "mail",
      "agent:crm": "crm",
      conversation: "conversation",
      "assistant:erp": "erp",
      "assistant:gantt": "projets",
      "marches-fiche": "crm",
      atelier: "autopilot",
      mail_propositions: "mail",
      "agent:erp": "erp",
      marketseek: "marketseek",
      "agent:mail": "mail",
      "marches-pertinence": "crm",
      marches: "crm",
      "agent:rh": "rh",
      sessions: "sessions",
      "agent:gantt": "projets",
      documents: "conversation",
      "agent:sessions": "sessions",
    };
    for (const [feature, logiciel] of Object.entries(attendu)) assert.equal(logicielDeLaFonction(feature), logiciel, feature);
  });

  test("une fonction inconnue n'est rattachée à rien (elle compte « hors logiciel »)", () => {
    assert.equal(logicielDeLaFonction("inconnue"), null);
    assert.equal(logicielDeLaFonction("assistant:inexistant"), null);
  });

  test("la page publique de chaque logiciel est bien comptée par la fréquentation", () => {
    for (const l of LOGICIELS) assert.ok(CHEMINS_PUBLICS.has(cheminDuLogiciel(l.id)), l.id);
    assert.ok(CHEMINS_PUBLICS.has("/cad"));
  });
});

describe("NØDE CAD", () => {
  test("le coût de NØDE IA suit le tarif relevé : un million lu et cent mille écrits", () => {
    const attendu = TARIF_NODE_IA.entreeParMillion + 0.1 * TARIF_NODE_IA.sortieParMillion;
    assert.ok(Math.abs(coutNodeIaEuros(1_000_000, 100_000) - attendu) < 1e-9);
    assert.equal(coutNodeIaEuros(0, 0), 0);
  });

  test("le plafond d'un abonnement coûte moins que les 29 € qu'il rapporte", () => {
    // config/node-cad.ts : 6 millions lus, 600 000 écrits par mois d'abonnement.
    assert.ok(coutNodeIaEuros(6_000_000, 600_000) < 29);
  });

  test("chaque statut a son libellé", () => {
    for (const s of ["abonne", "essai", "essai-demande", "essai-termine", "impaye", "sans"] as const) {
      assert.ok(LIBELLES_STATUT_NODE_IA[s]);
    }
  });
});

describe("la page tient les règles de l'exploitation", () => {
  const route = readFileSync(new URL("../src/app/api/admin/logiciels/route.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/app/admin/(exploitation)/logiciels/page.tsx", import.meta.url), "utf8");
  const lecture = readFileSync(new URL("../src/lib/admin/logiciels.ts", import.meta.url), "utf8");
  const coquille = readFileSync(new URL("../src/components/admin/coquille.tsx", import.meta.url), "utf8");

  test("la route est réservée au super-administrateur, la page à l'exploitant", () => {
    assert.match(route, /requireSuperAdmin\(\)/);
    assert.match(page, /exigerExploitant\("\/admin\/logiciels"\)/);
  });

  test("tout se lit en lecture seule, et une table refusée ne casse pas la page", () => {
    assert.match(lecture, /withAdminRead/);
    assert.doesNotMatch(lecture, /withAdminWrite|INSERT|UPDATE|DELETE/);
    assert.match(lecture, /SAVEPOINT/);
  });

  test("NØDE OS : des entreprises, jamais de nom ni d'adresse de salarié", () => {
    assert.doesNotMatch(lecture, /FROM users[^;]*email|users\.email|first_name|full_name/);
  });

  test("la page est dans la navigation de l'exploitation", () => {
    assert.match(coquille, /href: "\/admin\/logiciels"/);
  });
});
