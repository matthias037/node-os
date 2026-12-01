import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { lireAnnonce } from "@/lib/marches/annonce";
import type { LotAttribue, ResultatDeMarche } from "@/lib/marches/attribution";
import { attributionsDuMetierDe, oublierLesAnnonces } from "@/lib/marches/boamp";
import { lireDossier, type CritereDuDossier, type Dossier } from "@/lib/marches/dossier";
import { ACTIONS, etapesDeReponse } from "@/lib/marches/etapes";
import { tableauOuvertA } from "@/lib/marches/ouverture";
import { clauseDesAttributionsDe, clauseDesVoisinsDe } from "@/lib/marches/requete";
import {
  LOTS_POUR_UNE_HABITUDE,
  avancement,
  concurrenceEnTuile,
  criteresEcrits,
  jugementDuDossier,
  jugementEnTuile,
  motsQuiComptent,
  nomCourtDuCritere,
  proximite,
  syntheseDeLAcheteur,
  type SyntheseDeLAcheteur,
} from "@/lib/marches/tableau";

/**
 * Le tableau de bord d'un marché (13/10/2026) : où en est la réponse, ce que
 * l'acheteur a déjà attribué de voisin, contre combien d'offres, et sur quoi
 * l'offre sera jugée.
 *
 * Les FORMES des critères sont celles relevées sur 190 avis nationaux ouverts
 * ce jour-là ; les acheteurs, les entreprises et les montants sont inventés.
 *
 * Rien n'est estimé : chaque essai « ne dit rien » vaut autant qu'un essai
 * « dit juste ».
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

/* ───────────────────────────── L'avancement ───────────────────────────── */

const relance = (cle: keyof typeof ACTIONS, status: string, due_date: string | null = null, acheteur = "Commune d'Essai") => ({ name: `T-${cle}`, title: `${ACTIONS[cle]} — ${acheteur}`, status, due_date });

describe("où en est la réponse", () => {
  const AUJOURDHUI = "2026-10-13";

  test("compte les étapes faites, et nomme la première qui reste — la plus proche", () => {
    const a = avancement(
      [relance("dossier", "Done", "2026-10-02"), relance("decision", "Done", "2026-10-04"), relance("offre", "Todo", "2026-10-27"), relance("questions", "Todo", "2026-10-18"), relance("pieces", "Backlog", "2026-10-24")],
      AUJOURDHUI,
    );
    assert.deepEqual(a, { faites: 2, total: 5, prochaine: { titre: ACTIONS.questions, jour: "2026-10-18", enRetard: false } });
  });

  test("le titre de l'étape, sans le nom de l'acheteur qui le suit", () => {
    const a = avancement([relance("depot", "Todo", "2026-10-29", "Communauté d'agglomération — service des achats")], AUJOURDHUI);
    assert.equal(a.prochaine?.titre, "Déposer l'offre sur la plateforme");
  });

  test("une relance écrite par l'équipe n'est pas une étape de la réponse", () => {
    const a = avancement([relance("dossier", "Done"), { name: "T-1", title: "Rappeler Mme Exemple", status: "Todo", due_date: "2026-10-14" }, { name: "T-2", title: "Envoyer la plaquette", status: "Done", due_date: null }], AUJOURDHUI);
    assert.deepEqual(a, { faites: 1, total: 1, prochaine: null });
  });

  test("une étape annulée n'est ni faite ni à faire : elle sort du compte", () => {
    const a = avancement([relance("dossier", "Done"), relance("visite", "Canceled", "2026-10-10"), relance("questions", "Todo", "2026-10-18")], AUJOURDHUI);
    assert.deepEqual(a, { faites: 1, total: 2, prochaine: { titre: ACTIONS.questions, jour: "2026-10-18", enRetard: false } });
  });

  test("en retard dès la veille — pas le jour même", () => {
    assert.equal(avancement([relance("questions", "Todo", "2026-10-12")], AUJOURDHUI).prochaine?.enRetard, true);
    assert.equal(avancement([relance("questions", "Todo", "2026-10-13")], AUJOURDHUI).prochaine?.enRetard, false);
    assert.equal(avancement([relance("questions", "Todo", "2026-10-14")], AUJOURDHUI).prochaine?.enRetard, false);
  });

  test("une étape sans date passe après celles qui en ont une, et n'est jamais « en retard »", () => {
    const a = avancement([relance("pieces", "Todo", null), relance("offre", "Todo", "2026-10-27")], AUJOURDHUI);
    assert.equal(a.prochaine?.titre, ACTIONS.offre);
    assert.deepEqual(avancement([relance("pieces", "Todo", null)], AUJOURDHUI).prochaine, { titre: ACTIONS.pieces, jour: "", enRetard: false });
  });

  test("l'ordre des dates, pas celui de la liste — et l'heure que Frappe ajoute à une date ne compte pas", () => {
    const a = avancement([relance("depot", "Todo", "2026-10-29 00:00:00"), relance("offre", "In Progress", "2026-10-27 00:00:00")], AUJOURDHUI);
    assert.deepEqual(a.prochaine, { titre: ACTIONS.offre, jour: "2026-10-27", enRetard: false });
  });

  test("tout est fait : plus rien à nommer", () => {
    assert.deepEqual(avancement([relance("dossier", "Done"), relance("depot", "Done")], AUJOURDHUI), { faites: 2, total: 2, prochaine: null });
  });

  test("aucune étape : zéro sur zéro, sans rien inventer", () => {
    assert.deepEqual(avancement([], AUJOURDHUI), { faites: 0, total: 0, prochaine: null });
    assert.deepEqual(avancement([{ name: "T", title: 42, status: "Todo" }, { name: "U" }], AUJOURDHUI), { faites: 0, total: 0, prochaine: null });
  });

  test("ce sont bien les étapes que « Suivre » pose : toutes se comptent", () => {
    const annonce = lireAnnonce({ idweb: "26-100", objet: "Marché d'essai", nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: "2026-10-30T12:00:00+00:00", famille: "FNS" })!;
    const etapes = etapesDeReponse({ dossier: lireDossier({}), annonce, aujourdHui: "2026-10-01" });
    const a = avancement(etapes.map((e) => ({ name: e.cle, title: e.titre, status: "Todo", due_date: e.echeance })), "2026-10-01");
    assert.equal(a.total, etapes.length);
    assert.ok(a.total >= 6, "le plan pose au moins six étapes");
    assert.equal(a.prochaine?.titre, ACTIONS.dossier);
  });
});

/* ─────────────────────────── Le nom d'un critère ─────────────────────────── */

describe("le nom d'un critère, assez court pour une tuile", () => {
  const cas: [string, string][] = [
    ["Prix", "Prix"],
    ["Prix des prestations", "Prix"],
    ["Le prix des prestations", "Prix"],
    ["Critère du prix des prestations", "Prix"],
    ["Montant de l'offre", "Prix"],
    ["analyse de l'offre financière du titulaire", "Prix"],
    ["Valeur technique", "Valeur technique"],
    ["Valeur technique de l'offre appréciée au regard du mémoire technique", "Valeur technique"],
    ["La valeur technique appréciée au regard du mémoire", "Valeur technique"],
    ["critère de la valeur technique", "Valeur technique"],
    ["Qualité technique de l'offre", "Valeur technique"],
    ["Critères techniques", "Valeur technique"],
    ["Valeur technique et environnementale", "Valeur technique"],
    ["Performances en matière de protection de l'environnement", "Environnement"],
    ["Critère environnemental", "Environnement"],
    ["Développement durable", "Environnement"],
    ["Performances en matière d'insertion professionnelle des publics en difficulté", "Insertion"],
    ["Les délais", "Délais"],
    ["Délai d'exécution", "Délais"],
    ["Coût global", "Coût global"],
    ["Critère social", "Social"],
    ["Détail et cohérence du planning", "Détail et cohérence"],
    ["Performance en matière de valorisation et tri des déchets", "Valorisation et tri"],
    ["Réseau d'acceptation : nombre de points d'acceptation", "Réseau"],
    ["Valeur technico-fonctionnelle des certifications électroniques", "Valeur technico-fonctionnelle"],
  ];
  for (const [nom, attendu] of cas) test(`« ${nom} » → « ${attendu} »`, () => assert.equal(nomCourtDuCritere(nom), attendu));

  test("l'étiquette qui précède le nom n'est pas le nom : « Critère n° 1 : … », « 2 - … », « Critères : … »", () => {
    assert.equal(nomCourtDuCritere("Critère n°1 : Valeur technique de l'offre"), "Valeur technique");
    assert.equal(nomCourtDuCritere("Critère 2 - Prix des prestations"), "Prix");
    assert.equal(nomCourtDuCritere("Sous-critère 1.2 : Méthodologie"), "Méthodologie");
    assert.equal(nomCourtDuCritere("3) Esthétique"), "Esthétique");
    assert.equal(nomCourtDuCritere("Critères : environnementaux"), "Environnement");
  });

  test("la technique, le prix et les délais ne se reconnaissent qu'en tête : un service après-vente n'est pas la valeur technique", () => {
    assert.equal(nomCourtDuCritere("Service après-vente et assistance technique"), "Service après-vente…");
    assert.equal(nomCourtDuCritere("Cohérence des prix unitaires"), "Cohérence");
    assert.equal(nomCourtDuCritere("Respect des délais annoncés"), "Respect");
  });

  test("un nom trop long est coupé à un mot, le dit, et ne finit pas sur un mot de liaison", () => {
    const court = nomCourtDuCritere("Adéquation et pertinence et cohérence et exhaustivité générale");
    assert.ok(court.endsWith("…"), court);
    assert.ok(court.length <= 33, court);
    assert.doesNotMatch(court, /\s(?:et|de|du|des)…$/);
    assert.doesNotMatch(court, /\s…$/);
  });

  test("toujours une majuscule, jamais d'espace en trop", () => {
    assert.equal(nomCourtDuCritere("  qualité   des   matériaux  "), "Qualité");
    assert.equal(nomCourtDuCritere("esthétique"), "Esthétique");
    assert.equal(nomCourtDuCritere("Coût   global"), "Coût global");
  });

  test("ce qui suit le nom est coupé : « appréciée… », « de l'offre », une parenthèse", () => {
    assert.equal(nomCourtDuCritere("Esthétique appréciée sur échantillon"), "Esthétique");
    assert.equal(nomCourtDuCritere("Esthétique au regard des échantillons remis"), "Esthétique");
    assert.equal(nomCourtDuCritere("Esthétique (sur échantillon)"), "Esthétique");
    assert.equal(nomCourtDuCritere("Esthétique : couleurs et finitions"), "Esthétique");
  });

  test("un nom que la coupe réduirait à trois lettres reste entier", () => {
    assert.equal(nomCourtDuCritere("Tri des déchets"), "Tri des déchets");
  });

  test("…mais ce qui suit deux-points, une parenthèse ou un tiret n'est plus le nom, si court soit-il", () => {
    assert.equal(nomCourtDuCritere("RSE : sur la base du mémoire"), "RSE");
    assert.equal(nomCourtDuCritere("RSE (10 points)"), "RSE");
    assert.equal(nomCourtDuCritere("Qualité – finitions"), "Qualité");
    assert.equal(nomCourtDuCritere("SAV - délai d'intervention"), "SAV");
    // Un trait d'union n'est pas un tiret.
    assert.equal(nomCourtDuCritere("Service après-vente"), "Service après-vente");
  });
});

