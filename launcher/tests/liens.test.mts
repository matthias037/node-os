import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import {
  classerRattaches,
  decompteRattaches,
  messageLienExistant,
  type DocumentLie,
} from "@/lib/erp/liens";
import { MODULES_IA } from "@/config/modules-ia";
import { estOrigine } from "@/lib/atelier/logiciels";

/**
 * Supprimer une fiche du CRM, et ce qui s'y rattache.
 *
 * Le 15/09/2026, douze pistes importées avec leur note ne se supprimaient pas :
 * Frappe refusait (« … est associé à FCRM Note jlhu0ju74b »), et ce refus
 * s'affichait tel quel. Ces tests fixent le tri entre ce qui part avec la fiche
 * et ce qui l'empêche de partir, et la lecture du refus de Frappe.
 */

const doc = (doctype: string, nom: string, titre = nom): DocumentLie => ({ doctype, nom, titre });

describe("le refus de Frappe, rendu lisible", () => {
  test("la phrase française de Frappe nomme ce qui se rattache", () => {
    const texte =
      "Impossible de supprimer ou d'annuler, car CRM Lead CRM-LEAD-2026-00005 est associé à FCRM Note jlhu0ju74b";
    assert.equal(
      messageLienExistant(texte),
      "Impossible de supprimer : une note s'y rattache (jlhu0ju74b). Supprimez-la d'abord, ou retirez-en le lien.",
    );
  });

  test("la phrase anglaise, et la position d'une ligne de tableau", () => {
    const texte =
      "Cannot delete or cancel because Customer Dupont SA is linked with Sales Invoice ACC-SINV-2026-00012 at Row: 1";
    assert.equal(
      messageLienExistant(texte),
      "Impossible de supprimer : une facture de vente s'y rattache (ACC-SINV-2026-00012). Supprimez-la d'abord, ou retirez-en le lien.",
    );
  });

  test("un type inconnu est cité tel quel, sans article inventé", () => {
    assert.equal(
      messageLienExistant("… car Item X est associé à Quality Inspection QI-0001"),
      "Impossible de supprimer : le document « Quality Inspection » QI-0001 s'y rattache. Supprimez-le d'abord, ou retirez-en le lien.",
    );
  });

  test("un autre refus n'est pas pris pour un lien", () => {
    assert.equal(messageLienExistant("Vous n'avez pas la permission de supprimer ce document"), null);
  });
});

describe("ce qui part avec la fiche, et ce qui l'en empêche", () => {
  test("notes, relances et appels partent ; une affaire bloque", () => {
    const { subordonnes, bloquants } = classerRattaches([
      doc("FCRM Note", "n1"),
      doc("CRM Deal", "CRM-DEAL-2026-00001", "FABREX"),
      doc("CRM Task", "t1"),
      doc("CRM Call Log", "c1"),
    ]);
    assert.deepEqual(subordonnes.map((d) => d.doctype), ["FCRM Note", "CRM Task", "CRM Call Log"]);
    assert.deepEqual(bloquants.map((d) => d.titre), ["FABREX"]);
  });

  test("le décompte parle comme le client", () => {
    assert.equal(decompteRattaches([doc("FCRM Note", "a")]), "1 note");
    assert.equal(
      decompteRattaches([doc("FCRM Note", "a"), doc("CRM Task", "b"), doc("FCRM Note", "c"), doc("CRM Call Log", "d")]),
      "2 notes, 1 relance et 1 appel",
    );
  });
});

describe("les conversations de chaque copilote sont acceptées", () => {
  const DEPOT = path.resolve(import.meta.dirname, "..");

  /** Le `prefixe` déclaré par chaque `components/<logiciel>/copilote.tsx`. */
  function prefixesDesCopilotes(): string[] {
    const composants = path.join(DEPOT, "src", "components");
    return readdirSync(composants, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .flatMap((e) => {
        try {
          const source = readFileSync(path.join(composants, e.name, "copilote.tsx"), "utf8");
          return [...source.matchAll(/prefixe:\s*"([^"]+)"/g)].map((m) => m[1]);
        } catch {
          return [];
        }
      });
  }

  /**
   * Les assistants nés APRÈS la bascule sur la boucle d'outils (01/10/2026) :
   * l'ancien assistant n'a jamais existé pour eux, il n'y a aucune ancienne
   * conversation à relire.
   */
  const NES_APRES_LA_BASCULE: readonly string[] = ["growth"];

  test("chaque `prefixe` de copilote est une origine connue de l'agent", () => {
    // C'est CETTE liste qui décide depuis la bascule — et une origine inconnue
    // n'y est pas refusée : elle retombe sur « atelier ». L'assistant perdrait
    // son métier et sa consommation partirait sous le mauvais motif, sans une
    // seule erreur à l'écran.
    const prefixes = prefixesDesCopilotes();
    assert.ok(prefixes.includes("crm"), `prefixes lus : ${prefixes.join(", ")}`);
    for (const prefixe of prefixes) {
      assert.ok(estOrigine(prefixe) && prefixe !== "atelier", `« ${prefixe} » manque à ORIGINES`);
    }
  });

  test("un copilote d'avant la bascule relit ses anciennes conversations", () => {
    // Le défaut du 15/09/2026 : « crm » manquait à la liste de la route, qui
    // refusait chaque conversation (400).
    for (const prefixe of prefixesDesCopilotes()) {
      if (NES_APRES_LA_BASCULE.includes(prefixe)) continue;
      assert.ok((MODULES_IA as readonly string[]).includes(prefixe), `« ${prefixe} » manque à MODULES_IA`);
    }
  });

  test("⚠️  un assistant né après la bascule n'a pas d'anciennes conversations à chercher", () => {
    // L'y ajouter « pour faire passer le test » ferait interroger à chaque
    // ouverture de l'historique une table où il n'a jamais rien écrit.
    for (const prefixe of NES_APRES_LA_BASCULE) {
      assert.ok(prefixesDesCopilotes().includes(prefixe), `« ${prefixe} » n'est le préfixe d'aucun copilote`);
      assert.ok(!(MODULES_IA as readonly string[]).includes(prefixe), `« ${prefixe} » n'a rien à faire dans MODULES_IA`);
    }
    const panneau = readFileSync(path.join(DEPOT, "src", "components", "ia", "copilote.tsx"), "utf8");
    assert.match(panneau, /MODULES_IA as readonly string\[\]\)\.includes\(origine\)/);
  });

  test("⚠️  la route relit la liste partagée au lieu d'en tenir une copie", () => {
    const route = readFileSync(path.join(DEPOT, "src", "app", "api", "ia", "conversations", "route.ts"), "utf8");
    assert.match(route, /new Set<ModuleIA>\(MODULES_IA\)/);
  });
});
