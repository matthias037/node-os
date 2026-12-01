import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ALL_COURSES, PARCOURS_IA, PARCOURS_LOGICIELS, PASSING_SCORE, coursesFor, minutes } from "@/config/courses";
import { planAllows } from "@/config/plans";

/**
 * Les formations — le contenu est du code, il se teste comme du code.
 *
 * Un cours à l'identifiant dupliqué écraserait la progression d'un autre ; un
 * lien vers un écran qui n'existe pas enverrait la personne sur un 404 au
 * milieu d'une manipulation ; une bonne réponse hors des options rendrait un
 * examen impossible à valider. Rien de cela ne doit atteindre un client.
 */

describe("le catalogue", () => {
  test("chaque cours a un identifiant unique et un parcours", () => {
    const ids = ALL_COURSES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ALL_COURSES.length, PARCOURS_LOGICIELS.length + PARCOURS_IA.length);
    for (const c of ALL_COURSES) assert.ok(c.track === "ia" || c.track === "logiciel", c.id);
  });

  test("les prérequis pointent vers des cours qui existent", () => {
    const ids = new Set(ALL_COURSES.map((c) => c.id));
    for (const c of ALL_COURSES) {
      for (const p of c.course.prerequisiteIds ?? []) assert.ok(ids.has(p), `${c.id} → ${p}`);
    }
  });

  test("toute fonctionnalité requise existe dans le forfait Enterprise", () => {
    for (const c of ALL_COURSES) assert.ok(planAllows("enterprise", c.requiredFeature), c.id);
  });

  test("un Freemium voit au moins la prise en main et le parcours IA de base", () => {
    const ids = coursesFor({ plan: "freemium", isManager: false }).map((c) => c.id);
    assert.ok(ids.includes("logiciel-prise-en-main"));
    assert.ok(ids.includes("ia-comprendre"));
    assert.ok(!ids.includes("ia-automatiser"), "réservé au dirigeant et au forfait Pro Business");
  });

  test("chaque cours a une icône, et le contenu ne porte AUCUNE fonction", () => {
    for (const c of ALL_COURSES) {
      assert.ok(c.icone, `${c.id} : pas d'icône dans le registre`);
      // ⚠️  Le lecteur est un composant client : un cours qui porterait une
      //     fonction (une icône, un formateur) ne se sérialiserait pas, et la
      //     page tomberait en erreur. Le contenu doit rester du JSON.
      assert.doesNotThrow(() => JSON.parse(JSON.stringify(c.course)), `${c.id} : contenu non sérialisable`);
      assert.equal(JSON.parse(JSON.stringify(c.course)).id, c.id);
    }
  });

  test("les durées sont annoncées en minutes", () => {
    for (const c of ALL_COURSES) assert.ok(minutes(c) >= 10, `${c.id} : ${c.duration}`);
  });
});

describe("chaque cours", () => {
  for (const entry of ALL_COURSES) {
    test(`${entry.id} — structure, liens et examen`, () => {
      const c = entry.course;
      assert.ok(c.chapters.length >= 1, "au moins un chapitre");
      const idsEtapes = new Set<string>();
      for (const ch of c.chapters) {
        assert.ok(ch.steps.length >= 1, `chapitre ${ch.id} sans étape`);
        for (const s of ch.steps) {
          assert.ok(!idsEtapes.has(`${ch.id}/${s.id}`), `étape dupliquée ${ch.id}/${s.id}`);
          idsEtapes.add(`${ch.id}/${s.id}`);
          assert.ok(s.blocks.length >= 1, `étape ${s.id} sans bloc`);
          assert.ok(s.objective.length > 10, `étape ${s.id} sans objectif`);
          for (const b of s.blocks) {
            if (b.kind === "doIt") {
              assert.ok(b.href === undefined || b.href.startsWith("/"), `lien interne attendu : ${b.href}`);
              assert.ok(b.steps.length >= 1);
            }
            if (b.kind === "source") assert.ok(b.url.startsWith("https://"), `source en HTTPS : ${b.url}`);
            if (b.kind === "checklist") assert.ok(b.items.length >= 2);
          }
        }
      }
      assert.ok(c.quiz.length >= 3, "au moins trois questions");
      for (const q of c.quiz) {
        assert.ok(q.options.length >= 2, q.id);
        assert.ok(q.answerIndex >= 0 && q.answerIndex < q.options.length, `${q.id} : réponse hors options`);
        assert.ok(q.explanation.length > 20, `${q.id} : une explication`);
      }
      assert.ok(PASSING_SCORE >= 50);
    });
  }
});