/* ───────────────────── Les critères d'un avis national ───────────────────── */

const noms = (criteres: CritereDuDossier[]) => criteres.map((c) => `${c.nom} = ${c.poids}`);

describe("les critères qu'un avis national écrit en toutes lettres", () => {
  test("un critère par ligne — la forme de neuf avis sur dix", () => {
    assert.deepEqual(noms(criteresEcrits("Valeur technique : 40%\nPerformances en matière de protection de l'environnement : 10%\nPrix des prestations : 50%")), [
      "Valeur technique = 40 %",
      "Performances en matière de protection de l'environnement = 10 %",
      "Prix des prestations = 50 %",
    ]);
  });

  test("numérotés, à puces, avec ou sans deux-points", () => {
    assert.deepEqual(noms(criteresEcrits("1 - Prix : 50 %\n2 - Valeur technique : 50 %")), ["Prix = 50 %", "Valeur technique = 50 %"]);
    assert.deepEqual(noms(criteresEcrits("1. Le prix des prestations : 50%\n2. Les délais 30%\n3. La valeur technique : 20%")), ["Le prix des prestations = 50 %", "Les délais = 30 %", "La valeur technique = 20 %"]);
    assert.deepEqual(noms(criteresEcrits("- Prix : 40 %\n- Valeur technique : 50 %\n• Planning : 10%.")), ["Prix = 40 %", "Valeur technique = 50 %", "Planning = 10 %"]);
    assert.deepEqual(noms(criteresEcrits("1) Prix = 60 %\n2) Technique = 40 %")), ["Prix = 60 %", "Technique = 40 %"]);
  });

  test("sur une seule ligne : virgules, points-virgules, barres ou tirets", () => {
    assert.deepEqual(noms(criteresEcrits("Valeur technique : 60%, Prix : 30%, Valeur environnementale : 10%")), ["Valeur technique = 60 %", "Prix = 30 %", "Valeur environnementale = 10 %"]);
    assert.deepEqual(noms(criteresEcrits("Prix des prestations 60 % ; Valeur technique : 30 %  ; Critères : environnementaux : 10 %")), ["Prix des prestations = 60 %", "Valeur technique = 30 %", "Critères : environnementaux = 10 %"]);
    assert.deepEqual(noms(criteresEcrits("Valeur technique : 55 % - Prix : 40 % - Valeur environnementale : 5 %")), ["Valeur technique = 55 %", "Prix = 40 %", "Valeur environnementale = 5 %"]);
    assert.deepEqual(noms(criteresEcrits("Prix : 70 % / Délais : 30 %")), ["Prix = 70 %", "Délais = 30 %"]);
  });

  test("la virgule d'un nombre ne sépare pas deux critères", () => {
    assert.deepEqual(noms(criteresEcrits("Prix : 62,5 %, Valeur technique : 37,5 %")), ["Prix = 62,5 %", "Valeur technique = 37,5 %"]);
    assert.deepEqual(noms(criteresEcrits("Méthode : 7.5%\nMoyens : 32.5%\nPrix : 60%")), ["Méthode = 7,5 %", "Moyens = 32,5 %", "Prix = 60 %"]);
  });

  test("une ligne d'annonce n'est pas un critère", () => {
    assert.deepEqual(noms(criteresEcrits("Les critères sont pondérés de la manière suivante :\n- Prix : 40%\n- Qualité : 60 %")), ["Prix = 40 %", "Qualité = 60 %"]);
  });

  test("sur 100 points, ou un nombre nu derrière un séparateur : sur 100, ce sont des pourcentages", () => {
    assert.deepEqual(noms(criteresEcrits("1 - Prix des prestations : 60 points\n2 - Valeur Technique : 35 points\n3 - Environnement : 5 points")), ["Prix des prestations = 60 %", "Valeur Technique = 35 %", "Environnement = 5 %"]);
    assert.deepEqual(noms(criteresEcrits("critère du prix : 50 pts\ncritère de la valeur technique : 50 pts")), ["critère du prix = 50 %", "critère de la valeur technique = 50 %"]);
    assert.deepEqual(noms(criteresEcrits("Valeur technique - 50\nPrix - 40\nTri des déchets - 10")), ["Valeur technique = 50 %", "Prix = 40 %", "Tri des déchets = 10 %"]);
    assert.deepEqual(noms(criteresEcrits("Compréhension du projet (attentes et points de vigilance) : 5\nMéthodologie : 35\nPrix : 60")), ["Compréhension du projet (attentes et points de vigilance) = 5 %", "Méthodologie = 35 %", "Prix = 60 %"]);
  });

  test("le poids avant le nom", () => {
    assert.deepEqual(noms(criteresEcrits("60 % : prix\n40 % : valeur technique")), ["prix = 60 %", "valeur technique = 40 %"]);
  });

  test("un seul critère à 100 %", () => {
    assert.deepEqual(noms(criteresEcrits("Prix : 100 %")), ["Prix = 100 %"]);
  });

  describe("TOUT ou rien — dans le doute, rien", () => {
    const refuses: [string, string][] = [
      ["des sous-critères emboîtés", "Prix : 40%, Valeur technique de l'offre : 60% (20% Capacités, qualifications et moyens, 20% Organisation, 20% Matériaux)"],
      ["des sous-critères listés avec leur critère : le total dépasse 100", "Prix : 40 points\nvaleur technique : 60 points\nSous-critère 1 : 30 points\nSous-critère 2 : 30 points"],
      ["un total qui ne fait pas 100", "Prix : 50 %\nValeur technique : 40 %"],
      ["un total de 150 : l'avis se contredit", "Prix - 50\nValeur technique - 50\nValeur technique - 50"],
      ["une ligne sans poids au milieu", "Prix : 30%\nQualité des productions : évaluation artistique et narrative\nOrganisation : 70%"],
      ["une suite qui renvoie ailleurs", "Qualité technique : 60 %\nPrix : 40 %\nLes sous-critères figurent dans le règlement de consultation"],
      ["des poids qui changent d'un lot à l'autre", "Lot n° 1 : Prix 100 %\nLot n° 2 : Prix 60 % - Parc de location 40 %"],
      ["« pour chaque lot »", "Pour chaque lot : Prix : 60 %\nTechnique : 40 %"],
      ["une note « sur 100 » n'est pas un critère", "Les offres sont notées sur 100"],
      ["une note « sur 100 points » non plus : ce qui précède le nombre finit sur une liaison", "Les offres sont notées sur 100 points"],
      ["un « critère » sans une lettre", "- : 50 %\n- : 50 %"],
      ["« noté sur » entre parenthèses", "1. La qualité technique de l'offre (notée sur 50)\n2. Le prix (noté sur 50)"],
      ["un nombre nu sans séparateur", "Prix 100"],
      ["un renvoi au règlement", "énoncé dans le Rc"],
      ["un renvoi à un article", "Voir article 6.5"],
      ["une numérotation en ligne", "1 - prix 50% - 2 - valeur technique 40% - 3 - performance environnementale 10% - cf. RDC"],
      ["un poids sans nom", "50 %\n50 %"],
      ["un texte vide", ""],
      ["des blancs", "  \n \n"],
    ];
    for (const [pourquoi, texte] of refuses) test(pourquoi, () => assert.deepEqual(criteresEcrits(texte), []));

    test("la tolérance sur le total est d'un demi-point, pas plus", () => {
      assert.equal(criteresEcrits("Prix : 33,3 %\nTechnique : 33,3 %\nDélais : 33,3 %").length, 3, "99,9 passe");
      assert.equal(criteresEcrits("Prix : 50 %\nTechnique : 49 %").length, 0, "99 ne passe pas");
      assert.equal(criteresEcrits("Prix : 50 %\nTechnique : 51 %").length, 0, "101 ne passe pas");
    });
  });
});

/* ─────────────────────────── Le jugement en une tuile ─────────────────────────── */

const c = (nom: string, poids = "", detail = ""): CritereDuDossier => ({ nom, poids, detail });

