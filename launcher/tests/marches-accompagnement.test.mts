import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { conseilDe, FAITS_MAX, GESTES_MAX, GLOSSAIRE, NOMS_DES_ETAPES, ORDRE_DES_ETAPES, parcoursDeLaReponse } from "@/lib/marches/accompagnement";
import { DOSSIER_VIDE, type Dossier } from "@/lib/marches/dossier";
import { ACTIONS, etapesDeReponse, type CleDEtape } from "@/lib/marches/etapes";

/**
 * « Même moi je ne sais pas comment faire avec les marchés publics : il faut
 * vraiment un accompagnement, mais pas trop poussé — assez subtil pour
 * comprendre et pouvoir suivre l'avancée. » — le propriétaire, 16/10/2026.
 *
 *   1. CHAQUE étape dit pourquoi et comment, en trois gestes au plus.
 *   2. Ce que l'avis de CE marché en dit vient de l'avis — jamais inventé.
 *   3. ⚠️  Un lien vient d'un avis écrit par un tiers : http(s) seulement.
 *   4. Le parcours suit les relances de l'affaire ; une étape annulée ne compte pas.
 */

const ANNONCE = {
  url: "https://www.boamp.fr/pages/avis/?q=idweb:26-97911",
  famille: "Marchés <90 k€ (MAPA)",
  procedure: "Procédure adaptée",
  jourLimite: "2026-11-18",
  heureLimite: "12:00",
};

const DOSSIER: Dossier = {
  ...DOSSIER_VIDE,
  reference: "2026-ECOLE-01",
  echeance: { jour: "2026-11-18", heure: "11:30" },
  montant: "80 000 € HT",
  duree: "3 mois",
  lots: [
    { titre: "Lot 1", description: "", montant: "", duree: "", lieu: "", criteres: [] },
    { titre: "Lot 2", description: "", montant: "", duree: "", lieu: "", criteres: [] },
  ],
  criteres: [
    { nom: "Valeur technique", poids: "60 %", detail: "" },
    { nom: "Prix", poids: "40 %", detail: "" },
  ],
  pieces: [
    { libelle: "DC1", quand: "candidature" },
    { libelle: "DC2", quand: "candidature" },
    { libelle: "Attestation d'assurance", quand: "candidature" },
    { libelle: "Kbis", quand: "attribution" },
  ],
  conditions: ["Les offres sont transmises par voie électronique."],
  visite: "Visite obligatoire le 27 octobre à 10 h.",
  liens: { documents: "https://marches.exemple/dce/14", depot: "https://marches.exemple/depot/14", profil: "" },
};

