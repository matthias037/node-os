import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { ALL_COURSES, exercicesDe, flatSteps, type CourseBlock } from "@/config/courses";
import type { FeatureId } from "@/config/plans";
import { GUIDES } from "@/config/accompagnement-guides";
import { RESSOURCES_ERP } from "@/config/erp";
import { RESSOURCES_CRM } from "@/config/crm";
import { RESSOURCES_RH } from "@/config/rh";
import { RESSOURCES_GANTT } from "@/config/gantt";

/**
 * Les exercices des formations (demande du 19/10/2026 : « de vrais
 * exercices »). Un exercice se fait dans le VRAI logiciel et se vérifie dans
 * les données : ces tests gardent qu'il mène à un écran qui existe, qu'il est
 * guidé, qu'il se vérifie dans un logiciel que le cours suppose, et qu'il ne
 * fait jamais fabriquer une pièce comptable fictive.
 */

const SRC = path.resolve(import.meta.dirname, "../src");
const lire = (f: string) => readFileSync(path.join(SRC, f), "utf8");

/** Une page de l'application existe-t-elle pour cette adresse ? Les segments `[x]` acceptent tout. */
function pageExiste(href: string): boolean {
  const morceaux = href.split(/[?#]/)[0].split("/").filter(Boolean);
  const chercher = (dossier: string, reste: string[]): boolean => {
    if (reste.length === 0) return existsSync(path.join(dossier, "page.tsx"));
    for (const nom of readdirSync(dossier, { withFileTypes: true })) {
      if (!nom.isDirectory()) continue;
      const sous = path.join(dossier, nom.name);
      if (nom.name.startsWith("(") && chercher(sous, reste)) return true;
      if (nom.name === reste[0] && chercher(sous, reste.slice(1))) return true;
      if (/^\[[^\]]+\]$/.test(nom.name) && chercher(sous, reste.slice(1))) return true;
    }
    return false;
  };
  return chercher(path.join(SRC, "app"), morceaux);
}

/** Le logiciel qui porte chaque doctype : un exercice CRM n'a rien à faire dans un cours sans CRM. */
const LOGICIEL_DU_DOCTYPE = new Map<string, FeatureId>(
  [...RESSOURCES_ERP, ...RESSOURCES_CRM, ...RESSOURCES_RH, ...RESSOURCES_GANTT].map((r) => [r.doctype, r.base as FeatureId]),
);
/** Les dossiers véhicules sont des projets de la gestion. */
LOGICIEL_DU_DOCTYPE.set("Project", "gantt");

/** Les pièces qui, validées, ne s'effacent plus : jamais fictives. */
const PIECES_COMPTABLES = new Set(["Sales Invoice", "Purchase Invoice", "Payment Entry", "Journal Entry", "Delivery Note", "Purchase Receipt"]);

const exercices = ALL_COURSES.flatMap((c) => exercicesDe(c.course).map((e) => ({ cours: c, e })));
const questions = ALL_COURSES.flatMap((c) =>
  flatSteps(c.course).flatMap((s) => s.blocks.filter((b): b is Extract<CourseBlock, { kind: "question" }> => b.kind === "question").map((q) => ({ cours: c, q }))),
);

describe("les exercices — leur forme", () => {
  test("des noms stables, que la base accepte, uniques dans leur cours", () => {
    for (const c of ALL_COURSES) {
      const ids = exercicesDe(c.course).map((e) => e.id);
      assert.equal(new Set(ids).size, ids.length, c.id);
      for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]{1,63}$/, `${c.id} : ${id}`);
    }
  });

  test("une consigne courte, un pas-à-pas, un titre", () => {
    for (const { cours, e } of exercices) {
      assert.ok(e.titre.length > 5 && e.titre.length <= 70, `${cours.id} : ${e.titre}`);
      assert.ok(e.consigne.length >= 20 && e.consigne.length <= 260, `${cours.id}/${e.id} : consigne de ${e.consigne.length} caractères`);
      assert.ok(e.gestes.length >= 2 && e.gestes.length <= 7, `${cours.id}/${e.id}`);
    }
  });

  test("⚠️  chaque exercice est guidé (« Montrez-moi ») ou mène à son écran — qui existe", () => {
    for (const { cours, e } of exercices) {
      assert.ok(e.guide || e.ecran, `${cours.id}/${e.id} : ni guide ni écran`);
      if (e.guide) assert.ok(GUIDES[e.guide], `${cours.id}/${e.id} : guide « ${e.guide} » inconnu`);
      if (e.ecran) assert.ok(pageExiste(e.ecran.href), `${cours.id}/${e.id} : ${e.ecran.href}`);
    }
  });

  test("⚠️  il se vérifie dans un logiciel que le cours suppose", () => {
    for (const { cours, e } of exercices) {
      const v = e.verification;
      if (!("fiche" in v)) continue;
      const logiciel = LOGICIEL_DU_DOCTYPE.get(v.fiche);
      assert.ok(logiciel, `${cours.id}/${e.id} : doctype ${v.fiche} inconnu des écrans`);
      // La gestion, les RH et les projets vivent dans le même logiciel de gestion :
      // un cours ERP peut vérifier un projet (un dossier véhicule), pas une piste du CRM.
      const memeFamille = (a: string, b: string) => a === b || (a !== "crm" && b !== "crm");
      assert.ok(memeFamille(logiciel, cours.requiredFeature), `${cours.id}/${e.id} : ${v.fiche} (${logiciel}) dans un cours ${cours.requiredFeature}`);
    }
  });

  test("⚠️  jamais de pièce comptable fictive : une vraie, ou un brouillon", () => {
    for (const { cours, e } of exercices) {
      const v = e.verification;
      if (!("fiche" in v) || !PIECES_COMPTABLES.has(v.fiche)) continue;
      assert.match(`${e.titre} ${e.consigne}`, /vrai|brouillon/i, `${cours.id}/${e.id} : une ${v.fiche} d'exercice doit être vraie, ou rester un brouillon`);
    }
  });
});

