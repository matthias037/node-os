import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { lireAnnonce, urlDeLAvis } from "@/lib/marches/annonce";
import { lireDossier } from "@/lib/marches/dossier";
import { ACTIONS, cleDeLaRelance, echeancesDuPlan, etapesDeReponse, type CleDEtape } from "@/lib/marches/etapes";
import type { Suite } from "@/lib/marches/suites";
import type { MotifDeSuite, SuiviVeille } from "@/lib/marches/suivis";
import { affaireClose, noteDeLaSuite, recalage, type AffaireDuCrm, type NoteDeSuite, type RelanceDuCrm } from "@/lib/marches/veille/affaire";
import { aChange, suitesDejaLa, veillerSurLEspace, type Atelier } from "@/lib/marches/veille/passe";

/**
 * La veille des marchés suivis : ce qu'elle change dans une affaire du CRM
 * quand l'acheteur rectifie l'avis, et ce qu'elle n'y touche jamais.
 *
 * Aucun réseau, aucune base, aucun Frappe : la passe reçoit un ATELIER de
 * papier qui note chaque écriture. L'essai contre un vrai Frappe est ailleurs
 * (`./ops/essai-marches-frappe.sh`).
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Ces morceaux figurent TOUS dans le code, et dans cet ordre. (Un `indexOf` seul dirait « avant » d'un morceau absent.) */
function dansLOrdre(code: string, ...morceaux: string[]): void {
  const places = morceaux.map((m) => code.indexOf(m));
  for (const [i, place] of places.entries()) assert.ok(place >= 0, `absent : ${morceaux[i]}`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b), morceaux.join(" → "));
}

const suite = (id: string, s: Partial<Suite> = {}): Suite => ({ id, genre: "rectificatif", parution: "2026-10-09", cibles: ["26-100"], echeance: null, instant: null, republie: false, url: urlDeLAvis(id), ...s });
const datee = (id: string, jour: string, s: Partial<Suite> = {}): Suite => suite(id, { echeance: { jour, heure: "12:00" }, instant: `${jour}T12:00:00.000Z`, ...s });

/* ───────────────────────── Le plan des étapes ───────────────────────── */

describe("le plan des étapes, d'où partent les relances", () => {
  test("daté à rebours de la date limite : douze jours, six, trois, la veille — et le résultat un mois après", () => {
    assert.deepEqual(echeancesDuPlan({ aujourdHui: "2026-10-01", limite: "2026-10-30", visite: false }), {
      dossier: "2026-10-02",
      decision: "2026-10-04",
      questions: "2026-10-18",
      pieces: "2026-10-24",
      offre: "2026-10-27",
      depot: "2026-10-29",
      resultat: "2026-11-29",
    });
  });

  test("c'est LE plan de « Suivre » : les étapes proposées portent ces dates-là", () => {
    const plan = echeancesDuPlan({ aujourdHui: "2026-10-01", limite: "2026-10-30", visite: false });
    const annonce = lireAnnonce({ idweb: "26-100", objet: "Marché d'essai", nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: "2026-10-30T12:00:00+00:00", famille: "FNS" })!;
    const etapes = etapesDeReponse({ dossier: lireDossier({}), annonce, aujourdHui: "2026-10-01" });
    assert.deepEqual(Object.fromEntries(etapes.map((e) => [e.cle, e.echeance])), plan);
    // Et chaque relance posée se reconnaît à son titre : c'est par lui que la veille la retrouvera.
    assert.deepEqual(etapes.map((e) => cleDeLaRelance(e.titre)), etapes.map((e) => e.cle));
  });

  test("un marché déjà clos : il ne reste qu'à en attendre l'issue", () => {
    assert.deepEqual(echeancesDuPlan({ aujourdHui: "2026-11-05", limite: "2026-10-30", visite: false }), { resultat: "2026-11-29" });
  });

  test("une relance se reconnaît à son titre, avec ou sans le nom de l'acheteur", () => {
    assert.equal(cleDeLaRelance("Déposer l'offre sur la plateforme — Commune d'Essai"), "depot");
    assert.equal(cleDeLaRelance("Réunir les pièces de la candidature"), "pieces");
    assert.equal(cleDeLaRelance("  Mémoire technique et prix — Ville de Port-Inventé  "), "offre");
    // Une relance que l'équipe a écrite elle-même n'est pas une étape du plan : la veille ne la touche pas.
    assert.equal(cleDeLaRelance("Rappeler le maire"), null);
    assert.equal(cleDeLaRelance("Déposer l'offre sur la plateforme de la région"), null);
    assert.equal(cleDeLaRelance(null), null);
    assert.equal(cleDeLaRelance(12), null);
    assert.equal(new Set(Object.values(ACTIONS)).size, 8);
  });
});

/* ─────────────────── Ce qui bouge dans une affaire ─────────────────── */

const SUIVI_LE = "2026-10-01";
const AUJOURDHUI = "2026-10-12";
const acheteur = "Commune d'Essai";
const titre = (cle: CleDEtape) => `${ACTIONS[cle]} — ${acheteur}`;

/** Les relances que « Suivre » a posées le 1er octobre pour une date limite au 30. */
function relancesPosees(limite = "2026-10-30", suite: Partial<Record<CleDEtape, Partial<RelanceDuCrm>>> = {}): RelanceDuCrm[] {
  const plan = echeancesDuPlan({ aujourdHui: SUIVI_LE, limite, visite: false });
  return (Object.keys(plan) as CleDEtape[]).map((cle, i) => ({
    name: `CRM-TASK-${i + 1}`,
    title: titre(cle),
    status: "Todo",
    due_date: `${plan[cle]} 00:00:00`,
    description: cle === "depot" ? "<p>Dépôt en ligne.</p>" : "",
    ...suite[cle],
  }));
}
const AFFAIRE: AffaireDuCrm = { name: "CRM-DEAL-2026-00042", status: "Qualification", expected_closure_date: "2026-10-30", next_step: "Répondre à l'appel d'offres avant le 30 oct." };
const NOUVEAU = { jour: "2026-11-13", heure: "12:00" };
const recaler = (p: Partial<Parameters<typeof recalage>[0]> = {}) => recalage({ affaire: AFFAIRE, relances: relancesPosees(), anciens: ["2026-10-30"], nouveau: NOUVEAU, parution: "2026-10-09", jourDuSuivi: SUIVI_LE, aujourdHui: AUJOURDHUI, ...p });
const deplacees = (r: ReturnType<typeof recalage>) => Object.fromEntries(r.relances.filter((x) => x.a !== x.de).map((x) => [x.cle, [x.de, x.a]]));

