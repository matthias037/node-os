import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { QUESTIONS, activiteDuMetier, composer, demandeManquante, questionParCle } from "@/config/marketseek-questions";
import { demandeDeLEtude, etudeEnTexte, objectifAffiche } from "@/lib/marketseek/document";
import type { Etude } from "@/lib/marketseek/types";

/**
 * Les questions prêtes de MarketSeek (26/10/2026), et l'étude mise en document.
 * La demande composée doit tenir dans les bornes de la route (`/api/marketseek` :
 * sujet de 3 à 200 caractères, objectif 2 000 au plus), exiger un verdict, et
 * se relire sans l'exigence de forme ajoutée pour le moteur.
 */

const P = { activite: "menuiserie aluminium", zone: "Bayeux et 30 km autour", idee: "la pose de pergolas" };

describe("les questions de MarketSeek", () => {
  test("quatre, et le métier dit comme une activité", () => {
    assert.deepEqual(QUESTIONS.map((q) => q.cle), ["prix", "concurrents", "lancer", "zone"]);
    assert.equal(activiteDuMetier("Usinage & mécanique"), "usinage et mécanique");
    assert.equal(activiteDuMetier(null), "");
  });

  for (const q of QUESTIONS) {
    test(`« ${q.titre} » : une demande dans les bornes de la route, qui exige un verdict`, () => {
      const d = composer(q, P);
      assert.ok(d.sujet.length >= 3 && d.sujet.length <= 200, d.sujet);
      assert.ok(d.perimetre.length <= 200);
      assert.ok(d.objectif.length <= 2000);
      assert.match(d.objectif, /verdict clair en une phrase/);
      assert.match(d.objectif, /ce que les sources ne permettent pas de savoir/);
      assert.doesNotMatch(objectifAffiche(d.objectif), /verdict/);
    });
  }

  test("ce qui manque est dit avant de lancer", () => {
    assert.match(demandeManquante(questionParCle("lancer")!, { activite: "menuiserie" }) ?? "", /activité envisagée/);
    assert.match(demandeManquante(questionParCle("zone")!, { activite: "menuiserie", zone: "" }) ?? "", /zone envisagée/);
    assert.match(demandeManquante(questionParCle("prix")!, { activite: "" }) ?? "", /métier/);
    assert.equal(demandeManquante(questionParCle("prix")!, { activite: "menuiserie" }), null);
  });
});

describe("l'étude mise en document", () => {
  const etude = {
    sujet: "menuiserie : prix", perimetre: "Normandie",
    objectif: composer(questionParCle("prix")!, P).objectif,
    sections: [{ cle: "prix", titre: "Prix et modèles économiques", contenu: "Une fenêtre se vend 650 € [1].", chiffres: [], fiabilite: "moyenne", manques: [], nbSources: 1 }],
    sources: [{ n: 1, url: "https://exemple.fr/prix", titre: "Prix des fenêtres", extrait: "", section: "prix", lue: true, consulteeLe: "" }],
    synthese: {
      verdict: "Vos prix sont 10 % sous le marché [1] : relevez-les.",
      resume: "Le marché est stable.", swot: { forces: [], faiblesses: [], opportunites: [], menaces: [] }, position: null,
      recommandations: [{ titre: "Relever les prix", detail: "Sur les fenêtres.", priorite: "haute" }], limites: ["Peu de prix publics."],
    },
  } as unknown as Etude;

  test("le verdict d'abord, puis les actions, les sections, les limites et les sources numérotées", () => {
    const t = etudeEnTexte(etude);
    const ordre = ["## Verdict", "## Synthèse", "## Ce qu'il faut faire", "## Prix et modèles économiques", "## Ce que l'étude n'a pas pu établir", "## Sources"].map((h) => t.indexOf(h));
    assert.ok(ordre.every((x, i) => x >= 0 && (i === 0 || x > ordre[i - 1])), String(ordre));
    assert.match(t, /1\. Prix des fenêtres — https:\/\/exemple\.fr\/prix/);
  });

  test("le document se nomme par la question, sans l'exigence de forme", () => {
    assert.match(demandeDeLEtude(etude), /^Savoir si mes prix sont au niveau du marché/);
    assert.doesNotMatch(demandeDeLEtude(etude), /verdict/);
  });
});