describe("les examens", () => {
  test("⚠️  la bonne réponse change de place : jamais plus de la moitié au même rang", () => {
    // Relevé le 19/10/2026 : 86 bonnes réponses sur 100 étaient la DEUXIÈME.
    // On réussissait l'examen sans l'avoir lu.
    for (const { id, course } of ALL_COURSES) {
      const rangs = course.quiz.map((q) => q.answerIndex);
      const plusFrequent = Math.max(...[0, 1, 2, 3, 4].map((r) => rangs.filter((x) => x === r).length));
      assert.ok(plusFrequent <= Math.ceil(rangs.length / 2), `${id} : ${plusFrequent} bonnes réponses sur ${rangs.length} au même rang`);
    }
  });

  test("des situations, pas des définitions : six questions au moins", () => {
    for (const { id, course } of ALL_COURSES) assert.ok(course.quiz.length >= 6, `${id} : ${course.quiz.length} questions`);
  });
});

describe("les questions éclair", () => {
  test("une bonne réponse parmi les choix, et son pourquoi", () => {
    for (const { cours, q } of questions) {
      assert.ok(q.options.length >= 2 && q.options.length <= 5, cours.id);
      assert.ok(Number.isInteger(q.reponse) && q.reponse >= 0 && q.reponse < q.options.length, `${cours.id} : ${q.question}`);
      assert.ok(q.explication.length >= 20, `${cours.id} : ${q.question}`);
    }
  });
});

describe("la vérification, côté serveur", () => {
  test("la personne, et depuis l'ouverture — avec la marge du fuseau de Frappe", async () => {
    const source = lire("lib/formations/exercices.ts");
    assert.match(source, /\["owner", "=", qui\.frappeUser\]/);
    assert.match(source, /\["creation", ">=", depuisPourFrappe\(debut\)\]/);
    // Chaque compte de la base porte la personne ($1) et l'heure d'ouverture ($2).
    for (const ligne of source.split("\n").filter((l) => l.includes("SELECT count(*)"))) {
      assert.match(ligne, /\$1/, ligne);
      assert.match(ligne, /\$2/, ligne);
    }
  });

  test("ce qui est vérifié est lu dans le cours, jamais dans la requête ; le cours doit être ouvert à la personne", () => {
    const route = lire("app/api/ia/cours/exercice/route.ts");
    assert.match(route, /const entree = courseFor\(courseId, \{ plan: session\.plan, isManager: session\.isManager \}\);/);
    assert.match(route, /exercice\.verification/);
    assert.match(route, /enforceRateLimit\("audience"/);
  });

  test("⚠️  validée : examen réussi ET tous les exercices faits — jamais reprise une fois acquise", () => {
    const suivi = lire("lib/formations/suivi.ts");
    assert.match(suivi, /completed_at IS NULL AND quiz_score >= \$3/);
    assert.match(suivi, /= cardinality\(\$4::text\[\]\)/);
    const progres = lire("app/api/ia/cours/progress/route.ts");
    assert.match(progres, /validerSiComplete\(tx, session\.userId, courseId, exercicesDe\(entry\.course\)\.map\(\(e\) => e\.id\)\)/);
    assert.doesNotMatch(progres, /completed_at = COALESCE/);
  });
});

describe("le lanceur de guides", () => {
  test("monté à la racine ; un guide d'exercice ramène à l'étape de la formation", async () => {
    assert.match(lire("app/layout.tsx"), /<LanceurDeGuides \/>/);
    const { guideAJouer, CONCLUSION_D_EXERCICE } = await import("@/lib/formations/guides");
    const geste = guideAJouer({ source: "geste", id: "pistes", retour: "/ia/cours/logiciel-crm?etape=3" });
    assert.equal(geste?.conclusion, CONCLUSION_D_EXERCICE);
    assert.equal(geste?.ouvre, "/crm/pistes");
    const visite = guideAJouer({ source: "visite", id: "accueil" });
    assert.equal(visite?.ouvre, "/apps", "une visite sans écran de départ commence sur le sien");
    assert.equal(guideAJouer({ source: "visite", id: "inconnue" }), null);
  });

  test("une visite proposée d'office attend qu'un autre guide ait fini", () => {
    assert.match(lire("components/visite/visite-guidee.tsx"), /if \(!voulue && document\.body\.querySelector\(":scope > \[data-visite-en-cours\]"\)\) \{/);
  });

  test("les Formations : l'accompagnement et les visites, à un clic", () => {
    const page = lire("app/(shell)/ia/cours/page.tsx");
    assert.match(page, /<ApprendreEnFaisant accompagnement=\{accompagnement\} visites=\{visites\} \/>/);
    assert.match(page, /accompagnementPour\(session\)/);
    const carte = lire("components/formations/apprendre-en-faisant.tsx");
    assert.match(carte, /onClick=\{ouvrirAccompagnement\}/);
    assert.match(carte, /lancerGuide\(\{ source: "visite", id: v\.id \}\)/);
  });
});