describe("recaler une affaire sur la nouvelle date limite", () => {
  test("l'échéance, la prochaine étape, et les cinq relances datées d'après la date limite", () => {
    const r = recaler();
    assert.deepEqual(r.affaire, { expected_closure_date: "2026-11-13", next_step: "Répondre à l'appel d'offres avant le 13 nov." });
    // Le NOUVEAU plan, compté depuis aujourd'hui : douze jours avant le 13 novembre, six, trois, la veille.
    assert.deepEqual(deplacees(r), {
      questions: ["2026-10-18", "2026-11-01"],
      pieces: ["2026-10-24", "2026-11-07"],
      offre: ["2026-10-27", "2026-11-10"],
      depot: ["2026-10-29", "2026-11-12"],
      resultat: ["2026-11-29", "2026-12-13"],
    });
  });

  test("⚠️  les premières étapes — dossier, décision, visite — ne bougent pas : elles sont datées du jour du suivi", () => {
    const avecVisite = [...relancesPosees(), { name: "CRM-TASK-V", title: titre("visite"), status: "Todo", due_date: "2026-10-04" }];
    const cles = recaler({ relances: avecVisite }).relances.map((x) => x.cle);
    assert.ok(!cles.includes("dossier") && !cles.includes("decision") && !cles.includes("visite"));
  });

  test("⚠️  une relance faite ou annulée ne bouge pas", () => {
    const r = recaler({ relances: relancesPosees("2026-10-30", { questions: { status: "Done" }, pieces: { status: "Canceled" } }) });
    assert.deepEqual(Object.keys(deplacees(r)), ["offre", "depot", "resultat"]);
  });

  test("⚠️  une relance que l'équipe a écrite elle-même n'est pas touchée", () => {
    const r = recaler({ relances: [...relancesPosees(), { name: "CRM-TASK-X", title: "Rappeler le maire", status: "Todo", due_date: "2026-10-20" }] });
    assert.ok(!r.relances.some((x) => x.name === "CRM-TASK-X"));
  });

  test("une relance déplacée à la main garde son écart à la date limite", () => {
    // Les pièces avaient été avancées au 22 (le plan disait le 24) : quatorze jours de report, quatorze jours plus tard.
    const r = recaler({ relances: relancesPosees("2026-10-30", { pieces: { due_date: "2026-10-22" } }) });
    assert.deepEqual(deplacees(r).pieces, ["2026-10-22", "2026-11-05"]);
    // Le résultat aussi, sans borne : il est APRÈS la date limite.
    const tard = recaler({ relances: relancesPosees("2026-10-30", { resultat: { due_date: "2026-12-20" } }) });
    assert.deepEqual(deplacees(tard).resultat, ["2026-12-20", "2027-01-03"]);
  });

  test("⚠️  jamais après la veille de la nouvelle date, jamais avant aujourd'hui", () => {
    // Le dépôt avait été remis au JOUR de la limite (le 30) : décalé, il tomberait le 13 novembre — on s'arrête à la veille.
    const haut = recaler({ relances: relancesPosees("2026-10-30", { depot: { due_date: "2026-10-30" } }) });
    assert.deepEqual(deplacees(haut).depot, ["2026-10-30", "2026-11-12"]);
    // Date limite AVANCÉE d'un mois (vu : du 2 décembre au 2 novembre) : une relance mise au 10 novembre tomberait le 11 octobre.
    const avancee = recaler({
      affaire: { ...AFFAIRE, expected_closure_date: "2026-12-02" },
      relances: relancesPosees("2026-12-02", { pieces: { due_date: "2026-11-10" } }),
      anciens: ["2026-12-02"],
      nouveau: { jour: "2026-11-02", heure: null },
    });
    assert.deepEqual(deplacees(avancee), {
      questions: ["2026-11-20", "2026-10-21"],
      pieces: ["2026-11-10", "2026-10-12"],
      offre: ["2026-11-29", "2026-10-30"],
      depot: ["2026-12-01", "2026-11-01"],
      resultat: ["2027-01-01", "2026-12-02"],
    });
  });

  test("⚠️  une échéance changée à la main n'est pas écrasée — les relances, elles, suivent", () => {
    const r = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-11-02" } });
    assert.ok(!("expected_closure_date" in r.affaire));
    // L'écart se compte depuis la date limite GARDÉE : c'est d'elle que le plan était parti.
    assert.equal(Object.keys(deplacees(r)).length, 5);
    assert.deepEqual(deplacees(r).depot, ["2026-10-29", "2026-11-12"]);
  });

  test("⚠️  une prochaine étape réécrite par l'équipe n'est pas écrasée", () => {
    assert.deepEqual(recaler({ affaire: { ...AFFAIRE, next_step: "Attendre le retour du bureau d'études" } }).affaire, { expected_closure_date: "2026-11-13" });
    assert.deepEqual(recaler({ affaire: { ...AFFAIRE, next_step: null } }).affaire, { expected_closure_date: "2026-11-13" });
  });

  test("une affaire sans échéance la reçoit", () => {
    assert.equal(recaler({ affaire: { ...AFFAIRE, expected_closure_date: null } }).affaire.expected_closure_date, "2026-11-13");
    assert.equal(recaler({ affaire: { ...AFFAIRE, expected_closure_date: "" } }).affaire.expected_closure_date, "2026-11-13");
  });

  test("la date limite se lit à Paris ou telle qu'écrite : l'échéance est « intacte » si elle vaut l'une des deux", () => {
    const r = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-10-31" }, relances: relancesPosees("2026-10-31"), anciens: ["2026-10-30", "2026-10-31"] });
    assert.equal(r.affaire.expected_closure_date, "2026-11-13");
    // Le plan d'avant est celui de l'échéance que l'affaire PORTAIT (le 31), pas d'une autre lecture de la date gardée :
    // les pièces, restées où il les avait mises, rejoignent le nouveau plan — elles ne sont pas « décalées de quatorze jours ».
    assert.deepEqual(deplacees(r).depot, ["2026-10-30", "2026-11-12"]);
    assert.deepEqual(deplacees(r).pieces, ["2026-10-25", "2026-11-07"]);
  });

  test("⚠️  une affaire gagnée ou perdue ne bouge plus", () => {
    for (const status of ["Won", "Lost"]) {
      assert.deepEqual(recaler({ affaire: { ...AFFAIRE, status } }), { affaire: {}, relances: [] }, status);
      assert.equal(affaireClose({ name: "x", status }), true);
    }
    assert.equal(affaireClose({ name: "x", status: "Negotiation" }), false);
    assert.equal(affaireClose({ name: "x" }), false);
  });

  test("⚠️  seule l'HEURE change : aucune relance ne change de date — une relance en retard le reste", () => {
    // Le 25 octobre, les questions (18) et les pièces (24) sont en retard. Le nouveau plan, compté d'aujourd'hui, les
    // repousserait au 27 : or rien n'a été accordé de plus.
    const r = recaler({ nouveau: { jour: "2026-10-30", heure: "17:00" }, aujourdHui: "2026-10-25" });
    assert.deepEqual(deplacees(r), {});
    assert.deepEqual(r.affaire, {});
    // Le dépôt, lui, dit la nouvelle heure dans son détail.
    assert.deepEqual(r.relances.map((x) => [x.cle, x.de, x.a]), [["depot", "2026-10-29", "2026-10-29"]]);
    assert.match(r.relances[0].description ?? "", /^<p>Date limite rectifiée : 30\/10\/2026 à 17:00 \(heure écrite dans l'avis\), d'après l'avis rectificatif du 09\/10\/2026\.<\/p>/);
  });

  test("le détail du dépôt dit la nouvelle date en tête, une seule fois — même après trois rectificatifs", () => {
    const une = recaler().relances.find((x) => x.cle === "depot")!;
    assert.equal(une.description, "<p>Date limite rectifiée : 13/11/2026 à 12:00 (heure écrite dans l'avis), d'après l'avis rectificatif du 09/10/2026.</p><p>Dépôt en ligne.</p>");
    const deux = recaler({
      affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13", next_step: "Répondre à l'appel d'offres avant le 13 nov." },
      relances: relancesPosees("2026-11-13", { depot: { description: une.description } }),
      anciens: ["2026-11-13"],
      nouveau: { jour: "2026-11-20", heure: null },
      parution: "2026-10-20",
    }).relances.find((x) => x.cle === "depot")!;
    assert.equal(deux.description, "<p>Date limite rectifiée : 20/11/2026 — l'heure exacte est sur l'avis officiel, d'après l'avis rectificatif du 20/10/2026.</p><p>Dépôt en ligne.</p>");
    // Sans détail, ou avec un détail qui n'est pas un texte : la ligne seule.
    const nue = recaler({ relances: relancesPosees("2026-10-30", { depot: { description: null } }) }).relances.find((x) => x.cle === "depot")!;
    assert.match(nue.description ?? "", /^<p>Date limite rectifiée : 13\/11\/2026 à 12:00[^<]*<\/p>$/);
  });

  test("une nouvelle date déjà passée : il ne reste que le résultat à recaler", () => {
    const r = recaler({ nouveau: { jour: "2026-10-10", heure: null }, aujourdHui: "2026-10-12" });
    assert.deepEqual(deplacees(r), { resultat: ["2026-11-29", "2026-11-09"] });
    assert.equal(r.affaire.expected_closure_date, "2026-10-10");
  });

  test("sans date gardée ni échéance : l'affaire prend la date, les relances ne sont pas devinées", () => {
    const r = recaler({ affaire: { ...AFFAIRE, expected_closure_date: null }, anciens: [] });
    assert.equal(r.affaire.expected_closure_date, "2026-11-13");
    assert.deepEqual(deplacees(r), {});
  });

  test("une relance sans date, ou à la date illisible, est laissée", () => {
    const r = recaler({ relances: relancesPosees("2026-10-30", { questions: { due_date: null }, pieces: { due_date: "bientôt" } }) });
    assert.deepEqual(Object.keys(deplacees(r)), ["offre", "depot", "resultat"]);
  });

  test("⚠️  le plan d'AVANT se compte depuis le jour du suivi, pas depuis aujourd'hui", () => {
    // Suivi le 20 octobre, à dix jours de la limite : les questions avaient été posées au 23 (pas au 18, déjà passé —
    // et pas avant la décision, le 23 : un délai court tasse les rappels sans en changer l'ordre).
    const tard = echeancesDuPlan({ aujourdHui: "2026-10-20", limite: "2026-10-30", visite: false });
    assert.equal(tard.questions, "2026-10-23");
    const relances = (Object.keys(tard) as CleDEtape[]).map((cle, i) => ({ name: `CRM-TASK-${i + 1}`, title: titre(cle), status: "Todo", due_date: tard[cle] }));
    const r = recaler({ relances, jourDuSuivi: "2026-10-20", aujourdHui: "2026-10-25" });
    // Restée où le plan l'avait mise : elle rejoint le nouveau plan (douze jours avant le 13 novembre), au lieu d'être « décalée ».
    assert.deepEqual(deplacees(r).questions, ["2026-10-23", "2026-11-01"]);
  });

  test("⚠️  REJOUABLE : une passe arrêtée en route reprend sans rien décaler deux fois", () => {
    // Première tentative : l'affaire et les deux premières relances sont écrites, puis Frappe refuse.
    const aMiChemin = relancesPosees("2026-10-30", { questions: { due_date: "2026-11-01" }, pieces: { due_date: "2026-11-07" } });
    const reprise = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13", next_step: "Répondre à l'appel d'offres avant le 13 nov." }, relances: aMiChemin });
    assert.deepEqual(reprise.affaire, {});
    assert.deepEqual(deplacees(reprise), { offre: ["2026-10-27", "2026-11-10"], depot: ["2026-10-29", "2026-11-12"], resultat: ["2026-11-29", "2026-12-13"] });
  });

  test("⚠️  à la reprise, une relance déplacée à la main — et peut-être déjà décalée — n'est PAS décalée de nouveau", () => {
    // Les pièces, mises au 22 par l'équipe, ont été décalées au 5 novembre par la première tentative. Sans garde-fou,
    // la reprise les renverrait au 12 (5 + 14, borné à la veille du dépôt).
    const aMiChemin = relancesPosees("2026-10-30", { questions: { due_date: "2026-11-01" }, pieces: { due_date: "2026-11-05" } });
    const reprise = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13" }, relances: aMiChemin });
    assert.ok(!("pieces" in deplacees(reprise)));
    assert.deepEqual(Object.keys(deplacees(reprise)), ["offre", "depot", "resultat"]);
    // Même quand l'affaire n'avait rien à écrire (échéance changée à la main) : une relance déjà à sa place suffit à le savoir.
    const sansMarque = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-11-02" }, relances: aMiChemin });
    assert.ok(!("pieces" in deplacees(sansMarque)));
  });

  test("l'équipe a déjà reporté l'échéance elle-même : ses relances déplacées à la main sont laissées, les autres rejoignent le nouveau plan", () => {
    const r = recaler({ affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13" }, relances: relancesPosees("2026-10-30", { pieces: { due_date: "2026-11-09" } }) });
    assert.deepEqual(deplacees(r), { questions: ["2026-10-18", "2026-11-01"], offre: ["2026-10-27", "2026-11-10"], depot: ["2026-10-29", "2026-11-12"], resultat: ["2026-11-29", "2026-12-13"] });
  });

  test("rien n'est demandé quand tout est déjà en place", () => {
    const aJour = recaler({
      affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13", next_step: "Répondre à l'appel d'offres avant le 13 nov." },
      relances: relancesPosees("2026-11-13").map((r) => ({ ...r, due_date: echeancesDuPlan({ aujourdHui: AUJOURDHUI, limite: "2026-11-13", visite: false })[cleDeLaRelance(r.title)!] })),
      anciens: ["2026-11-13"],
    });
    assert.deepEqual(aJour.affaire, {});
    assert.deepEqual(deplacees(aJour), {});
  });
});

/* ──────────────────────────── La note ──────────────────────────── */

describe("la note laissée sur l'affaire", () => {
  const R = datee("26-201", "2026-11-13");

  test("une date repoussée : avant → après, ce qui a suivi, et un lien vers l'avis", () => {
    const n = noteDeLaSuite({ suite: R, avant: "2026-10-30", apres: NOUVEAU, recalage: recaler() });
    assert.equal(n.titre, "Avis rectifié (n° 26-201) — date limite : 13/11/2026 à 12:00");
    assert.equal(
      n.contenu,
      "<p>L&#39;acheteur a publié un avis rectificatif le 09/10/2026 (avis n° 26-201).</p>" +
        "<p>Date limite de réponse : 30/10/2026 → 13/11/2026 à 12:00.</p>" +
        "<p>L&#39;échéance de l&#39;affaire a suivi.</p>" +
        "<p>Relances recalées : Poser nos questions à l&#39;acheteur (18/10/2026 → 01/11/2026) ; Réunir les pièces de la candidature (24/10/2026 → 07/11/2026) ; Mémoire technique et prix (27/10/2026 → 10/11/2026) ; Déposer l&#39;offre sur la plateforme (29/10/2026 → 12/11/2026) ; Résultat : demander les motifs en cas de rejet (29/11/2026 → 13/12/2026).</p>" +
        `<p><a href="${urlDeLAvis("26-201")}" target="_blank" rel="noopener noreferrer">Voir cet avis au BOAMP</a></p>`,
    );
  });

  test("⚠️  elle ne dit que ce qui a été fait : ni « l'échéance a suivi », ni relances, quand rien n'a bougé", () => {
    const rien = noteDeLaSuite({ suite: R, avant: null, apres: { jour: "2026-11-13", heure: null }, recalage: { affaire: {}, relances: [] } });
    assert.equal(rien.titre, "Avis rectifié (n° 26-201) — date limite : 13/11/2026");
    assert.ok(!rien.contenu.includes("a suivi") && !rien.contenu.includes("Relances recalées"));
    // Sans heure sûre, la note le DIT.
    assert.match(rien.contenu, /<p>Date limite de réponse : 13\/11\/2026 — l&#39;heure exacte est sur l&#39;avis officiel\.<\/p>/);
    // Une relance dont seul le détail a changé (l'heure) n'est pas « recalée ».
    const heure = noteDeLaSuite({ suite: R, apres: NOUVEAU, recalage: { affaire: {}, relances: [{ name: "T", cle: "depot", de: "2026-10-29", a: "2026-10-29", description: "<p>…</p>" }] } });
    assert.ok(!heure.contenu.includes("Relances recalées"));
  });

  test("un rectificatif dont la date ne se lit pas, ou ne change pas : deux nouvelles différentes", () => {
    const illisible = noteDeLaSuite({ suite: suite("26-201"), apres: null });
    assert.equal(illisible.titre, "Avis rectifié (n° 26-201) — à lire");
    assert.match(illisible.contenu, /Aucune nouvelle date limite n&#39;y a été lue avec certitude : rien n&#39;a été déplacé dans l&#39;affaire\. Ouvrez l&#39;avis pour voir ce qui change\./);
    const inchangee = noteDeLaSuite({ suite: R, apres: null });
    assert.equal(inchangee.titre, "Avis rectifié (n° 26-201) — à lire");
    assert.match(inchangee.contenu, /La date limite de réponse ne change pas\. Ouvrez l&#39;avis pour voir ce qui change\./);
    assert.ok(!inchangee.contenu.includes("avec certitude"));
  });

  test("annulé, attribué", () => {
    const annule = noteDeLaSuite({ suite: suite("26-250", { genre: "annulation" }) });
    assert.equal(annule.titre, "Avis annulé (n° 26-250)");
    assert.match(annule.contenu, /L&#39;acheteur a publié un avis d&#39;annulation le 09\/10\/2026 \(avis n° 26-250\)\./);
    assert.match(annule.contenu, /Les relances de l&#39;affaire sont laissées telles quelles : à vous de les clore\./);
    const resultat = noteDeLaSuite({ suite: suite("26-300", { genre: "resultat", parution: "2026-12-01" }) });
    assert.equal(resultat.titre, "Résultat publié (n° 26-300)");
    assert.match(resultat.contenu, /L&#39;acheteur a publié le résultat de ce marché le 01\/12\/2026 \(avis n° 26-300\)\./);
  });

  test("⚠️  un nouvel avis paru après la date limite : sa date est DITE, rien n'est déplacé — et la note le dit", () => {
    const n = noteDeLaSuite({ suite: suite("26-260", { parution: "2026-11-05", republie: true, echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" }), apres: null, rouverte: true });
    assert.equal(n.titre, "Nouvel avis de la consultation (n° 26-260)");
    assert.match(n.contenu, /L&#39;acheteur a publié un nouvel avis pour cette consultation le 05\/11\/2026 \(avis n° 26-260\), après la date limite : elle a pu être rouverte ou relancée\./);
    assert.match(n.contenu, /<p>Date limite de ce nouvel avis : 27\/11\/2026\.<\/p>/);
    assert.match(n.contenu, /Rien n&#39;a été déplacé dans l&#39;affaire : à vous de voir si vous y répondez\./);
    assert.ok(!noteDeLaSuite({ suite: suite("26-260", { republie: true }), apres: null, rouverte: true }).contenu.includes("Date limite de ce nouvel avis"));
  });

  test("⚠️  le TITRE porte le numéro de la suite : c'est à lui que la veille reconnaît une note déjà posée", () => {
    const titres = [
      noteDeLaSuite({ suite: R, apres: NOUVEAU }).titre,
      noteDeLaSuite({ suite: suite("26-201"), apres: null }).titre,
      noteDeLaSuite({ suite: suite("26-201", { genre: "annulation" }) }).titre,
      noteDeLaSuite({ suite: suite("26-201", { genre: "resultat" }) }).titre,
      noteDeLaSuite({ suite: suite("26-201"), apres: null, rouverte: true }).titre,
    ];
    for (const t of titres) {
      assert.ok(t.includes("(n° 26-201)"), t);
      assert.ok(t.length <= 140, "Frappe coupe un titre à 140 caractères");
    }
    assert.notEqual(noteDeLaSuite({ suite: R, apres: NOUVEAU }).titre, noteDeLaSuite({ suite: datee("26-202", "2026-11-13"), apres: NOUVEAU }).titre);
  });

  test("⚠️  le seul lien posé mène au BOAMP, et rien de l'adresse n'entre sans être échappé", () => {
    assert.ok(!noteDeLaSuite({ suite: suite("26-201", { url: "https://exemple.test/avis" }), apres: null }).contenu.includes("<a "));
    assert.ok(!noteDeLaSuite({ suite: suite("26-201", { url: "javascript:alert(1)" }), apres: null }).contenu.includes("<a "));
    const piege = noteDeLaSuite({ suite: suite("26-201", { url: 'https://www.boamp.fr/pages/avis/?q="><script>x</script>' }), apres: null });
    assert.ok(!piege.contenu.includes("<script>"));
    assert.match(piege.contenu, /href="https:\/\/www\.boamp\.fr\/pages\/avis\/\?q=&quot;&gt;&lt;script&gt;x&lt;\/script&gt;"/);
  });

  test("⚠️  le texte de l'acheteur n'a aucun chemin jusqu'à la note : elle n'est faite que de dates, de numéros et de nos phrases", () => {
    const code = sansCommentaires(source("src/lib/marches/veille/affaire.ts"));
    assert.ok(!/donnees|infosRectif|\.objet\b|\.acheteur\b|nomacheteur/.test(code));
    // Une suite ne porte d'ailleurs rien d'autre : la lecture a déjà jeté le texte.
    assert.deepEqual(Object.keys(suite("26-201")).sort(), ["cibles", "echeance", "genre", "id", "instant", "parution", "republie", "url"]);
  });
});

/* ──────────────────────────── La passe ──────────────────────────── */

interface Papier {
  atelier: Atelier;
  ecrits: string[];
  notes: NoteDeSuite[];
  retenus: Array<{ annonce: string; suites: string[]; limite?: string | null; motif?: MotifDeSuite | null }>;
  affaire: AffaireDuCrm | null;
  relances: RelanceDuCrm[];
  suivis: SuiviVeille[];
}

const SUIVI: SuiviVeille = { annonce: "26-100", affaire: "CRM-DEAL-2026-00042", limite: "2026-10-30T12:00:00.000Z", suites: [], le: "2026-10-01T09:00:00.000Z" };

/** Un atelier de papier : il note tout, et applique ce qu'on lui écrit comme le feraient la base et Frappe. */
function papier(parAvis: Record<string, Suite[]>, p: { suivis?: SuiviVeille[]; affaire?: AffaireDuCrm | null; relances?: RelanceDuCrm[]; refuse?: (geste: string) => boolean } = {}): Papier {
  const etat: Papier = {
    ecrits: [],
    notes: [],
    retenus: [],
    affaire: p.affaire === undefined ? { ...AFFAIRE } : p.affaire,
    relances: (p.relances ?? relancesPosees()).map((r) => ({ ...r })),
    suivis: (p.suivis ?? [SUIVI]).map((s) => ({ ...s, suites: [...s.suites] })),
    atelier: null as never,
  };
  const geste = (nom: string): void => {
    etat.ecrits.push(nom);
    if (p.refuse?.(nom)) throw new Error(`Frappe a refusé : ${nom}`);
  };
  etat.atelier = {
    suivis: async () => etat.suivis.map((s) => ({ ...s, suites: [...s.suites] })),
    suites: async (ids) => new Map(ids.filter((id) => parAvis[id]).map((id) => [id, parAvis[id]])),
    affaire: async () => (etat.affaire ? { ...etat.affaire } : null),
    relances: async () => etat.relances.map((r) => ({ ...r })),
    ecrireAffaire: async (nom, champs) => {
      geste(`affaire ${nom} ${Object.keys(champs).join("+")}`);
      etat.affaire = { ...etat.affaire!, ...champs };
    },
    ecrireRelance: async (nom, champs) => {
      geste(`relance ${nom} ${Object.keys(champs).join("+")}`);
      etat.relances = etat.relances.map((r) => (r.name === nom ? { ...r, ...champs } : r));
    },
    noteExiste: async (_affaire, t) => etat.notes.some((n) => n.titre === t),
    creerNote: async (_affaire, note) => {
      geste(`note ${note.titre}`);
      etat.notes.push(note);
    },
    retenir: async (annonce, n) => {
      geste(`retenir ${annonce}`);
      etat.retenus.push({ annonce, suites: [...n.suites], ...("limite" in n ? { limite: n.limite } : {}), ...("motif" in n ? { motif: n.motif } : {}) });
      etat.suivis = etat.suivis.map((s) => (s.annonce === annonce ? { ...s, suites: [...n.suites], limite: n.limite ?? s.limite } : s));
    },
  };
  return etat;
}

const LE_12 = new Date("2026-10-12T08:00:00Z");
const jourDe = (r: RelanceDuCrm) => String(r.due_date).slice(0, 10);

describe("une passe de la veille", () => {
  test("rien de nouveau : rien n'est lu dans le CRM, rien n'est écrit", async () => {
    const p = papier({});
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    assert.deepEqual(p.ecrits, []);
  });

  test("aucun marché suivi : le BOAMP n'est pas même interrogé", async () => {
    let demande = false;
    const p = papier({}, { suivis: [] });
    p.atelier.suites = async () => {
      demande = true;
      return new Map();
    };
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 0, bouges: 0, recales: 0, erreurs: 0 });
    assert.equal(demande, false);
  });

  test("un rectificatif qui repousse la date : l'affaire, ses relances, UNE note — puis on retient", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.equal(p.affaire?.expected_closure_date, "2026-11-13");
    assert.equal(p.affaire?.next_step, "Répondre à l'appel d'offres avant le 13 nov.");
    assert.deepEqual(p.relances.map(jourDe), ["2026-10-02", "2026-10-04", "2026-11-01", "2026-11-07", "2026-11-10", "2026-11-12", "2026-12-13"]);
    assert.deepEqual(p.notes.map((n) => n.titre), ["Avis rectifié (n° 26-201) — date limite : 13/11/2026 à 12:00"]);
    assert.match(p.notes[0].contenu, /Date limite de réponse : 30\/10\/2026 → 13\/11\/2026 à 12:00\./);
    assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-201"], limite: "2026-11-13T12:00:00.000Z", motif: "rectifie" }]);
  });

  test("⚠️  l'ordre : l'affaire, les relances UNE À UNE, la note — et la suite n'est retenue qu'À LA FIN", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] });
    await veillerSurLEspace(p.atelier, LE_12);
    assert.deepEqual(p.ecrits, [
      "affaire CRM-DEAL-2026-00042 expected_closure_date+next_step",
      "relance CRM-TASK-3 due_date",
      "relance CRM-TASK-4 due_date",
      "relance CRM-TASK-5 due_date",
      "relance CRM-TASK-6 due_date+description",
      "relance CRM-TASK-7 due_date",
      "note Avis rectifié (n° 26-201) — date limite : 13/11/2026 à 12:00",
      "retenir 26-100",
    ]);
  });

  test("⚠️  une seconde passe ne refait rien : ni écriture, ni note", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] });
    await veillerSurLEspace(p.atelier, LE_12);
    const apresLaPremiere = p.ecrits.length;
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    assert.equal(p.ecrits.length, apresLaPremiere);
    assert.equal(p.notes.length, 1);
  });

  test("⚠️  Frappe refuse en cours de route : rien n'est retenu, la passe suivante reprend — sans doublon", async () => {
    let panne = true;
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] }, { refuse: (g) => panne && g.startsWith("relance CRM-TASK-5") });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 1 });
    // (Une longueur, et non une liste vide : comparer à `[]` ferait croire au compilateur que la liste le restera.)
    assert.equal(p.retenus.length, 0);
    assert.equal(p.notes.length, 0);
    // L'affaire et deux relances sont déjà écrites ; le reste attend.
    assert.equal(p.affaire?.expected_closure_date, "2026-11-13");
    assert.deepEqual(p.relances.map(jourDe).slice(2), ["2026-11-01", "2026-11-07", "2026-10-27", "2026-10-29", "2026-11-29"]);

    panne = false;
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.deepEqual(p.relances.map(jourDe), ["2026-10-02", "2026-10-04", "2026-11-01", "2026-11-07", "2026-11-10", "2026-11-12", "2026-12-13"]);
    assert.equal(p.notes.length, 1);
    assert.deepEqual(p.retenus.map((r) => r.suites), [["26-201"]]);
    // Ce qui était déjà en place n'a pas été réécrit.
    assert.equal(p.ecrits.filter((g) => g.startsWith("relance CRM-TASK-3")).length, 1);
    assert.equal(p.ecrits.filter((g) => g.startsWith("affaire ")).length, 1);
  });

  test("⚠️  la note existe déjà (la passe d'avant s'est arrêtée juste après) : elle n'est pas redoublée", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] });
    p.notes.push({ titre: "Avis rectifié (n° 26-201) — date limite : 13/11/2026 à 12:00", contenu: "déjà là" });
    await veillerSurLEspace(p.atelier, LE_12);
    assert.equal(p.notes.length, 1);
    assert.ok(!p.ecrits.some((g) => g.startsWith("note ")));
  });

  test("un rectificatif dont la date ne se lit pas : une note « à lire », rien n'est déplacé", async () => {
    const p = papier({ "26-100": [suite("26-201")] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.deepEqual(p.ecrits, ["note Avis rectifié (n° 26-201) — à lire", "retenir 26-100"]);
    assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-201"], motif: "rectifie" }]);
    assert.equal(p.affaire?.expected_closure_date, "2026-10-30");
  });

  test("un rectificatif qui redit la MÊME date : une note qui le dit, rien n'est déplacé, la date gardée ne change pas", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-10-30")] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.match(p.notes[0].contenu, /La date limite de réponse ne change pas\./);
    assert.ok(!("limite" in p.retenus[0]));
  });

  test("seule l'heure change : le détail du dépôt, une note, et la date gardée", async () => {
    const p = papier({ "26-100": [suite("26-201", { echeance: { jour: "2026-10-30", heure: "17:00" }, instant: "2026-10-30T17:00:00.000Z" })] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.deepEqual(p.ecrits, ["relance CRM-TASK-6 description", "note Avis rectifié (n° 26-201) — date limite : 30/10/2026 à 17:00", "retenir 26-100"]);
    assert.equal(p.retenus[0].limite, "2026-10-30T17:00:00.000Z");
    // La date ne changeant pas de jour, la note ne dit pas « 30/10 → 30/10 ».
    assert.match(p.notes[0].contenu, /<p>Date limite de réponse : 30\/10\/2026 à 17:00\.<\/p>/);
  });

  test("une annulation, un résultat : une note chacun, rien n'est déplacé", async () => {
    const p = papier({ "26-100": [suite("26-250", { genre: "annulation", parution: "2026-10-10" }), suite("26-300", { genre: "resultat", parution: "2026-10-11" })] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.deepEqual(p.notes.map((n) => n.titre), ["Avis annulé (n° 26-250)", "Résultat publié (n° 26-300)"]);
    // L'annulation est ce qui compte le plus : c'est elle que la pastille dira.
    assert.equal(p.retenus[0].motif, "annule");
    assert.deepEqual(p.retenus[0].suites, ["26-250", "26-300"]);
    assert.ok(!p.ecrits.some((g) => g.startsWith("affaire ") || g.startsWith("relance ")));
  });

  test("ce que la pastille dira quand plusieurs suites arrivent : annulé, puis résultat, puis nouvel avis, puis rectifié", async () => {
    const rouverte = suite("26-260", { parution: "2026-11-05", republie: true, echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" });
    const motifDe = async (suites: Suite[]) => {
      const p = papier({ "26-100": suites });
      await veillerSurLEspace(p.atelier, new Date("2026-11-06T08:00:00Z"));
      return p.retenus[0].motif;
    };
    assert.equal(await motifDe([suite("26-201"), rouverte]), "relance");
    assert.equal(await motifDe([suite("26-201"), rouverte, suite("26-300", { genre: "resultat", parution: "2026-11-06" })]), "resultat");
    assert.equal(await motifDe([suite("26-300", { genre: "resultat" }), suite("26-250", { genre: "annulation" }), suite("26-201")]), "annule");
    assert.equal(await motifDe([suite("26-201")]), "rectifie");
  });

  test("⚠️  un nouvel avis paru APRÈS la date limite : une note qui dit sa date, RIEN n'est déplacé, la date gardée reste", async () => {
    const rouverte = suite("26-260", { parution: "2026-11-05", republie: true, echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" });
    const p = papier({ "26-100": [rouverte] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-11-06T08:00:00Z")), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.deepEqual(p.ecrits, ["note Nouvel avis de la consultation (n° 26-260)", "retenir 26-100"]);
    assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-260"], motif: "relance" }]);
    assert.equal(p.affaire?.expected_closure_date, "2026-10-30");
  });

  test("⚠️  paru le JOUR MÊME de la date limite — lue à Paris — il la repousse encore", async () => {
    // Limite gardée : le 30 à 23 h 30 en temps universel, soit le 31 à Paris. Un avis du 31 n'est pas « après la clôture ».
    const republiee = suite("26-260", { parution: "2026-10-31", republie: true, echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" });
    const p = papier({ "26-100": [republiee] }, { suivis: [{ ...SUIVI, limite: "2026-10-30T23:30:00.000Z" }], affaire: { ...AFFAIRE, expected_closure_date: "2026-10-31" }, relances: relancesPosees("2026-10-31") });
    assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-10-31T08:00:00Z")), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.equal(p.affaire?.expected_closure_date, "2026-11-27");
    assert.equal(p.retenus[0].motif, "rectifie");
  });

  test("le même avis, paru PENDANT que la consultation est ouverte, la repousse", async () => {
    const republiee = suite("26-260", { parution: "2026-10-20", republie: true, echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" });
    const p = papier({ "26-100": [republiee] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-10-21T08:00:00Z")), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.equal(p.affaire?.expected_closure_date, "2026-11-27");
    assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-260"], limite: "2026-11-27T10:00:00.000Z", motif: "rectifie" }]);
  });

  test("⚠️  la date en vigueur est la date GARDÉE : après un premier report, le second avis ne passe pas pour une réouverture", async () => {
    // Limite au 30 octobre, repoussée au 13 novembre par un premier avis (déjà traité) ; un second paraît le 5 novembre.
    const premier = suite("26-201", { parution: "2026-10-20", republie: true, echeance: { jour: "2026-11-13", heure: null }, instant: "2026-11-13T10:00:00.000Z" });
    const second = suite("26-202", { parution: "2026-11-05", republie: true, cibles: ["26-201"], echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T10:00:00.000Z" });
    const p = papier({ "26-100": [premier, second] }, { suivis: [{ ...SUIVI, limite: "2026-11-13T10:00:00.000Z", suites: ["26-201"] }], affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13" }, relances: relancesPosees("2026-11-13") });
    assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-11-06T08:00:00Z")), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.equal(p.affaire?.expected_closure_date, "2026-11-27");
    assert.deepEqual(p.retenus[0].suites, ["26-201", "26-202"]);
    assert.equal(p.retenus[0].motif, "rectifie");
  });

  test("le rectificatif d'un rectificatif désigne le PREMIER : les numéros déjà retenus servent de points de départ", async () => {
    const second = datee("26-202", "2026-11-27", { parution: "2026-10-20", cibles: ["26-201"] });
    const demandes: string[][] = [];
    const p = papier({ "26-201": [second] }, { suivis: [{ ...SUIVI, limite: "2026-11-13T12:00:00.000Z", suites: ["26-201"] }], affaire: { ...AFFAIRE, expected_closure_date: "2026-11-13" }, relances: relancesPosees("2026-11-13") });
    const suites = p.atelier.suites;
    p.atelier.suites = async (ids) => {
      demandes.push([...ids]);
      return suites(ids);
    };
    assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-10-21T08:00:00Z")), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.deepEqual(demandes, [["26-100", "26-201"]]);
    assert.equal(p.affaire?.expected_closure_date, "2026-11-27");
  });

  test("deux rectificatifs dans la même passe : la date du plus récent, UNE note — l'autre est dépassé", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-06", { parution: "2026-10-05" }), datee("26-202", "2026-11-20", { parution: "2026-10-09" })] });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    assert.equal(p.affaire?.expected_closure_date, "2026-11-20");
    assert.deepEqual(p.notes.map((n) => n.titre), ["Avis rectifié (n° 26-202) — date limite : 20/11/2026 à 12:00"]);
    assert.deepEqual(p.retenus[0].suites, ["26-201", "26-202"]);
  });

  describe("⚠️  une affaire gagnée ou perdue", () => {
    test("un rectificatif : rien n'est écrit ni signalé — mais la date gardée suit, et la suite est retenue", async () => {
      const p = papier({ "26-100": [datee("26-201", "2026-11-13")] }, { affaire: { ...AFFAIRE, status: "Lost" } });
      assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
      assert.deepEqual(p.ecrits, ["retenir 26-100"]);
      assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-201"], limite: "2026-11-13T12:00:00.000Z", motif: null }]);
    });

    test("une annulation, un nouvel avis : rien", async () => {
      const p = papier({ "26-100": [suite("26-250", { genre: "annulation" }), suite("26-260", { parution: "2026-11-05", republie: true })] }, { affaire: { ...AFFAIRE, status: "Won" } });
      assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-11-06T08:00:00Z")), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
      assert.deepEqual(p.ecrits, ["retenir 26-100"]);
    });

    test("le RÉSULTAT du marché, lui, se dit encore — et sa note se pose", async () => {
      const p = papier({ "26-100": [suite("26-300", { genre: "resultat", parution: "2026-12-01" })] }, { affaire: { ...AFFAIRE, status: "Lost" } });
      assert.deepEqual(await veillerSurLEspace(p.atelier, new Date("2026-12-02T08:00:00Z")), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
      assert.deepEqual(p.notes.map((n) => n.titre), ["Résultat publié (n° 26-300)"]);
      assert.equal(p.retenus[0].motif, "resultat");
    });
  });

  describe("ce qui était déjà paru quand l'équipe a suivi le marché", () => {
    test("une suite parue AVANT le jour du suivi est retenue sans un mot", async () => {
      const p = papier({ "26-100": [suite("26-201", { parution: "2026-09-28" }), suite("26-250", { genre: "annulation", parution: "2026-09-30" })] });
      assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
      assert.deepEqual(p.ecrits, ["retenir 26-100"]);
      assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-201", "26-250"], motif: null }]);
    });

    test("⚠️  … sauf si elle donne une date limite que l'affaire n'a pas : elle est recalée", async () => {
      const p = papier({ "26-100": [datee("26-201", "2026-11-13", { parution: "2026-09-28" })] });
      assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
      assert.equal(p.affaire?.expected_closure_date, "2026-11-13");
      assert.equal(p.notes.length, 1);
    });

    test("parue le JOUR MÊME du suivi : tenue pour nouvelle (mieux vaut une note de trop qu'une annulation passée sous silence)", async () => {
      const p = papier({ "26-100": [suite("26-250", { genre: "annulation", parution: "2026-10-01" })] });
      assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
      assert.equal(p.retenus[0].motif, "annule");
    });

    test("le jour du suivi se compte à Paris", async () => {
      // Suivi le 30 septembre à 23 h 30 en temps universel : c'est le 1er octobre à Paris. Un avis du 30 septembre est donc d'AVANT.
      const p = papier({ "26-100": [suite("26-250", { genre: "annulation", parution: "2026-09-30" })] }, { suivis: [{ ...SUIVI, le: "2026-09-30T23:30:00.000Z" }] });
      assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    });

    test("« Suivre » retient lui-même ce qu'il a sous les yeux — sauf si la date suivie n'est pas celle en vigueur", () => {
      const rectif = datee("26-201", "2026-11-13");
      const annulation = suite("26-250", { genre: "annulation" });
      // L'écran montrait la date rectifiée : tout est déjà vu.
      assert.deepEqual(suitesDejaLa([rectif, annulation], "2026-11-13T12:00:00.000Z"), ["26-201", "26-250"]);
      // L'écran montrait l'ANCIENNE date (lu avant le rectificatif, ou sans ses corrections) : la veille doit passer.
      assert.deepEqual(suitesDejaLa([rectif, annulation], "2026-10-30T12:00:00.000Z"), []);
      assert.deepEqual(suitesDejaLa([rectif], null), []);
      // Sans date dans les suites : rien à recaler, tout est vu.
      assert.deepEqual(suitesDejaLa([suite("26-201"), annulation], "2026-10-30T12:00:00.000Z"), ["26-201", "26-250"]);
      assert.deepEqual(suitesDejaLa([], "2026-10-30T12:00:00.000Z"), []);
    });
  });

  test("l'affaire a été supprimée du CRM : on retient, pour ne pas y revenir à chaque passe — et rien d'autre", async () => {
    const p = papier({ "26-100": [datee("26-201", "2026-11-13")] }, { affaire: null });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    assert.deepEqual(p.ecrits, ["retenir 26-100"]);
    assert.deepEqual(p.retenus, [{ annonce: "26-100", suites: ["26-201"] }]);
  });

  test("⚠️  un marché en erreur ne retarde pas les suivants", async () => {
    const autre: SuiviVeille = { ...SUIVI, annonce: "26-500", affaire: "CRM-DEAL-2026-00050" };
    const p = papier({ "26-100": [suite("26-201")], "26-500": [suite("26-501", { cibles: ["26-500"] })] }, { suivis: [SUIVI, autre], refuse: (g) => g === "note Avis rectifié (n° 26-201) — à lire" });
    assert.deepEqual(await veillerSurLEspace(p.atelier, LE_12), { suivis: 2, bouges: 1, recales: 0, erreurs: 1 });
    assert.deepEqual(p.retenus.map((r) => r.annonce), ["26-500"]);
  });

  test("⚠️  le BOAMP ne répond pas : la passe LÈVE — « je n'ai pas pu savoir » n'est pas « rien n'a changé »", async () => {
    const p = papier({});
    p.atelier.suites = async () => {
      throw new Error("le portail du BOAMP n'a pas répondu");
    };
    await assert.rejects(() => veillerSurLEspace(p.atelier, LE_12), /BOAMP/);
    assert.deepEqual(p.ecrits, []);
  });

  test("chaque marché ne reçoit que SES suites", async () => {
    const autre: SuiviVeille = { ...SUIVI, annonce: "26-500", affaire: "CRM-DEAL-2026-00050" };
    const p = papier({ "26-100": [suite("26-250", { genre: "annulation" })], "26-500": [suite("26-300", { genre: "resultat", cibles: ["26-500"] })] }, { suivis: [SUIVI, autre] });
    await veillerSurLEspace(p.atelier, LE_12);
    assert.deepEqual(p.retenus, [
      { annonce: "26-100", suites: ["26-250"], motif: "annule" },
      { annonce: "26-500", suites: ["26-300"], motif: "resultat" },
    ]);
  });
});

describe("la date limite a-t-elle vraiment changé ?", () => {
  test("à l'heure près quand le rectificatif en donne une", () => {
    assert.equal(aChange({ jour: "2026-10-30", heure: "12:00" }, "2026-10-30T12:00:00.000Z", "2026-10-30T12:00:00.000Z"), false);
    assert.equal(aChange({ jour: "2026-10-30", heure: "17:00" }, "2026-10-30T17:00:00.000Z", "2026-10-30T12:00:00.000Z"), true);
    // La même heure, écrite autrement.
    assert.equal(aChange({ jour: "2026-10-30", heure: "12:00" }, "2026-10-30T12:00:00.000Z", "2026-10-30T14:00:00+02:00"), false);
  });

  test("au jour près sinon — qu'il se lise à Paris ou tel qu'écrit", () => {
    assert.equal(aChange({ jour: "2026-10-30", heure: null }, "2026-10-30T23:59:00.000Z", "2026-10-30T12:00:00.000Z"), false);
    assert.equal(aChange({ jour: "2026-10-31", heure: null }, "2026-10-31T23:59:00.000Z", "2026-10-30T12:00:00.000Z"), true);
    // Un avis européen clos le 30 à 23 h 30 en temps universel l'est le 31 à Paris : les deux jours sont « le même ».
    assert.equal(aChange({ jour: "2026-10-31", heure: null }, null, "2026-10-30T23:30:00.000Z"), false);
    assert.equal(aChange({ jour: "2026-10-30", heure: null }, null, "2026-10-30T23:30:00.000Z"), false);
  });

  test("sans date gardée, ou illisible : toute date est une nouvelle", () => {
    assert.equal(aChange({ jour: "2026-10-30", heure: null }, null, null), true);
    assert.equal(aChange({ jour: "2026-10-30", heure: null }, null, "bientôt"), true);
  });
});

/* ─────────────────── Le branchement, la route, l'ordonnanceur ─────────────────── */

describe("où la veille est branchée, et à qui elle est ouverte", () => {
  const service = source("src/lib/marches/veille/service.ts");
  const route = source("src/app/api/internal/marches/route.ts");

  test("⚠️  elle écrit par le chemin des tâches de fond — jamais par celui des routes, qui écrirait chez un autre client", () => {
    const code = sansCommentaires(service);
    assert.match(code, /from "@\/lib\/frappe-sync\/frappe-writer"/);
    assert.match(code, /\.\.\.gestesDuCrm\(await resolveTenantTarget\(tenantId\)\),/);
    assert.ok(!code.includes("@/lib/frappe-server") && !code.includes("lib/erp/api"));
    // Trois types de documents, et rien d'autre.
    assert.deepEqual([...new Set([...code.matchAll(/"(CRM Deal|CRM Task|FCRM Note|[A-Z][A-Za-z ]+)"(?=[,)\]])/g)].map((m) => m[1]))].sort(), ["CRM Deal", "CRM Task", "FCRM Note"]);
    assert.match(code, /import "server-only";/);
  });

  test("⚠️  elle ne se fie pas à la mémoire des écrans : elle relit le BOAMP", () => {
    assert.match(sansCommentaires(service), /suites: suitesDe,/);
    assert.ok(!sansCommentaires(service).includes("suitesGardees"));
  });

  test("⚠️  seules les entreprises à qui la veille est OUVERTE sont veillées", () => {
    assert.match(sansCommentaires(service), /const espaces = \(await espacesQuiSuivent\(\)\)\.filter\(veilleOuverteA\);/);
    const ouverture = sansCommentaires(source("src/lib/marches/ouverture.ts"));
    assert.match(ouverture, /export const veilleOuverteA = \(tenantId: string\): boolean => marchesOuvertsA\(tenantId\) && espaceOuvert\(tenantId, process\.env\.MARCHES_VEILLE_ESPACES\);/);
  });

  test("le titre d'une note est coupé de la même façon quand on le cherche et quand on l'écrit", () => {
    const code = sansCommentaires(service);
    assert.match(code, /\["title", "=", titre\.slice\(0, TITRE_MAX\)\]/);
    assert.match(code, /title: note\.titre\.slice\(0, TITRE_MAX\)/);
    assert.match(code, /const TITRE_MAX = 140;/);
  });

  test("une entreprise en défaut ne prive pas les suivantes, et deux passes ne se chevauchent pas", () => {
    const code = sansCommentaires(service);
    assert.match(code, /if \(passeGlobale\) return null;/);
    assert.match(code, /\.finally\(\(\) => \{\s*passeGlobale = null;\s*\}\)/);
    assert.match(code, /catch \(err\) \{\s*total\.erreurs \+= 1;/);
  });

  test("⚠️  la route interne : le jeton d'abord, et RIEN d'un client dans la réponse — des comptes", () => {
    const code = sansCommentaires(route);
    assert.deepEqual([...code.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["POST"]);
    assert.match(code, /export async function POST\(request: NextRequest\) \{\s*const refus = enforceInternalToken\(request\);\s*if \(refus\) return refus;/);
    dansLOrdre(code, "enforceInternalToken(request)", "isAdminDbConfigured()", "lancerLaVeille()");
    assert.deepEqual([...code.matchAll(/NextResponse\.json\((\{[^}]*\})/g)].map((m) => m[1]), ['{ error: "admin_db_not_configured" }', "{ declenche: false, occupe: true, derniere }", "{ declenche: true, derniere }"]);
    // Ce que `derniere` porte : six nombres et une heure — pas un numéro d'avis, pas un nom d'affaire.
    assert.match(sansCommentaires(service), /const total: BilanGlobal = \{ espaces: espaces\.length, suivis: 0, bouges: 0, recales: 0, erreurs: 0, fin: "" \};/);
    assert.match(code, /after\(async \(\) => \{/);
  });

  test("l'ordonnanceur l'appelle toutes les deux heures, et alerte sur le bilan — pas seulement sur le code HTTP", () => {
    const ordonnanceur = source("../ops/scheduler.sh");
    assert.match(ordonnanceur, /MARCHES_INTERVAL="\$\{MARCHES_INTERVAL_SECONDS:-7200\}"/);
    assert.match(ordonnanceur, /-H "X-Internal-Token: \$INTERNAL_TASK_TOKEN" \\\n\s+"\$LAUNCHER_URL\/api\/internal\/marches"/);
    assert.match(ordonnanceur, /alert "marches-veille-en-echec"/);
    assert.match(ordonnanceur, /resolve "marches-veille-en-echec"/);
    assert.match(ordonnanceur, /\*\)\s+alert "marches-veille" /);
    assert.match(ordonnanceur, /resolve "marches-veille"\n/);
    // Armée dès le démarrage, puis à son rythme.
    assert.match(ordonnanceur, /elapsed_marches=\$MARCHES_INTERVAL/);
    assert.match(ordonnanceur, /if \[ "\$elapsed_marches" -ge "\$MARCHES_INTERVAL" \]; then\n\s+run_marches \|\| true\n\s+elapsed_marches=0/);
  });

  test("le réglage arrive au conteneur, et se lit dans l'exemple", () => {
    assert.match(source("../docker-compose.prod.yml"), /^\s+MARCHES_VEILLE_ESPACES: \$\{MARCHES_VEILLE_ESPACES:-\}$/m);
    assert.match(source("../.env.example"), /^MARCHES_VEILLE_ESPACES=$/m);
  });
});