describe("sur quoi l'offre est jugée, en une tuile", () => {
  test("le poids du critère le plus lourd en grand, puis son nom et les deux suivants — leur poids APRÈS leur nom", () => {
    assert.deepEqual(jugementEnTuile([c("Coût global", "30 %"), c("Valeur technique de l'offre", "57 %"), c("Délais d'exécution", "10 %"), c("Performances en matière de protection de l'environnement", "3 %")]), {
      valeur: "57 %",
      precision: "Valeur technique, puis Coût global 30 %, Délais 10 %",
    });
  });

  test("à poids égal, l'ordre de l'avis", () => {
    assert.deepEqual(jugementEnTuile([c("Prix", "50 %"), c("Valeur technique", "50 %")]), { valeur: "50 %", precision: "Prix, puis Valeur technique 50 %" });
    assert.deepEqual(jugementEnTuile([c("Valeur technique", "50 %"), c("Prix", "50 %")]), { valeur: "50 %", precision: "Valeur technique, puis Prix 50 %" });
  });

  test("un seul critère : son nom, sans « puis »", () => {
    assert.deepEqual(jugementEnTuile([c("Prix des prestations", "100 %")]), { valeur: "100 %", precision: "Prix" });
  });

  test("deux critères du même nom court s'additionnent : la valeur technique détaillée pèse sa somme", () => {
    assert.deepEqual(jugementEnTuile([c("Valeur Technique - Planning de l'opération", "10 %"), c("Valeur Technique - Méthodologie de curage", "5%"), c("Valeur technique - Moyens humains", "20 %"), c("Prix", "60 %"), c("Critère environnemental", "5 %")]), {
      valeur: "60 %",
      precision: "Prix, puis Valeur technique 35 %, Environnement 5 %",
    });
  });

  test("deux écritures du même nom s'additionnent, quelle que soit leur casse", () => {
    assert.deepEqual(jugementEnTuile([c("Méthodologie d'intervention", "20 %"), c("MÉTHODOLOGIE des travaux", "20 %"), c("Prix", "60 %")]), { valeur: "60 %", precision: "Prix, puis Méthodologie 40 %" });
  });

  test("des pourcentages et des points ne s'additionnent pas, même sous un même nom", () => {
    assert.deepEqual(jugementEnTuile([c("Prix", "50 %"), c("Prix", "30 points")]), { valeur: "50 %", precision: "Prix, puis Prix 30 points" });
  });

  test("l'addition peut faire passer un critère en tête", () => {
    assert.deepEqual(jugementEnTuile([c("Prix", "40 %"), c("Valeur technique - méthode", "30 %"), c("Valeur technique - moyens", "30 %")]), { valeur: "60 %", precision: "Valeur technique, puis Prix 40 %" });
  });

  test("le poids s'écrit à la française, quelle que soit l'écriture de l'avis", () => {
    assert.equal(jugementEnTuile([c("Prix", "62.5%"), c("Technique", "37.5%")]).valeur, "62,5 %");
    assert.equal(jugementEnTuile([c("Prix", "60%"), c("Technique", "40  %")]).precision, "Prix, puis Valeur technique 40 %");
  });

  test("des points restent des points", () => {
    assert.deepEqual(jugementEnTuile([c("Valeur technique", "60 points"), c("Prix", "39 points"), c("Délais", "1 point")]), { valeur: "60 points", precision: "Valeur technique, puis Prix 39 points, Délais 1 point" });
  });

  test("un poids qui n'est ni un pourcentage ni des points est rendu tel quel, et ne s'additionne pas", () => {
    const t = jugementEnTuile([c("Prix", "12 000 EUR"), c("Prix", "8 000 EUR")]);
    assert.equal(t.valeur, "12 000 EUR");
    assert.equal(t.precision, "Prix, puis Prix 8 000 EUR");
  });

  describe("un acheteur écrit parfois la DÉFINITION de son critère à la place de son nom : l'avis européen dit son genre", () => {
    const g = (nom: string, poids: string, type?: string): CritereDuDossier => ({ nom, poids, detail: "", ...(type ? { type } : {}) });

    test("relevé sur un vrai avis : « Définition et appréciation du critère… » devient « Prix », « Qualité »", () => {
      const t = jugementEnTuile([
        g("Définition et appréciation du critère : Ce critère est noté selon la formule de notation : Note du Prix = (Montant de l'offre la plus basse / Montant de l'offre) x 30", "30 %", "prix"),
        g("Définition : Définition et appréciation du critère: 1 - Préconisations éditoriales 2 - Méthodologie de travail et équipe dédiée 3 - Qualité des maquettes", "60 %", "qualité"),
        g("Équipe dédiée, statut et conditions de rémunération Définition : Étude des éléments fournis par le candidat", "10 %", "qualité"),
      ]);
      assert.deepEqual(t, { valeur: "60 %", precision: "Qualité, puis Prix 30 %, Équipe dédiée, statut… 10 %" });
    });

    test("un vrai nom reste un nom, si court soit-il : le genre ne le remplace pas", () => {
      assert.deepEqual(jugementEnTuile([g("Valeur technique", "50 %", "qualité"), g("Rse", "10 %", "qualité"), g("Prix", "40 %", "prix")]), { valeur: "50 %", precision: "Valeur technique, puis Prix 40 %, Rse 10 %" });
    });

    test("un renvoi à la place du nom (« Cf règlement ») cède aussi la place au genre — quand il y en a un", () => {
      assert.equal(jugementEnTuile([g("Mémoire technique", "50 %", "qualité"), g("Cf règlement de la consultation", "40 %", "prix"), g("Voir RC", "10 %")]).precision, "Valeur technique, puis Prix 40 %, Voir RC 10 %");
    });

    test("le coût est le coût ; un genre inconnu, ou absent, laisse la phrase coupée", () => {
      const phrase = "Appréciation globale de la proposition du candidat au regard de l'ensemble des éléments remis dans son offre";
      assert.equal(jugementEnTuile([g(phrase, "100 %", "coût")]).precision, "Coût");
      assert.equal(jugementEnTuile([g(phrase, "100 %", "QUALITÉ")]).precision, "Qualité");
      assert.equal(jugementEnTuile([g(phrase, "100 %", "autre")]).precision, "Appréciation globale");
      assert.equal(jugementEnTuile([g(phrase, "100 %")]).precision, "Appréciation globale");
    });

    test("deux critères de qualité écrits en phrases s'additionnent : 70 % de qualité, 30 % de prix", () => {
      const phrase = (n: number) => `Définition et appréciation du critère : sous-critère ${n}, noté d'après le mémoire remis par le candidat`;
      assert.deepEqual(jugementEnTuile([g(phrase(1), "40 %", "qualité"), g(phrase(2), "30 %", "qualité"), g(phrase(3), "30 %", "prix")]), { valeur: "70 %", precision: "Qualité, puis Prix 30 %" });
    });

    test("sans poids aussi : « Non pondéré », avec les genres", () => {
      const phrase = "Définition et appréciation du critère";
      assert.deepEqual(jugementEnTuile([g(phrase, "", "prix"), g(phrase, "", "qualité")]), { valeur: "Non pondéré", precision: "Prix · Qualité" });
    });
  });

  test("un avis national : sa phrase est lue quand elle se lit sûrement", () => {
    assert.deepEqual(jugementEnTuile([c("Valeur technique : 40%\nPerformances en matière de protection de l'environnement : 10%\nPrix des prestations : 50%")]), {
      valeur: "50 %",
      precision: "Prix, puis Valeur technique 40 %, Environnement 10 %",
    });
  });

  test("un avis national qu'on ne sait pas lire : « À lire », jamais un nombre", () => {
    const aLire = { valeur: "À lire", precision: "Écrit en toutes lettres, plus bas" };
    assert.deepEqual(jugementEnTuile([c("Prix : 40%, Valeur technique de l'offre : 60% (20% Capacités, 20% Organisation, 20% Matériaux)")]), aLire);
    assert.deepEqual(jugementEnTuile([c("Prix sur 60 points\nTechnique sur 40 points décomposé comme suit : méthodologie sur 20 points")]), aLire);
    assert.deepEqual(jugementEnTuile([c("Prix - 50\nValeur technique - 50\nValeur technique - 50")]), aLire, "un texte court qui porte des chiffres n'est pas « non pondéré »");
    assert.deepEqual(jugementEnTuile([c("Offre économiquement la plus avantageuse appréciée selon des critères que l'acheteur détaille en plusieurs phrases")]), aLire);
  });

  test("un renvoi au règlement : rien — l'écran dit « Voir le règlement »", () => {
    const rien = { valeur: "", precision: "" };
    for (const renvoi of [
      "énoncé dans le Rc",
      "Critères énoncés dans les documents de la consultation",
      "Les critères sont énoncés uniquement dans les documents du marché.",
      "Voir article 6.5",
      "Se référer à l'article 4.5 du RC",
      "Voir site PLACE réf BIIL06-2026",
      "cf. RC",
      "Cf : RC",
      "cf. article 6.2 du dossier",
      "Mentionné dans le R.C",
      "pondération",
      "offre économiquement la plus avantageuse appréciée en fonction des critères énoncés dans le cahier des charges (règlement de la consultation, lettre d'invitation ou document descriptif)",
    ]) {
      assert.deepEqual(jugementEnTuile([c(renvoi)]), rien, renvoi);
    }
  });

  test("un texte chiffré qui cite le règlement n'est pas un renvoi : il pèse", () => {
    assert.equal(jugementEnTuile([c("Qualité technique : 60 points / Prix : 40 points (détail au règlement de la consultation)")]).valeur, "À lire");
  });

  test("des critères nommés sans poids : « Non pondéré », dans l'ordre de l'avis", () => {
    assert.deepEqual(jugementEnTuile([c("Prix des prestations"), c("Valeur technique de l'offre"), c("Délai d'exécution"), c("Esthétique")]), { valeur: "Non pondéré", precision: "Prix · Valeur technique · Délais" });
  });

  test("aucun critère : rien", () => {
    assert.deepEqual(jugementEnTuile([]), { valeur: "", precision: "" });
    assert.deepEqual(jugementEnTuile([c("  ")]), { valeur: "", precision: "" });
  });

  test("un critère pondéré à côté d'un critère qui ne l'est pas : seuls les poids comptent", () => {
    assert.deepEqual(jugementEnTuile([c("Prix", "60 %"), c("Offre économiquement la plus avantageuse")]), { valeur: "60 %", precision: "Prix" });
  });
});