describe("chaque étape s'explique", () => {
  test("pourquoi, et trois gestes au plus — pour les huit", () => {
    for (const cle of ORDRE_DES_ETAPES) {
      const c = conseilDe(cle, DOSSIER, ANNONCE);
      assert.ok(c.pourquoi.length > 20, cle);
      assert.ok(c.comment.length >= 2 && c.comment.length <= GESTES_MAX, cle);
      assert.ok(c.faits.length <= FAITS_MAX, cle);
      for (const t of c.termes) assert.ok(GLOSSAIRE[t], `${cle} : ${t}`);
      assert.ok(NOMS_DES_ETAPES[cle], cle);
    }
  });

  test("chaque mot du glossaire se définit en une phrase", () => {
    for (const [cle, { mot, sens }] of Object.entries(GLOSSAIRE)) {
      assert.ok(mot.length > 0, cle);
      assert.match(sens, /^[A-ZÀ-Ü].+\.$/, cle);
      assert.ok(sens.length < 160, cle);
    }
  });

  test("ce que l'avis de CE marché en dit vient de l'avis", () => {
    assert.deepEqual(conseilDe("dossier", DOSSIER, ANNONCE).faits, ["Référence de la consultation : 2026-ECOLE-01"]);
    const decision = conseilDe("decision", DOSSIER, ANNONCE);
    assert.deepEqual(decision.faits.slice(0, 3), ["Montant : 80 000 € HT", "Durée : 3 mois", "2 lots"]);
    // Une procédure adaptée se dit, et son mot s'explique.
    assert.ok(decision.termes.includes("MAPA"));
    assert.ok(decision.comment.some((g) => /lots/.test(g)));
    assert.deepEqual(conseilDe("visite", DOSSIER, ANNONCE).faits, ["Visite obligatoire le 27 octobre à 10 h."]);
    // Seulement les pièces de la candidature : le Kbis n'est demandé qu'au retenu.
    assert.deepEqual(conseilDe("pieces", DOSSIER, ANNONCE).faits, ["DC1", "DC2", "Attestation d'assurance"]);
    assert.deepEqual(conseilDe("offre", DOSSIER, ANNONCE).faits, ["Valeur technique — 60 %", "Prix — 40 %"]);
    // L'heure de l'avis l'emporte sur celle de la liste.
    assert.deepEqual(conseilDe("depot", DOSSIER, ANNONCE).faits, ["Date limite : 18/11/2026 à 11:30", "Les offres sont transmises par voie électronique."]);
  });

  test("un avis muet : on renvoie au règlement, sans rien inventer", () => {
    const vide = { ...ANNONCE, famille: "Marchés européens", procedure: "Procédure ouverte", jourLimite: null, heureLimite: null };
    assert.deepEqual(conseilDe("decision", DOSSIER_VIDE, vide).faits, []);
    assert.ok(!conseilDe("decision", DOSSIER_VIDE, vide).termes.includes("MAPA"));
    assert.match(conseilDe("pieces", DOSSIER_VIDE, vide).faits[0], /règlement de la consultation/);
    assert.match(conseilDe("offre", DOSSIER_VIDE, vide).faits[0], /règlement de la consultation/);
    assert.match(conseilDe("depot", DOSSIER_VIDE, vide).faits[0], /vérifier sur l'avis officiel/);
    assert.deepEqual(conseilDe("visite", DOSSIER_VIDE, vide).faits, []);
  });

  test("une longue liste se coupe, et le dit", () => {
    const pieces = Array.from({ length: 9 }, (_, i) => ({ libelle: `Pièce ${i + 1}`, quand: "candidature" as const }));
    const faits = conseilDe("pieces", { ...DOSSIER, pieces }, ANNONCE).faits;
    assert.equal(faits.length, FAITS_MAX);
    assert.equal(faits.at(-1), "… et 5 autres, dans l'avis");
  });

  test("le lien mène où il faut : le dossier, puis la plateforme de dépôt", () => {
    assert.deepEqual(conseilDe("dossier", DOSSIER, ANNONCE).lien, { libelle: "Ouvrir le dossier", href: "https://marches.exemple/dce/14" });
    assert.equal(conseilDe("questions", DOSSIER, ANNONCE).lien?.href, "https://marches.exemple/dce/14");
    assert.equal(conseilDe("depot", DOSSIER, ANNONCE).lien?.href, "https://marches.exemple/depot/14");
    // Sans lien dans l'avis : l'avis officiel.
    assert.equal(conseilDe("dossier", DOSSIER_VIDE, ANNONCE).lien?.href, ANNONCE.url);
  });

  test("⚠️  un lien écrit par un tiers : http(s) seulement — sinon le suivant, ou rien", () => {
    const piege = { ...DOSSIER, liens: { documents: "javascript:alert(1)", depot: "data:text/html,x", profil: "https://profil.exemple/" } };
    assert.equal(conseilDe("dossier", piege, ANNONCE).lien?.href, "https://profil.exemple/");
    assert.equal(conseilDe("depot", piege, ANNONCE).lien?.href, "https://profil.exemple/");
    const rien = { ...DOSSIER_VIDE, liens: { documents: "javascript:alert(1)", depot: "", profil: "" } };
    assert.equal(conseilDe("dossier", rien, { ...ANNONCE, url: "ftp://x" }).lien, null);
  });
});

describe("le parcours suit l'affaire", () => {
  const etapes = etapesDeReponse({ dossier: DOSSIER, annonce: { acheteur: "Commune de Bayeux", jourLimite: "2026-11-18", heureLimite: "12:00", url: ANNONCE.url }, aujourdHui: "2026-10-16" });
  const relance = (cle: CleDEtape, status: string, due: string, name = `T-${cle}`) => ({ name, title: `${ACTIONS[cle]} — Commune de Bayeux`, status, due_date: due });

  test("pas encore suivi : le plan, dans l'ordre, rien de coché ni d'en cours", () => {
    const p = parcoursDeLaReponse(etapes, null, "2026-10-16");
    assert.deepEqual(
      p.pas.map((x) => x.cle),
      ["dossier", "decision", "visite", "questions", "pieces", "offre", "depot", "resultat"],
    );
    assert.ok(p.pas.every((x) => x.etat === "a_faire" && x.relance === null && !x.enRetard));
    assert.equal(p.courante, null);
    assert.equal(p.faites, 0);
  });

  test("suivi : l'étape en cours est la première pas faite, dans l'ordre de la réponse", () => {
    const relances = [
      relance("decision", "Done", "2026-10-19"),
      relance("dossier", "Done", "2026-10-17"),
      relance("questions", "Todo", "2026-10-14"),
      relance("pieces", "Todo", "2026-11-12"),
      relance("visite", "Canceled", "2026-10-19"),
      // Écrite par l'équipe : elle ne fait pas partie du parcours.
      { name: "T-x", title: "Appeler le maire", status: "Todo", due_date: "2026-10-10" },
    ];
    const p = parcoursDeLaReponse(etapes, relances, "2026-10-16");
    assert.deepEqual(
      p.pas.map((x) => [x.cle, x.etat]),
      [
        ["dossier", "faite"],
        ["decision", "faite"],
        ["visite", "annulee"],
        ["questions", "a_faire"],
        ["pieces", "a_faire"],
      ],
    );
    assert.equal(p.courante, "questions");
    // L'annulée sort du compte : 2 faites sur 4.
    assert.deepEqual([p.faites, p.total], [2, 4]);
    assert.equal(p.pas.find((x) => x.cle === "questions")?.enRetard, true);
    assert.equal(p.pas.find((x) => x.cle === "pieces")?.enRetard, false);
    assert.equal(p.pas.find((x) => x.cle === "questions")?.relance, "T-questions");
  });

  test("tout est fait : plus d'étape en cours", () => {
    const p = parcoursDeLaReponse(etapes, [relance("dossier", "Done", "2026-10-17"), relance("resultat", "Done", "2026-12-18")], "2026-10-16");
    assert.equal(p.courante, null);
    assert.deepEqual([p.faites, p.total], [2, 2]);
  });

  test("suivi avant que les étapes existent : le plan, et le parcours le dit", () => {
    const p = parcoursDeLaReponse(etapes, [{ name: "T-x", title: "Appeler le maire", status: "Todo", due_date: "2026-10-10" }], "2026-10-16");
    assert.equal(p.lie, false);
    assert.equal(p.courante, null);
    assert.equal(p.pas.length, etapes.length);
  });

  test("deux relances pour la même étape : la première lue la porte", () => {
    const p = parcoursDeLaReponse(etapes, [relance("dossier", "Todo", "2026-10-17", "A"), relance("dossier", "Done", "2026-10-18", "B")], "2026-10-16");
    assert.deepEqual(
      p.pas.map((x) => x.relance),
      ["A"],
    );
  });
});

describe("le branchement", () => {
  const page = readFileSync(new URL("../src/components/crm/marches/dossier-du-marche.tsx", import.meta.url), "utf8");
  const vue = readFileSync(new URL("../src/components/crm/marches/parcours.tsx", import.meta.url), "utf8");

  test("suivi, le parcours coche les relances de l'affaire et garde le panneau, replié, pour les autres", () => {
    assert.match(page, /<ParcoursDeLaReponse etapes=\{donnees\.etapes\} dossier=\{donnees\.dossier\} annonce=\{donnees\.annonce\} affaire=\{affaire\} surChange=\{tableau \? surRelances : undefined\} \/>/);
    assert.match(vue, /await mettreAJourDocument\("CRM Task", nom, \{ status: faite \? "Done" : "Todo" \}\);/);
    assert.match(vue, /<PanneauRelances key=\{tour\} doctype="CRM Deal" nom=\{affaire\} delay=\{0\} surChange=\{recevoir\} \/>/);
    assert.match(vue, /<Repli titre="Toutes les relances de l'affaire">/);
  });

  test("le règlement de la consultation fait foi — l'écran le dit, suivi ou non", () => {
    assert.match(vue, /Des repères valables pour la plupart des marchés : le règlement de la consultation de celui-ci fait foi\./);
  });

  test("pas suivi, le plan s'explique déjà ; le volet reste monté une fois ouvert", () => {
    assert.match(page, /\{suivie && relances \? relances : <VueDuParcours etapes=\{etapes\} dossier=\{d\} annonce=\{a\} relances=\{null\} aujourdHui=\{jourDeParis\(new Date\(\)\)\} \/>\}/);
    const volet = page.slice(page.indexOf('titre="Les étapes de la réponse"'), page.indexOf("{suivie && relances ? relances"));
    assert.match(volet, /\n\s+garde\n/);
  });
});
