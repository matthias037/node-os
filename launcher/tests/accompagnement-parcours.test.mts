import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  AVANCEE_NEUVE,
  actionDe,
  appliquer,
  etapeAMontrer,
  etapeSuivante,
  progression,
  statutDe,
  type Avancee,
} from "@/lib/accompagnement/parcours";

/**
 * L'accompagnement (sa demande du 19/10/2026) : une étape à la fois, en pause
 * quand on veut, repris là où on l'a laissé.
 */

const IDS = ["entreprise", "equipe", "clients", "articles", "devis"];
const rien = new Set<string>();

describe("le statut d'une étape", () => {
  test("constatée dans les données, elle est faite — quel que soit le chemin pris", () => {
    assert.equal(statutDe("clients", AVANCEE_NEUVE, new Set(["clients"])), "faite");
  });
  test("déclarée faite à la main, aussi ; passée, elle l'est ; sinon elle reste à faire", () => {
    const a: Avancee = { ...AVANCEE_NEUVE, faites: ["equipe"], passees: ["devis"] };
    assert.equal(statutDe("equipe", a, rien), "faite");
    assert.equal(statutDe("devis", a, rien), "passee");
    assert.equal(statutDe("articles", a, rien), "a-faire");
  });
  test("une étape passée puis constatée est faite", () => {
    assert.equal(statutDe("devis", { ...AVANCEE_NEUVE, passees: ["devis"] }, new Set(["devis"])), "faite");
  });
});

describe("l'étape à montrer", () => {
  test("au départ, la première qui reste à faire", () => {
    assert.equal(etapeAMontrer(IDS, AVANCEE_NEUVE, new Set(["entreprise"])), "equipe");
  });
  test("en reprenant, celle où l'on s'était arrêté — même faite entre-temps", () => {
    assert.equal(etapeAMontrer(IDS, { ...AVANCEE_NEUVE, etape: "clients" }, new Set(["clients"])), "clients");
  });
  test("une étape enregistrée qui n'est plus du forfait est ignorée", () => {
    assert.equal(etapeAMontrer(["entreprise", "equipe"], { ...AVANCEE_NEUVE, etape: "clients" }, rien), "entreprise");
  });
  test("tout est fait : la dernière, qui conclut", () => {
    assert.equal(etapeAMontrer(IDS, AVANCEE_NEUVE, new Set(IDS)), "devis");
  });
  test("la suivante saute ce qui est déjà fait", () => {
    assert.equal(etapeSuivante(IDS, "entreprise", AVANCEE_NEUVE, new Set(["equipe", "clients"])), "articles");
    assert.equal(etapeSuivante(IDS, "articles", AVANCEE_NEUVE, new Set(["devis"])), "devis", "à défaut, la suivante tout court");
    assert.equal(etapeSuivante(IDS, "devis", AVANCEE_NEUVE, rien), null);
  });
  test("la progression compte les trois sources", () => {
    assert.deepEqual(progression(IDS, { faites: ["equipe"], passees: ["devis"] }, new Set(["entreprise"])), { faites: 2, passees: 1, total: 5 });
  });
});

describe("les boutons", () => {
  test("pause puis reprise : rien n'est perdu, on revient à la même étape", () => {
    const a: Avancee = { ...AVANCEE_NEUVE, etape: "clients", faites: ["equipe"] };
    const enPause = appliquer(a, { type: "pause" }, IDS)!;
    assert.equal(enPause.etat, "pause");
    const repris = appliquer(enPause, { type: "reprendre" }, IDS)!;
    assert.deepEqual(repris, { ...a, etat: "ouvert" });
  });
  test("« C'est fait », « Passer », et revenir dessus", () => {
    let a = appliquer(AVANCEE_NEUVE, { type: "passer", etape: "devis" }, IDS)!;
    a = appliquer(a, { type: "fait", etape: "devis" }, IDS)!;
    assert.deepEqual([a.faites, a.passees], [["devis"], []], "faite remplace passée");
    a = appliquer(a, { type: "defaire", etape: "devis" }, IDS)!;
    assert.deepEqual([a.faites, a.passees], [[], []]);
  });
  test("aller à une étape rouvre la fenêtre ; terminer la ferme ; recommencer remet tout à zéro", () => {
    const a = appliquer({ ...AVANCEE_NEUVE, etat: "pause" }, { type: "aller", etape: "articles" }, IDS)!;
    assert.deepEqual([a.etat, a.etape], ["ouvert", "articles"]);
    assert.equal(appliquer(a, { type: "terminer" }, IDS)!.etat, "termine");
    assert.deepEqual(appliquer({ ...a, faites: ["equipe"] }, { type: "recommencer" }, IDS), AVANCEE_NEUVE);
  });
  test("une étape qui se lit seulement compte comme faite quand on la quitte — pas avant", () => {
    const lectures = new Set(["entreprise"]);
    const sur = { ...AVANCEE_NEUVE, etape: "entreprise" };
    assert.deepEqual(appliquer(sur, { type: "aller", etape: "entreprise" }, IDS, lectures)!.faites, []);
    assert.deepEqual(appliquer(sur, { type: "aller", etape: "equipe" }, IDS, lectures)!.faites, ["entreprise"]);
    assert.deepEqual(appliquer({ ...sur, etape: "clients" }, { type: "aller", etape: "equipe" }, IDS, lectures)!.faites, []);
  });

  test("⚠️  une étape inconnue du parcours n'est jamais écrite : le nom vient du navigateur", () => {
    assert.equal(appliquer(AVANCEE_NEUVE, { type: "fait", etape: "paie" }, IDS), null);
    assert.equal(appliquer(AVANCEE_NEUVE, { type: "aller", etape: "x" }, IDS), null);
  });
  test("une action illisible n'est pas une action", () => {
    assert.equal(actionDe(null), null);
    assert.equal(actionDe({ type: "effacer" }), null);
    assert.equal(actionDe({ type: "fait" }), null);
    assert.equal(actionDe({ type: "fait", etape: "x".repeat(41) }), null);
    assert.deepEqual(actionDe({ type: "pause", etape: "ignoree" }), { type: "pause" });
    assert.deepEqual(actionDe({ type: "aller", etape: "clients" }), { type: "aller", etape: "clients" });
  });
});