const lotJuge = (titre: string, criteres: CritereDuDossier[]): Dossier["lots"][number] => ({ titre, description: "", montant: "", duree: "", lieu: "", criteres });

describe("le jugement du marché entier", () => {
  test("les critères du marché, quand il n'en a qu'un jeu", () => {
    assert.deepEqual(jugementDuDossier({ criteres: [c("Prix", "60 %"), c("Valeur technique", "40 %")], lots: [lotJuge("Lot 1", []), lotJuge("Lot 2", [])] }), { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" });
  });

  test("chaque lot jugé à sa façon : « Selon le lot » — jamais les critères du premier", () => {
    const t = jugementDuDossier({ criteres: [], lots: [lotJuge("Charpente", [c("Prix", "50 %"), c("Valeur technique", "50 %")]), lotJuge("Menuiseries", [c("Prix", "40 %"), c("Valeur technique", "60 %")])] });
    assert.deepEqual(t, { valeur: "Selon le lot", precision: "Les critères changent d'un lot à l'autre" });
  });

  test("mêmes poids, critères différents : c'est encore « Selon le lot »", () => {
    const t = jugementDuDossier({ criteres: [], lots: [lotJuge("Fourniture", [c("Prix", "50 %"), c("Valeur technique", "50 %")]), lotJuge("Pose", [c("Prix", "50 %"), c("Délais", "50 %")])] });
    assert.equal(t.valeur, "Selon le lot");
  });

  test("un lot qui n'écrit rien à côté d'un lot qui écrit : ses critères ne sont pas ceux du voisin", () => {
    assert.equal(jugementDuDossier({ criteres: [], lots: [lotJuge("Charpente", [c("Prix", "50 %"), c("Valeur technique", "50 %")]), lotJuge("Menuiseries", [])] }).valeur, "Selon le lot");
  });

  test("les mêmes critères recopiés dans chaque lot : ce sont ceux du marché", () => {
    const memes = () => [c("Prix", "50 %"), c("Valeur technique", "50 %")];
    assert.deepEqual(jugementDuDossier({ criteres: [], lots: [lotJuge("A", memes()), lotJuge("B", memes())] }), { valeur: "50 %", precision: "Prix, puis Valeur technique 50 %" });
  });

  test("des lots dont les critères ne diffèrent que par la phrase qui suit leur nom sont jugés de la même façon", () => {
    const du = (n: number): CritereDuDossier[] => [
      { nom: `Valeur technique : appréciée au regard du mémoire technique remis pour le lot ${n}`, poids: "6 points", detail: "", type: "qualité" },
      { nom: `Prix des prestations : d'après le bordereau du lot ${n}`, poids: "4 points", detail: "", type: "prix" },
    ];
    assert.deepEqual(jugementDuDossier({ criteres: [], lots: [lotJuge("Lot 1", du(1)), lotJuge("Lot 2", du(2)), lotJuge("Lot 3", du(3))] }), { valeur: "6 points", precision: "Valeur technique, puis Prix 4 points" });
  });

  test("rien d'écrit nulle part : rien", () => {
    assert.deepEqual(jugementDuDossier({ criteres: [], lots: [] }), { valeur: "", precision: "" });
    assert.deepEqual(jugementDuDossier({ criteres: [], lots: [lotJuge("A", []), lotJuge("B", [])] }), { valeur: "", precision: "" });
  });

  test("lu d'un vrai corps d'avis adapté : le formulaire écrit le poids avant le libellé", () => {
    const dossier = lireDossier({ MAPA: { initial: { criteres: { criterePondere: [{ criterePCT: "40", critere: "Valeur technique" }, { criterePCT: "60", critere: "Prix des prestations" }] } } } });
    assert.deepEqual(jugementDuDossier(dossier), { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" });
    // Le genre n'existe que dans un avis européen : ailleurs, le critère n'en porte pas — pas même vide.
    assert.ok(dossier.criteres.length === 2 && dossier.criteres.every((c) => !("type" in c)));
  });

  test("lu d'un corps d'avis européen : le genre du critère suit, et nomme celui qui n'a que sa définition", () => {
    const v = (texte: string, attributs: Record<string, string> = {}) => ({ ...attributs, "#text": texte });
    const critere = (type: string, description: string, pourcent: string) => ({
      "cbc:AwardingCriterionTypeCode": v(type, { "@listName": "award-criterion-type" }),
      "cbc:Description": v(description),
      "ext:UBLExtensions": { "ext:UBLExtension": { "ext:ExtensionContent": { "efext:EformsExtension": { "efac:AwardCriterionParameter": { "efbc:ParameterCode": v("per-exa", { "@listName": "number-weight" }), "efbc:ParameterNumeric": pourcent } } } } },
    });
    const corps = {
      EFORMS: {
        ContractNotice: {
          "cac:ProcurementProjectLot": {
            "cbc:ID": v("LOT-0001"),
            "cac:TenderingTerms": {
              "cac:AwardingTerms": {
                "cac:AwardingCriterion": {
                  "cac:SubordinateAwardingCriterion": [
                    critere("price", "Définition et appréciation du critère : noté selon la formule du règlement, sur la base du bordereau des prix", "30"),
                    critere("quality", "Définition et appréciation du critère : préconisations éditoriales, méthodologie de travail, qualité des maquettes", "70"),
                  ],
                },
              },
            },
            "cac:ProcurementProject": { "cbc:ID": "1", "cbc:Name": v("Magazine") },
          },
        },
      },
    };
    const dossier = lireDossier(corps);
    assert.deepEqual(dossier.criteres.map((c) => [c.type, c.poids]), [["prix", "30 %"], ["qualité", "70 %"]]);
    assert.deepEqual(jugementDuDossier(dossier), { valeur: "70 %", precision: "Qualité, puis Prix 30 %" });
  });
});

/* ─────────────────────────── L'acheteur ─────────────────────────── */

const lot = (l: Partial<LotAttribue> = {}): LotAttribue => ({ titre: "", issue: "attribue", titulaires: ["Entreprise Témoin"], montant: "10 000 €", offres: null, offresEnLigne: false, ...l });
const resultat = (id: string, objet: string, date: string, lots: LotAttribue[]): ResultatDeMarche => ({ id, objet, acheteur: "Commune d'Essai", date, url: `https://www.boamp.fr/pages/avis/?q=idweb:${id}`, lots, texte: "" });
const lus = (resultats: ResultatDeMarche[], total = resultats.length) => ({ total, resultats });

describe("les mots qui disent de quoi parle un marché", () => {
  test("sans accents, sans casse, sans les mots de liaison ni ceux de tout marché", () => {
    assert.deepEqual(motsQuiComptent("Marché de fourniture et de mise en œuvre d'un LOGICIEL de gestion des ressources humaines"), ["logiciel", "ressource", "humaine"]);
  });

  test("un pluriel et son singulier sont le même mot", () => {
    assert.deepEqual(motsQuiComptent("Logiciels métiers"), motsQuiComptent("logiciel métier"));
    assert.equal(proximite("Pose de menuiseries extérieures", "Menuiserie extérieure de la salle"), 2);
  });

  test("un mot n'est compté qu'une fois, et les mots de trois lettres ne comptent pas", () => {
    assert.deepEqual(motsQuiComptent("Voirie, voirie et voiries : rue du Bac"), ["voirie"]);
  });

  test("un mot de tout marché reste vide au pluriel comme au singulier", () => {
    assert.deepEqual(motsQuiComptent("Fournitures diverses et divers travaux pour les services de la commune"), []);
  });

  test("une ligature n'est pas un accent : « œuvre » reste un mot, et ne laisse pas « uvre »", () => {
    assert.deepEqual(motsQuiComptent("Maîtrise d'œuvre"), ["maitrise"], "« œuvre » est un mot de tout marché, pas « uvre »");
    assert.deepEqual(motsQuiComptent("Restauration d'une œuvre d'art"), ["restauration"]);
    assert.equal(proximite("Maîtrise d'œuvre de la médiathèque", "Maitrise d'oeuvre pour la mediatheque"), 2);
  });

  test("le geste n'est pas le sujet : rénover, remplacer, entretenir ne rapprochent pas deux marchés", () => {
    assert.deepEqual(motsQuiComptent("Rénovation, réhabilitation et extension de la médiathèque"), ["mediatheque"]);
    assert.deepEqual(motsQuiComptent("Acquisition, déploiement et maintenance d'un logiciel"), ["logiciel"]);
    assert.equal(proximite("Réhabilitation de la piscine", "Réhabilitation du gymnase"), 0);
  });

  test("un qualificatif passe-partout non plus : « la technique audiovisuelle » n'est pas une « assistance technique »", () => {
    assert.deepEqual(motsQuiComptent("La technique audiovisuelle"), ["audiovisuelle"]);
    assert.deepEqual(motsQuiComptent("Mission d'assistance technique générale"), []);
  });

  test("un nombre n'est pas un sujet : une année, un numéro de marché, un code postal", () => {
    assert.deepEqual(motsQuiComptent("2026-TRVX-4 Couverture du hangar 12 à Caen (14000)"), ["trvx", "couverture", "hangar", "caen"]);
  });

  test("les mots du nom de l'acheteur ne comptent pas : tous ses marchés les portent", () => {
    const duNom = new Set(motsQuiComptent("Communauté d'Agglomération Lisieux Normandie"));
    assert.deepEqual([...duNom], ["lisieux", "normandie"]);
    assert.deepEqual(motsQuiComptent("Infrastructure informatique de la Communauté d'agglomération Lisieux Normandie", duNom), ["infrastructure", "informatique"]);
    assert.equal(proximite("Carburants pour Lisieux Normandie", "Informatique pour Lisieux Normandie"), 2);
    assert.equal(proximite("Carburants pour Lisieux Normandie", "Informatique pour Lisieux Normandie", duNom), 0);
  });

  test("la proximité : le nombre de mots en commun — nulle sans rien de commun", () => {
    assert.equal(proximite("Couverture de l'ancienne mairie", "Couverture de la mairie annexe"), 2);
    assert.equal(proximite("Entretien des espaces verts", "Fourniture de repas"), 0);
    assert.equal(proximite("", "Entretien des espaces verts"), 0);
  });
});

describe("la question posée au BOAMP pour le marché voisin : le même acheteur, le même métier", () => {
  const DEPUIS = "2023-10-13";

  test("les résultats de l'acheteur, restreints aux métiers de l'avis", () => {
    const clause = clauseDesVoisinsDe("Saint-Lô Agglo", [186, 163], DEPUIS);
    assert.equal(clause, `${clauseDesAttributionsDe("Saint-Lô Agglo", DEPUIS)} and descripteur_code in ("186", "163")`);
    assert.match(clause, /^nature="ATTRIBUTION" and nomacheteur in \(/);
  });

  test("un métier n'est demandé qu'une fois, et seul un code de métier passe", () => {
    assert.match(clauseDesVoisinsDe("Commune d'Essai", [186, 186, 0, -3, 1.5, Number.NaN, 57], DEPUIS), /descripteur_code in \("186", "57"\)$/);
  });

  test("sans métier, sans nom ou sans date : pas de question — jamais « tous les marchés de l'acheteur »", () => {
    assert.equal(clauseDesVoisinsDe("Commune d'Essai", [], DEPUIS), "");
    assert.equal(clauseDesVoisinsDe("Commune d'Essai", [0, Number.NaN], DEPUIS), "");
    assert.equal(clauseDesVoisinsDe("  ", [186], DEPUIS), "");
    assert.equal(clauseDesVoisinsDe("Commune d'Essai", [186], "hier"), "");
  });

  describe("la lecture", () => {
    const json = (corps: unknown) => new Response(JSON.stringify(corps), { status: 200, headers: { "Content-Type": "application/json" } });
    const fetchDOrigine = globalThis.fetch;
    let appels: URL[] = [];
    before(() => {
      globalThis.fetch = (async (adresse: string | URL | Request) => {
        appels.push(new URL(String(adresse)));
        return json({ total_count: 7, results: [{ idweb: "26-1", objet: "Logiciel de billetterie", nomacheteur: "Saint-Lô Agglo", dateparution: "2026-07-26", donnees: "{}" }] });
      }) as typeof fetch;
    });
    after(() => {
      globalThis.fetch = fetchDOrigine;
    });
    beforeEach(() => {
      appels = [];
      oublierLesAnnonces();
    });

    test("un seul appel : vingt résultats au plus, les plus récents, depuis trois ans", async () => {
      const r = await attributionsDuMetierDe("Saint-Lô Agglo", [186], new Date("2026-10-13T08:00:00Z"));
      assert.equal(appels.length, 1);
      assert.equal(appels[0].searchParams.get("limit"), "20");
      assert.equal(appels[0].searchParams.get("order_by"), "dateparution desc, idweb desc");
      assert.equal(appels[0].searchParams.get("where"), clauseDesVoisinsDe("Saint-Lô Agglo", [186], "2023-10-13"));
      assert.deepEqual([r.total, r.resultats.map((x) => x.id), r.depuis], [7, ["26-1"], "2023-10-13"]);
    });

    test("un avis sans métier : rien n'est demandé au portail", async () => {
      const r = await attributionsDuMetierDe("Saint-Lô Agglo", [], new Date("2026-10-13T08:00:00Z"));
      assert.equal(appels.length, 0);
      assert.deepEqual([r.total, r.resultats], [0, []]);
    });

    test("jamais gardé : la même question repart au portail", async () => {
      await attributionsDuMetierDe("Saint-Lô Agglo", [186], new Date("2026-10-13T08:00:00Z"));
      await attributionsDuMetierDe("Saint-Lô Agglo", [186], new Date("2026-10-13T08:00:01Z"));
      assert.equal(appels.length, 2);
    });
  });
});

describe("ce que les marchés attribués par l'acheteur disent de lui", () => {
  const OBJET = "Remplacement des menuiseries extérieures de l'école des Trois Vallons";
  const MARCHE = { objet: OBJET, acheteur: "Commune d'Essai", parution: "2026-10-01" };
  const voisinDe = (marche: typeof MARCHE, ...duMetier: ResultatDeMarche[]) => syntheseDeLAcheteur(marche, lus([]), lus(duMetier)).voisin;

  test("combien d'offres il reçoit d'habitude : la médiane, et sur combien de lots", () => {
    const s = syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: 2 }), lot({ offres: 9 }), lot({ offres: 4 })])], 3), null);
    assert.deepEqual(s.offres, { mediane: 4, sur: 3 });
  });

  test("un nombre pair de lots : le milieu des deux du milieu, arrondi", () => {
    assert.deepEqual(syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: 2 }), lot({ offres: 5 })])]), null).offres, { mediane: 4, sur: 2 });
    assert.deepEqual(syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: 1 }), lot({ offres: 3 }), lot({ offres: 5 }), lot({ offres: 40 })])]), null).offres, { mediane: 4, sur: 4 });
  });

  test("un lot qui ne dit pas ses offres, ou en dit zéro, ne compte pas — et sans aucun, rien", () => {
    assert.deepEqual(syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: null }), lot({ offres: 0 }), lot({ offres: 6 })])]), null).offres, { mediane: 6, sur: 1 });
    assert.equal(syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: null })])]), null).offres, null);
  });

  test("le total est celui du BOAMP — jamais moins que ce qu'on a lu", () => {
    const r = [resultat("26-1", "Voirie", "2026-03-01", [lot()]), resultat("26-2", "Éclairage", "2026-02-01", [lot()])];
    const s = syntheseDeLAcheteur(MARCHE, lus(r, 33), null);
    assert.deepEqual([s.total, s.lus], [33, 2]);
    assert.equal(syntheseDeLAcheteur(MARCHE, lus(r, 0), null).total, 2);
  });

  test("ses marchés du même métier : combien, et les offres qu'ils ont reçues — à part des autres", () => {
    const tous = lus([resultat("26-1", "Voirie", "2026-03-01", [lot({ offres: 2 }), lot({ offres: 2 }), lot({ offres: 3 })])], 40);
    const duMetier = lus([resultat("26-2", "Menuiseries du gymnase", "2026-02-01", [lot({ offres: 7 }), lot({ offres: 9 })])], 12);
    const s = syntheseDeLAcheteur(MARCHE, tous, duMetier);
    assert.deepEqual(s.duMetier, { total: 12, offres: { mediane: 8, sur: 2 } });
    assert.deepEqual(s.offres, { mediane: 2, sur: 3 });
    assert.deepEqual(syntheseDeLAcheteur(MARCHE, tous, lus([], 0)).duMetier, { total: 0, offres: null });
    assert.equal(syntheseDeLAcheteur(MARCHE, tous, lus([resultat("26-2", "Menuiseries", "2026-02-01", [lot()])], 0)).duMetier?.total, 1, "jamais moins que ce qu'on a lu");
  });

  test("le BOAMP muet sur le même métier : ni compte ni voisin — le reste tient", () => {
    const s = syntheseDeLAcheteur(MARCHE, lus([resultat("26-1", "Remplacement des menuiseries extérieures du gymnase", "2026-03-01", [lot({ offres: 5 })])]), null);
    assert.deepEqual([s.duMetier, s.voisin, s.offres], [null, null, { mediane: 5, sur: 1 }]);
  });

  test("⚠️  le voisin ne se cherche QUE parmi les marchés du même métier : un objet jumeau d'un autre métier n'en est pas un", () => {
    const jumeau = resultat("26-1", OBJET, "2026-03-01", [lot({ montant: "58 400 €" })]);
    assert.equal(syntheseDeLAcheteur(MARCHE, lus([jumeau]), lus([])).voisin, null);
    assert.equal(syntheseDeLAcheteur(MARCHE, lus([]), lus([jumeau])).voisin?.montant, "58 400 €");
  });

  test("le marché voisin : du même métier, avec un prix et un titulaire", () => {
    const v = voisinDe(
      MARCHE,
      resultat("26-1", "Entretien des espaces verts communaux", "2026-06-01", [lot({ montant: "41 280 €", offres: 5 })]),
      resultat("26-2", "Remplacement des menuiseries extérieures de la salle polyvalente", "2025-12-11", [lot({ titre: "Marché n° 2025-031", montant: "58 400 €", titulaires: ["MENUISERIE DES DEUX MARÉES, 4 rue de l'Atelier, 61000 Bourg-Témoin"], offres: 4 })]),
    );
    assert.deepEqual(v, { objet: "Remplacement des menuiseries extérieures de la salle polyvalente", lot: "", date: "2025-12-11", montant: "58 400 €", titulaire: "MENUISERIE DES DEUX MARÉES", offres: 4, url: "https://www.boamp.fr/pages/avis/?q=idweb:26-2" });
  });

  describe("le MOT PRINCIPAL de l'un est dans l'autre — relevé sur de vrais avis", () => {
    test("le mot principal du candidat est dans l'avis : deux logiciels", () => {
      const marche = { objet: "Acquisition, déploiement, maintenance et hébergement d'un logiciel de billetterie et de caisse", acheteur: "Agglo d'Essai", parution: "2026-10-01" };
      assert.notEqual(voisinDe(marche, resultat("26-1", "Fourniture, déploiement et maintenance d'un logiciel de redevance incitative", "2026-07-26", [lot({ montant: "176 158,92 €", offres: 8 })])), null);
    });

    test("le mot principal de l'avis est dans le candidat : deux mises en accessibilité", () => {
      const marche = { objet: "Travaux de mise en accessibilité de 16 bâtiments communaux", acheteur: "Mairie d'Essai", parution: "2026-10-01" };
      assert.notEqual(voisinDe(marche, resultat("25-1", "Mise en conformité de l'accessibilité handicapé des ERP de la commune", "2025-11-19", [lot({ montant: "7 412 €" })])), null);
    });

    test("un mot partagé plus loin ne suffit pas : un magazine « d'information » n'est pas voisin d'un système « d'information »", () => {
      const marche = { objet: "Conception, réalisation du magazine d'information du Département", acheteur: "Conseil départemental d'Essai", parution: "2026-10-01" };
      assert.equal(voisinDe(marche, resultat("25-1", "Maintien en condition opérationnelle du système d'information des 57 collèges", "2025-11-28", [lot({ montant: "3 200 000 € au plus" })])), null);
    });

    test("le même bâtiment n'est pas le même achat : ses salles de danse, et son désamiantage", () => {
      const marche = { objet: "Réhabilitation et création de 3 salles de danse - Ancien centre de tri postal - avenue Léon Blum", acheteur: "Ville d'Essai", parution: "2026-10-01" };
      assert.equal(voisinDe(marche, resultat("25-1", "ANCIEN CENTRE DE TRI POSTE BLUM - AVENUE LEON BLUM Travaux de désamiantage et de curage", "2025-08-19", [lot({ montant: "279 490 €", offres: 12 })])), null);
    });

    test("le même domaine n'est pas le même achat : une canalisation à réhabiliter, un service à exploiter", () => {
      const marche = { objet: "Réhabilitation de la canalisation d'assainissement gravitaire, rue Jacques Simon", acheteur: "Syndicat d'Essai", parution: "2026-10-01" };
      assert.equal(voisinDe(marche, resultat("25-1", "Marché d'exploitation du service d'assainissement collectif", "2025-12-21", [lot({ montant: "402 357 €", offres: 3 })])), null);
    });

    test("un qualificatif ne fait pas un mot principal : la technique audiovisuelle, et une assistance technique", () => {
      const marche = { objet: "LOT 3 - LA TECHNIQUE AUDIOVISUELLE - MISE EN OEUVRE DES FINALES RÉGIONALES", acheteur: "Région d'Essai", parution: "2026-10-01" };
      assert.equal(voisinDe(marche, resultat("26-1", "ACCORD-CADRE D'ASSISTANCE TECHNIQUE POUR DES TRAVAUX DONT LES MONTANTS SONT INFERIEURS", "2026-01-21", [lot({ montant: "3 500 000 €" })])), null);
    });

    test("le nom de l'acheteur n'est jamais le mot principal : sans cela tous ses marchés seraient voisins", () => {
      const marche = { objet: "Lisieux Normandie : infrastructure informatique et télécommunications", acheteur: "Lisieux Normandie Agglomération", parution: "2026-10-01" };
      assert.equal(voisinDe(marche, resultat("26-1", "Lisieux Normandie : fourniture et livraison de carburants", "2026-02-26", [lot({ montant: "520 000 €", offres: 4 })])), null);
      assert.notEqual(voisinDe({ ...marche, acheteur: "Agglo d'Essai" }, resultat("26-1", "Lisieux Normandie : fourniture et livraison de carburants", "2026-02-26", [lot({ montant: "520 000 €" })])), null, "sans le nom, ces deux objets se touchaient");
    });

    test("…et il est retiré des DEUX objets : c'est ce qui laisse voir leur vrai mot principal", () => {
      const acheteur = "Lisieux Normandie Agglomération";
      // Dans l'avis : « Lisieux Normandie - logiciel… » parle d'un logiciel.
      assert.notEqual(voisinDe({ objet: "Lisieux Normandie - logiciel de billetterie", acheteur, parution: "2026-10-01" }, resultat("26-1", "Hébergement d'un logiciel de paie", "2026-02-26", [lot()])), null);
      // Dans le candidat aussi.
      assert.notEqual(voisinDe({ objet: "Hébergement et maintenance d'un logiciel de billetterie", acheteur, parution: "2026-10-01" }, resultat("26-1", "Lisieux Normandie - logiciel de gestion des déchets", "2026-02-26", [lot()])), null);
    });

    test("un objet sans un mot de sujet n'a pas de voisin", () => {
      assert.equal(voisinDe({ objet: "Travaux divers", acheteur: "Commune d'Essai", parution: "2026-10-01" }, resultat("26-1", "Travaux divers", "2026-01-01", [lot()])), null);
    });
  });

  test("attribué AVANT la parution de l'avis : le résultat de ce marché-ci n'est pas son propre voisin", () => {
    const leSien = resultat("26-9", OBJET, "2026-12-20", [lot({ montant: "1 €" })]);
    const leJourMeme = resultat("26-8", OBJET, "2026-10-01", [lot({ montant: "2 €" })]);
    const laVeille = resultat("26-7", OBJET, "2026-09-30", [lot({ montant: "3 €" })]);
    assert.equal(voisinDe(MARCHE, leSien), null);
    assert.equal(voisinDe(MARCHE, leJourMeme), null);
    assert.equal(voisinDe(MARCHE, leSien, leJourMeme, laVeille)?.montant, "3 €");
    // Un avis dont le jour de parution manque ne perd pas ses voisins pour autant.
    assert.equal(voisinDe({ ...MARCHE, parution: "" }, leSien)?.montant, "1 €");
  });

  test("sans prix, sans titulaire, ou « sans suite » : pas un voisin", () => {
    const de = (l: LotAttribue) => voisinDe(MARCHE, resultat("26-1", "Remplacement des menuiseries extérieures du gymnase", "2026-01-01", [l]));
    assert.equal(de(lot({ montant: "" })), null);
    assert.equal(de(lot({ titulaires: [] })), null);
    assert.equal(de(lot({ issue: "sans-suite" })), null);
    assert.notEqual(de(lot()), null);
  });

  test("le plus de mots en commun l'emporte ; à égalité, le plus récent", () => {
    const proche = resultat("24-1", "Remplacement des menuiseries extérieures de l'école maternelle", "2024-01-01", [lot({ montant: "1 €" })]);
    const moinsProche = resultat("26-2", "Remplacement des menuiseries de la mairie", "2026-09-01", [lot({ montant: "2 €" })]);
    assert.equal(voisinDe(MARCHE, moinsProche, proche)?.montant, "1 €");
    assert.equal(voisinDe(MARCHE, proche, moinsProche)?.montant, "1 €");

    const ancien = resultat("24-9", "Remplacement des menuiseries de la crèche", "2024-05-01", [lot({ montant: "3 €" })]);
    const recent = resultat("26-9", "Remplacement des menuiseries du gymnase", "2026-05-01", [lot({ montant: "4 €" })]);
    assert.equal(voisinDe(MARCHE, ancien, recent)?.montant, "4 €");
    assert.equal(voisinDe(MARCHE, recent, ancien)?.montant, "4 €");
  });

  test("un marché alloti : seul un lot dont le titre parle de l'objet, et il est nommé", () => {
    const ecole = resultat("26-80412", "Extension de l'école élémentaire Jules-Exemple", "2026-06-18", [
      lot({ titre: "Charpente et couverture", montant: "212 400 €", titulaires: ["Charpentes de l'Orne"], offres: 4 }),
      lot({ titre: "Menuiseries extérieures", montant: "88 750 €", titulaires: ["Menuiserie des Deux Marées"], offres: 2 }),
      lot({ titre: "Peinture", montant: "64 300 €", titulaires: ["Peintures du Bocage"], offres: 6 }),
    ]);
    assert.deepEqual(voisinDe(MARCHE, ecole), {
      objet: "Extension de l'école élémentaire Jules-Exemple",
      lot: "Menuiseries extérieures",
      date: "2026-06-18",
      montant: "88 750 €",
      titulaire: "Menuiserie des Deux Marées",
      offres: 2,
      url: "https://www.boamp.fr/pages/avis/?q=idweb:26-80412",
    });
  });

  test("d'un marché alloti, c'est le TITRE DU LOT qui dit ce qu'on achète — relevé : un abonnement vidéo, lot d'un marché de « ressources numériques »", () => {
    const marche = { objet: "Abonnement à une plateforme d'hébergement de vidéos", acheteur: "Département d'Essai", parution: "2026-10-01" };
    const bibliotheque = resultat("26-3", "Fourniture de ressources numériques pour la bibliothèque", "2026-02-01", [
      lot({ titre: "Lot 1 : Presse en ligne", montant: "90 000 €" }),
      lot({ titre: "Lot 3 : Abonnement à un service de vidéo", montant: "566 400 € au plus", offres: 2 }),
    ]);
    assert.deepEqual([voisinDe(marche, bibliotheque)?.lot, voisinDe(marche, bibliotheque)?.montant], ["Lot 3 : Abonnement à un service de vidéo", "566 400 € au plus"]);
  });

  test("le titre du lot compte dans le classement : le lot qui dit le plus de l'objet l'emporte sur un marché plus récent", () => {
    const ancien = resultat("24-1", "Travaux à l'école", "2024-03-01", [lot({ titre: "Menuiseries extérieures", montant: "1 €" }), lot({ titre: "Peinture", montant: "9 €" })]);
    const recent = resultat("26-1", "Menuiseries de l'école", "2026-03-01", [lot({ titre: "Menuiseries", montant: "2 €" }), lot({ titre: "Peinture", montant: "9 €" })]);
    assert.equal(voisinDe(MARCHE, recent, ancien)?.montant, "1 €");
    assert.equal(voisinDe(MARCHE, ancien, recent)?.montant, "1 €");
  });

  test("un marché alloti dont aucun lot ne parle de l'objet n'est pas un voisin : le prix de sa charpente tromperait", () => {
    const mairie = resultat("26-5", "Remplacement des menuiseries extérieures et réfection de la mairie", "2026-06-18", [lot({ titre: "Charpente et couverture", montant: "212 400 €" }), lot({ titre: "Peinture", montant: "64 300 €" })]);
    assert.equal(voisinDe(MARCHE, mairie), null);
  });

  test("le titre du lot doit parler SURTOUT de l'objet : la « distribution du magazine » n'est pas sa conception", () => {
    const marche = { objet: "Conception et réalisation du magazine du Département (relance du lot 1)", acheteur: "Conseil départemental d'Essai", parution: "2026-10-01" };
    const precedent = resultat("25-3", "Conception, impression et distribution du magazine du Département", "2025-06-01", [
      lot({ titre: "Lot 02 : Impression du magazine", montant: "310 000 €" }),
      lot({ titre: "Lot 03 : Distribution du magazine", montant: "490 022 € au plus", offres: 1 }),
    ]);
    assert.equal(voisinDe(marche, precedent), null);
    // Le lot qui dit la même chose que l'avis, lui, est un voisin.
    const avecLeSien = resultat("25-3", precedent.objet, "2025-06-01", [...precedent.lots, lot({ titre: "Lot 01 : Magazine", montant: "120 000 €" })]);
    assert.equal(voisinDe(marche, avecLeSien)?.lot, "Lot 01 : Magazine");
  });

  test("dans un même marché, à égalité, le premier lot de l'avis", () => {
    const deux = resultat("26-6", "Travaux à l'école", "2026-06-18", [lot({ titre: "Menuiseries extérieures", montant: "1 €" }), lot({ titre: "Menuiseries extérieures", montant: "2 €" })]);
    assert.equal(voisinDe(MARCHE, deux)?.montant, "1 €");
  });

  test("le titulaire : le mandataire, sans l'adresse qu'un avis national écrit à la suite", () => {
    const r = resultat("26-7", "Remplacement des menuiseries extérieures du gymnase", "2026-01-01", [lot({ titulaires: ["  Atelier Bois Témoin , 3 rue du Port, 14000 Caen", "Cotraitant SARL"] })]);
    assert.equal(voisinDe(MARCHE, r)?.titulaire, "Atelier Bois Témoin");
  });

  test("aucun résultat : ni habitude ni voisin, zéro marché", () => {
    assert.deepEqual(syntheseDeLAcheteur(MARCHE, lus([]), lus([])), { total: 0, lus: 0, offres: null, duMetier: { total: 0, offres: null }, voisin: null });
  });
});

describe("contre combien d'offres, en une tuile", () => {
  const s = (p: Partial<SyntheseDeLAcheteur>): SyntheseDeLAcheteur => ({ total: 10, lus: 10, offres: null, duMetier: null, voisin: null, ...p });
  const voisin = (offres: number | null) => ({ objet: "Voisin", lot: "", date: "2026-01-01", montant: "1 €", titulaire: "T", offres, url: "https://www.boamp.fr/" });
  const metier = (mediane: number, sur: number) => ({ total: 9, offres: { mediane, sur } });

  test("d'abord ce qu'il reçoit d'habitude pour CE métier : trois lots au moins", () => {
    assert.equal(LOTS_POUR_UNE_HABITUDE, 3);
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: metier(5, 3), voisin: voisin(8), offres: { mediane: 2, sur: 12 } })), { valeur: "5 offres", precision: "d'habitude chez lui, dans ce métier" });
  });

  test("puis le marché voisin : un seul marché, mais du même genre d'achat", () => {
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: metier(8, 2), voisin: voisin(8), offres: { mediane: 3, sur: 12 } })), { valeur: "8 offres", precision: "sur un marché voisin" });
    assert.deepEqual(concurrenceEnTuile(s({ voisin: voisin(1) })), { valeur: "1 offre", precision: "sur un marché voisin" });
  });

  test("puis son habitude, tous achats confondus — un voisin qui ne dit pas ses offres ne dit rien", () => {
    assert.deepEqual(concurrenceEnTuile(s({ voisin: voisin(null), offres: { mediane: 3, sur: 12 } })), { valeur: "3 offres", precision: "d'habitude chez cet acheteur" });
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: { total: 4, offres: null }, offres: { mediane: 3, sur: 3 } })), { valeur: "3 offres", precision: "d'habitude chez cet acheteur" });
    // Une habitude de douze lots l'emporte sur deux lots du même métier.
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: metier(9, 2), offres: { mediane: 3, sur: 12 } })), { valeur: "3 offres", precision: "d'habitude chez cet acheteur" });
  });

  test("« d'habitude » ne se dit pas sur un ou deux lots : la tuile dit sur combien elle compte", () => {
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: metier(4, 2), offres: { mediane: 3, sur: 2 } })), { valeur: "4 offres", precision: "sur 2 lots du même métier" });
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: metier(1, 1) })), { valeur: "1 offre", precision: "sur 1 lot du même métier" });
    assert.deepEqual(concurrenceEnTuile(s({ offres: { mediane: 5, sur: 2 } })), { valeur: "5 offres", precision: "sur 2 lots attribués" });
    assert.deepEqual(concurrenceEnTuile(s({ offres: { mediane: 1, sur: 1 } })), { valeur: "1 offre", precision: "sur 1 lot attribué" });
  });

  test("rien ne le dit : rien — l'écran écrit « Inconnue », jamais un nombre", () => {
    const rien = { valeur: "", precision: "" };
    assert.deepEqual(concurrenceEnTuile(s({})), rien);
    assert.deepEqual(concurrenceEnTuile(s({ duMetier: { total: 0, offres: null }, voisin: voisin(null) })), rien);
    assert.deepEqual(concurrenceEnTuile(null), rien);
    assert.deepEqual(concurrenceEnTuile(undefined), rien);
  });
});

/* ─────────────────────────── L'ouverture et le branchement ─────────────────────────── */

describe("à qui le tableau de bord est ouvert", () => {
  const MOI = "11111111-1111-4111-8111-111111111111";
  const AUTRE = "22222222-2222-4222-8222-222222222222";
  const avant = { marches: process.env.MARCHES_PUBLICS_ESPACES, tableau: process.env.MARCHES_TABLEAU_ESPACES };
  const regler = (marches: string | undefined, tableau: string | undefined) => {
    for (const [cle, v] of [["MARCHES_PUBLICS_ESPACES", marches], ["MARCHES_TABLEAU_ESPACES", tableau]] as const) {
      if (v === undefined) delete process.env[cle];
      else process.env[cle] = v;
    }
  };
  afterEach(() => regler(avant.marches, avant.tableau));

  test("fermé à tous tant que son réglage est vide — même là où les marchés sont ouverts", () => {
    regler("*", undefined);
    assert.equal(tableauOuvertA(MOI), false);
    regler("*", "");
    assert.equal(tableauOuvertA(MOI), false);
  });

  test("ouvert à l'espace nommé, pas à son voisin", () => {
    regler("*", MOI);
    assert.equal(tableauOuvertA(MOI), true);
    assert.equal(tableauOuvertA(AUTRE), false);
  });

  test("ouvert à tous par « * »", () => {
    regler("*", "*");
    assert.equal(tableauOuvertA(AUTRE), true);
  });

  test("jamais sans les marchés publics : les deux réglages se cumulent", () => {
    regler("", "*");
    assert.equal(tableauOuvertA(MOI), false);
    regler(AUTRE, "*");
    assert.equal(tableauOuvertA(MOI), false);
    assert.equal(tableauOuvertA(AUTRE), true);
  });

  test("le réglage est transmis au conteneur, et documenté fermé", () => {
    assert.match(source("../docker-compose.prod.yml"), /^\s+MARCHES_TABLEAU_ESPACES: \$\{MARCHES_TABLEAU_ESPACES:-\}$/m);
    assert.match(source("../docker-compose.yml"), /^\s+MARCHES_TABLEAU_ESPACES: \$\{MARCHES_TABLEAU_ESPACES:-\}$/m);
    assert.match(source("../.env.example"), /^MARCHES_TABLEAU_ESPACES=$/m);
    const notice = source("../ops/MARCHES-PUBLICS.md");
    assert.match(notice, /^## Le tableau de bord d'un marché$/m);
    assert.match(notice, /^### Ouvrir le tableau de bord\n\nRéglage `MARCHES_TABLEAU_ESPACES`/m);
    assert.match(source("../README.md"), /`MARCHES_TABLEAU_ESPACES`/);
  });
});

describe("le branchement du tableau de bord", () => {
  const page = sansCommentaires(source("src/components/crm/marches/dossier-du-marche.tsx"));
  const ecran = sansCommentaires(source("src/components/crm/marches/tableau-de-bord.tsx"));

  test("c'est le SERVEUR qui dit si l'espace a le tableau de bord", () => {
    const route = sansCommentaires(source("src/app/api/crm/marches/avis/[id]/route.ts"));
    assert.match(route, /tableau: tableauOuvertA\(tenantId\),/);
    assert.match(page, /const tableau = donnees\?\.tableau === true;/);
  });

  test("fermé : la page d'avant, entière — ni lecture de l'acheteur, ni compte des relances", () => {
    assert.match(page, /useAcheteurDuMarche\(id, tableau\)/);
    assert.match(page, /tableau=\{tableau \? \{ acheteur, gagnants: gagnants\.etat, surGagnants: gagnants\.demander, avancement: .+ \} : undefined\}/);
    assert.match(page, /acheteur=\{tableau \? <VueDeLAcheteur etat=\{acheteur\} surRecharger=\{relireLAcheteur\} \/> : <AcheteurDuMarche id=\{id\} \/>\}/);
    assert.match(page, /surChange=\{tableau \? surRelances : undefined\}/);
    // La page d'avant garde ses trois tuiles et ses gestes : elle est dans l'AUTRE branche, et les volets viennent après les deux.
    const haut = page.slice(page.indexOf("{tableau ? ("));
    dansLOrdre(haut, "{tableau ? (", "<EnTeteDuTableau", "<TuilesDuTableau", "<CarteDeLAssistant", "<CarteDeLAcheteur", 'label="Lots"', "Les étapes de la réponse");
    assert.match(haut, /<CarteDeLAcheteur [^\n]+\/>\n\s+<\/>\n\s+\) : \(\n\s+<>/);
  });

  test("l'acheteur n'est lu qu'une fois pour la page : son volet reprend la lecture des tuiles", () => {
    const acheteur = sansCommentaires(source("src/components/crm/marches/acheteur-du-marche.tsx"));
    assert.match(acheteur, /useEffect\(\(\) => \{\s+if \(!actif\) return;\s+void charger\(\);\s+\}, \[actif, charger\]\);/);
    assert.equal(page.match(/useAcheteurDuMarche\(/g)?.length, 1);
  });

  test("la synthèse est comptée au serveur, d'après l'AVIS relu au BOAMP — rien n'y vient du navigateur", () => {
    const route = sansCommentaires(source("src/app/api/crm/marches/avis/[id]/acheteur/route.ts"));
    assert.match(route, /const synthese = attributions \? syntheseDeLAcheteur\(\{ objet: entiere\.annonce\.objet, acheteur, parution: entiere\.annonce\.parution \}, attributions, duMetier\) : null;/);
    assert.match(route, /return NextResponse\.json\(\{ acheteur, sirenLu: Boolean\(siren\), fiche, attributions, synthese \}\);/);
    assert.match(route, /attributionsDuMetierDe\(acheteur, entiere\.annonce\.descripteurs\.map\(\(d\) => d\.code\), maintenant\)/);
    assert.doesNotMatch(route, /searchParams|request\.json\(\)/);
  });

  test("la question de plus au BOAMP n'est posée que là où le tableau de bord est ouvert : les autres espaces gardent leur réponse", () => {
    const route = sansCommentaires(source("src/app/api/crm/marches/avis/[id]/acheteur/route.ts"));
    dansLOrdre(
      route,
      "const tableau = tableauOuvertA(tenantId);",
      "tableau ? ouMuet(attributionsDuMetierDe(acheteur, entiere.annonce.descripteurs.map((d) => d.code), maintenant)) : Promise.resolve(null),",
      "if (!tableau) return NextResponse.json({ acheteur, sirenLu: Boolean(siren), fiche, attributions });",
      "const synthese = ",
    );
    // Le BOAMP muet sur une des deux questions n'emporte pas l'autre.
    assert.match(route, /ouMuet\(attributionsDe\(acheteur, maintenant\)\)/);
    assert.match(route, /if \(err instanceof BoampIndisponible\) return null;\s+throw err;/);
  });

  test("« qui gagne » n'est lu que si la personne le demande : soixante résultats pour quatre noms", () => {
    assert.equal(ecran.match(/\/api\/crm\/marches\/gagnants/g)?.length, 1);
    dansLOrdre(ecran, "const demander = useCallback(() => {", 'fetch("/api/crm/marches/gagnants"', "}, []);", "return { etat, demander };");
    assert.match(ecran, /useState<PhaseDesGagnantsCourts>\(\{ phase: "repos" \}\)/);
    assert.match(page, /const gagnants = useGagnantsDuMetier\(\);/);
    assert.match(ecran, /gagnants\.phase === "repos" \? \(\s+<Button variant="ghost" icon=\{Trophy\} onClick=\{surGagnants\}>/);
    assert.match(ecran, /const GAGNANTS_MONTRES = 4;/);
    // Ni l'écran ni la page ne la lancent d'eux-mêmes : elle n'est que TRANSMISE au bouton.
    assert.equal(ecran.match(/\bdemander\(/g), null);
    assert.deepEqual(page.match(/\bdemander\b/g), ["demander"]);
  });

  test("l'avancement vient des relances de l'affaire, sans les relire — et jamais de celles d'une autre affaire", () => {
    const panneau = sansCommentaires(source("src/components/crm/panneaux.tsx"));
    assert.match(panneau, /useEffect\(\(\) => \{\s+if \(relances\) surChange\?\.\(relances\);\s+\}, \[relances, surChange\]\);/);
    assert.match(page, /if \(affaire\) setAvancee\(\{ affaire, a: avancement\(relances, jourDeParis\(new Date\(\)\)\) \}\);/);
    assert.match(page, /avancement: avancee && avancee\.affaire === affaire \? avancee\.a : null/);
    assert.match(page, /avancement=\{suivie \? tableau\.avancement : null\}/);
  });

  test("un refus se dit là où le geste a été fait", () => {
    assert.match(page, /refus=\{refusDeLAssistant \? undefined : carte\.refus\}/);
    assert.match(page, /<CarteDeLAssistant carte=\{carte\} refus=\{refusDeLAssistant \? carte\.refus : undefined\}/);
    assert.match(page, /surResumer=\{depuis\(true, surResumer\)\}/);
    for (const geste of ["surSuivre", "surEcarter", "surRetablir"]) assert.match(page, new RegExp(`${geste}=\\{depuis\\(false, ${geste}\\)\\}`));
  });

  test("une carte amène à son volet : il s'ouvre, reste monté — un brouillon payé ne se perd pas — et la page y descend", () => {
    const amener = page.slice(page.indexOf("const amener = "), page.indexOf("const [refusDeLAssistant"));
    dansLOrdre(amener, 'if (cle === "acheteur") setAcheteurVu(true);', 'if (cle === "ecrire") setEcrireVu(true);', "setOuvert(cle);", "document.getElementById(`volet-${cle}`)?.scrollIntoView(");
    assert.match(amener, /behavior: mouvementReduit\(\) \? "auto" : "smooth"/);
    assert.match(page, /surEcrire=\{courrier \? amener\("ecrire"\) : undefined\}/);
    assert.match(page, /surDetail=\{amener\("acheteur"\)\}/);
    // Les deux volets portent l'ancre que la carte vise.
    assert.match(page, /id=\{ancre \? `volet-\$\{ancre\}` : undefined\}/);
    assert.match(page, /<Volet\s+ancre="ecrire"/);
    assert.match(page, /<Volet\s+ancre="acheteur"/);
  });

  test("le bandeau du haut dit déjà ce qui a changé : l'en-tête ne le répète pas", () => {
    assert.match(page, /dejaDit=\{changements\.length > 0\}/);
    assert.match(ecran, /const marques = dejaDit \? \[\] : marquesDeLAnnonce\(a\);/);
  });

  test("les tuiles ne donnent jamais un nombre qu'on n'a pas lu", () => {
    assert.match(ecran, /value=\{montant\.valeur \|\| "Non écrit"\}/);
    assert.match(ecran, /value=\{d\.duree \|\| "Non écrite"\}/);
    assert.match(ecran, /value=\{jugement\.valeur \|\| "Non écrit"\}/);
    assert.match(ecran, /: \{ valeur: "Inconnue", sous: sansReponse \? "le BOAMP n'a pas répondu" : "aucun résultat ne la dit" \}/);
    // Le prix d'un autre marché porte son nom.
    assert.match(ecran, /synthese\?\.voisin \? `voisin : \$\{synthese\.voisin\.montant\}`/);
    // La carte dit combien de ses marchés sont du même métier — et, quand le BOAMP s'est tu là-dessus, ne dit pas « aucun ».
    assert.match(ecran, /\{synthese\.duMetier \? <Compte quoi="Dont du même métier que celui-ci" combien=\{String\(synthese\.duMetier\.total\)\} \/> : null\}/);
    assert.match(ecran, /\{synthese\.duMetier === null \? "Ses marchés du même métier n'ont pas pu être lus\." : "Aucun de ses marchés récents ne ressemble à celui-ci\."\}/);
    // « D'habitude » ne se dit pas sur un ou deux lots : la ligne de la carte se tait, comme la tuile.
    assert.match(ecran, /const habitude = synthese\?\.offres && synthese\.offres\.sur >= LOTS_POUR_UNE_HABITUDE \? synthese\.offres\.mediane : null;/);
    // Le registre a pu répondre sans le BOAMP : « aucun résultat » serait faux.
    assert.match(ecran, /const sansReponse = acheteur\.phase === "panne" \|\| \(acheteur\.phase === "pret" && acheteur\.d\.attributions === null\);/);
  });

  test("une seule action principale : suivre — ou, une fois suivi, ouvrir l'affaire", () => {
    assert.equal(ecran.match(/variant="primary"/g)?.length, 1);
    assert.match(ecran, /<Button variant="primary" icon=\{Handshake\} disabled=\{occupe\} onClick=\{surSuivre\}>/);
  });

  test("les règles du tableau de bord ne font monter ni le portail ni son référentiel dans la page", () => {
    const regles = source("src/lib/marches/tableau.ts");
    const imports = [...regles.matchAll(/^import (type )?.* from "([^"]+)";$/gm)].map((m) => ({ type: Boolean(m[1]), de: m[2] }));
    assert.deepEqual(imports.filter((i) => !i.type).map((i) => i.de), ["@/lib/marches/etapes"]);
    const etapes = source("src/lib/marches/etapes.ts");
    assert.deepEqual([...etapes.matchAll(/^import (type )?.* from "([^"]+)";$/gm)].filter((m) => !m[1]).map((m) => m[2]), []);
  });
});
