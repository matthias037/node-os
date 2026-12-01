import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ACTIVITES, BESOINS, CRENEAUX_MAX, ECHEANCES, EFFECTIFS, OUTILS, JOURS_PROPOSES } from "@/config/demo";
import {
  aujourdhuiAParis,
  creneauEnClair,
  creneauRecevable,
  estOuvre,
  ficheDePiste,
  joursFeries,
  joursProposes,
  lireDemande,
  noteDeLaDemande,
  paques,
  relanceDeConfirmation,
  reponsesEnLignes,
  telephoneLisible,
  type DemandeDemo,
} from "@/lib/demo/demande";
import { CHAMP_CODE_POSTAL, CHAMP_VILLE } from "@/config/crm-champs";

/**
 * « Réserver une démo » (16/10/2026) — demande de Matthias : sur la page
 * publique, réserver une démo avec un questionnaire (type de client, domaine,
 * coordonnées). Chaque demande devient une piste dans son CRM, avec une note
 * et une relance « Confirmer la démo » ; il reçoit un e-mail, le prospect une
 * confirmation. Le créneau : deux souhaits, qu'il confirme.
 */

const racine = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(racine, relatif), "utf8");

// Vendredi 16 octobre 2026, 14 h à Paris (12 h UTC).
const MAINTENANT = new Date("2026-10-16T12:00:00Z");
const OUVERT_IL_Y_A_UNE_MINUTE = MAINTENANT.getTime() - 60_000;

const complete = (sauf: Record<string, unknown> = {}) => ({
  activite: "batiment",
  metier: "Menuiserie, agencement",
  effectif: "6-10",
  besoins: ["devis-factures", "facture-electronique"],
  outil: "papier",
  echeance: "mois",
  creneaux: [
    { date: "2026-10-20", moment: "apres-midi" },
    { date: "2026-10-19", moment: "matin" },
  ],
  prenom: "Jeanne",
  nom: "Martin",
  entreprise: "Atelier Martin",
  email: "Jeanne@Atelier-Martin.fr",
  telephone: "06 12 34 56 78",
  codePostal: "14400",
  ville: "Bayeux",
  message: "Nous sommes huit à l'atelier.",
  site_web: "",
  ouvertA: OUVERT_IL_Y_A_UNE_MINUTE,
  origine: "accueil",
  ...sauf,
});

function demande(sauf: Record<string, unknown> = {}): DemandeDemo {
  const l = lireDemande(complete(sauf), MAINTENANT);
  assert.ok(l.ok, JSON.stringify(!l.ok && l.erreurs));
  return l.demande;
}

describe("les jours proposés", () => {
  test("Pâques et les fériés qui en dépendent", () => {
    assert.equal(paques(2026), "2026-04-05");
    assert.equal(paques(2027), "2027-03-28");
    const f = joursFeries(2026);
    for (const d of ["2026-04-06", "2026-05-14", "2026-05-25", "2026-11-11", "2026-12-25", "2026-07-14"]) assert.ok(f.has(d), d);
    assert.equal(f.size, 11);
  });

  test("ni samedi, ni dimanche, ni férié", () => {
    assert.equal(estOuvre("2026-10-19"), true, "lundi");
    assert.equal(estOuvre("2026-10-17"), false, "samedi");
    assert.equal(estOuvre("2026-10-18"), false, "dimanche");
    assert.equal(estOuvre("2026-11-11"), false, "11 novembre, un mercredi");
  });

  test("dix jours ouvrés à partir de DEMAIN, à l'heure de Paris", () => {
    const jours = joursProposes(MAINTENANT);
    assert.equal(jours.length, JOURS_PROPOSES);
    assert.equal(jours[0], "2026-10-19", "vendredi → le lundi suivant");
    assert.ok(jours.every(estOuvre));
    assert.ok(!jours.includes("2026-11-11"));
    // 23 h 30 à Paris, mais déjà le lendemain en UTC : c'est Paris qui compte.
    assert.equal(aujourdhuiAParis(new Date("2026-10-16T22:30:00Z")), "2026-10-17");
    assert.equal(aujourdhuiAParis(new Date("2026-10-16T21:30:00Z")), "2026-10-16");
  });

  test("un créneau reçu : un jour ouvré, de demain à trois semaines, un moment connu", () => {
    assert.equal(creneauRecevable({ date: "2026-10-19", moment: "matin" }, MAINTENANT), true);
    assert.equal(creneauRecevable({ date: "2026-10-17", moment: "matin" }, MAINTENANT), false, "samedi");
    assert.equal(creneauRecevable({ date: "2026-10-15", moment: "matin" }, MAINTENANT), false, "passé");
    assert.equal(creneauRecevable({ date: "2026-11-20", moment: "matin" }, MAINTENANT), false, "trop loin");
    assert.equal(creneauRecevable({ date: "2026-10-19", moment: "soir" as never }, MAINTENANT), false);
    assert.equal(creneauRecevable({ date: "19/10/2026", moment: "matin" }, MAINTENANT), false);
  });

  test("se dit en clair", () => {
    assert.equal(creneauEnClair({ date: "2026-10-19", moment: "matin" }), "lundi 19 octobre, matin (9 h – 12 h)");
  });
});

describe("la lecture d'une demande", () => {
  test("une demande complète passe, nettoyée", () => {
    const d = demande();
    assert.equal(d.email, "jeanne@atelier-martin.fr");
    assert.deepEqual(d.creneaux, [
      { date: "2026-10-19", moment: "matin" },
      { date: "2026-10-20", moment: "apres-midi" },
    ], "dans l'ordre du calendrier");
    assert.equal(d.origine, "accueil");
  });

  test("chaque choix est relu contre la liste fermée", () => {
    for (const [champ, liste] of [["activite", ACTIVITES], ["effectif", EFFECTIFS], ["outil", OUTILS], ["echeance", ECHEANCES]] as const) {
      const l = lireDemande(complete({ [champ]: "<script>" }), MAINTENANT);
      assert.ok(!l.ok && l.erreurs[champ], champ);
      assert.ok(liste.length > 0);
    }
    const l = lireDemande(complete({ besoins: ["inconnu", "crm", "crm"] }), MAINTENANT);
    assert.ok(l.ok);
    assert.deepEqual(l.demande.besoins, ["crm"], "inconnu écarté, doublon retiré");
    assert.ok(BESOINS.some((b) => b.valeur === "crm"));
  });

  test("les champs obligatoires sont nommés", () => {
    const l = lireDemande({}, MAINTENANT);
    assert.ok(!l.ok);
    for (const champ of ["activite", "effectif", "besoins", "outil", "echeance", "creneaux", "prenom", "nom", "entreprise", "email", "telephone"]) {
      assert.ok(l.erreurs[champ], champ);
    }
  });

  test(`au plus ${CRENEAUX_MAX} créneaux, et seulement des jours recevables`, () => {
    const trop = lireDemande(
      complete({ creneaux: [{ date: "2026-10-19", moment: "matin" }, { date: "2026-10-20", moment: "matin" }, { date: "2026-10-21", moment: "matin" }] }),
      MAINTENANT,
    );
    assert.ok(!trop.ok && trop.erreurs.creneaux);
    const samedi = lireDemande(complete({ creneaux: [{ date: "2026-10-17", moment: "matin" }] }), MAINTENANT);
    assert.ok(!samedi.ok && samedi.erreurs.creneaux);
  });

  test("un e-mail, un téléphone, un code postal qui en sont", () => {
    assert.ok(!lireDemande(complete({ email: "jeanne@" }), MAINTENANT).ok);
    assert.equal(telephoneLisible("06 12 34 56 78"), "06 12 34 56 78");
    assert.equal(telephoneLisible("+33 6 12 34 56 78"), "+33 6 12 34 56 78");
    assert.equal(telephoneLisible("12345"), null);
    assert.equal(telephoneLisible("appelez-moi"), null);
    // La forme ne suffit pas : neuf à quinze CHIFFRES.
    assert.equal(telephoneLisible("12 34 5 ..."), null, "cinq chiffres habillés d'espaces");
    assert.equal(telephoneLisible("+33 6 12 34 56 78 90 12 34"), null, "dix-sept chiffres");
    assert.equal(demande({ codePostal: "Bayeux" }).codePostal, "", "un code postal faux est ignoré, pas refusé");
  });

  test("les textes sont coupés et mis sur une ligne", () => {
    const d = demande({ entreprise: `Atelier\u0000 Martin\n\n${"x".repeat(500)}` });
    assert.ok(d.entreprise.startsWith("Atelier Martin x"));
    assert.ok(d.entreprise.length <= 120);
  });

  test("⚠️  le robot est accepté SANS SUITE : champ piège, ou envoi trop rapide", () => {
    const piege = lireDemande(complete({ site_web: "http://spam.example" }), MAINTENANT);
    assert.ok(piege.ok && piege.suspecte);
    const rapide = lireDemande(complete({ ouvertA: MAINTENANT.getTime() - 1000 }), MAINTENANT);
    assert.ok(rapide.ok && rapide.suspecte);
    const sansHeure = lireDemande(complete({ ouvertA: undefined }), MAINTENANT);
    assert.ok(sansHeure.ok && sansHeure.suspecte);
    const humain = lireDemande(complete(), MAINTENANT);
    assert.ok(humain.ok && !humain.suspecte);
  });
});

describe("ce que la demande devient dans le CRM", () => {
  test("la piste : nom, entreprise, coordonnées, taille à la tranche de Frappe — jamais `industry`", () => {
    const fiche = ficheDePiste(demande());
    assert.equal(fiche.first_name, "Jeanne");
    assert.equal(fiche.last_name, "Martin");
    assert.equal(fiche.organization, "Atelier Martin");
    assert.equal(fiche.email, "jeanne@atelier-martin.fr");
    assert.equal(fiche.mobile_no, "06 12 34 56 78");
    assert.equal(fiche.no_of_employees, "1-10");
    assert.equal(fiche[CHAMP_CODE_POSTAL], "14400");
    assert.equal(fiche[CHAMP_VILLE], "Bayeux");
    // Un lien vers « CRM Industry » : une valeur absente ferait refuser la fiche.
    assert.equal("industry" in fiche, false);
    assert.equal(ficheDePiste(demande({ effectif: "21-50" })).no_of_employees, "11-50");
    assert.equal(ficheDePiste(demande({ effectif: "50+" })).no_of_employees, "51-200");
  });

  test("la note porte toutes les réponses, échappées", () => {
    const note = noteDeLaDemande(demande({ message: "<b>urgent</b> & vite" }));
    for (const mot of ["Bâtiment &amp; artisanat — Menuiserie, agencement", "6 à 10", "Devis &amp; factures, Facture électronique", "Papier ou Excel", "Ce mois-ci", "lundi 19 octobre", "&lt;b&gt;urgent&lt;/b&gt; &amp; vite", "accueil"]) {
      assert.ok(note.content.includes(mot), mot);
    }
    assert.ok(!note.content.includes("<b>urgent"));
    assert.equal(reponsesEnLignes(demande({ message: "", codePostal: "", ville: "", origine: "" })).length, 7);
  });

  test("la relance : haute, pour le premier jour proposé, rattachée à la piste", () => {
    const r = relanceDeConfirmation(demande(), "CRM-LEAD-2026-00500");
    assert.equal(r.title, "Confirmer la démo — Atelier Martin");
    assert.equal(r.priority, "High");
    assert.equal(r.status, "Todo");
    assert.equal(r.due_date, "2026-10-19");
    assert.equal(r.reference_doctype, "CRM Lead");
    assert.equal(r.reference_docname, "CRM-LEAD-2026-00500");
  });
});

describe("le code tient ce que la page promet", () => {
  const route = lire("src/app/api/demo/route.ts");
  const service = lire("src/lib/demo/service.ts");
  const migration = lire("migrations/085_demandes_demo.up.sql");
  const proxy = lire("src/proxy.ts");
  const politique = lire("src/app/(legal)/politique-confidentialite/page.tsx");
  const purge = lire("../ops/purger-donnees-perimees.sh");
  const accueil = lire("src/app/page.tsx");
  const entete = lire("src/components/vitrine/entete.tsx");

  test("la route est bridée, et le robot ne déclenche rien", () => {
    assert.match(route, /enforceRateLimit\("demo", callerIp\(request\)\)/);
    const suspecte = route.indexOf("lecture.suspecte");
    assert.ok(suspecte > 0 && suspecte < route.indexOf("traiterDemande("), "le robot est écarté AVANT tout traitement");
    assert.match(lire("src/lib/rate-limit.ts"), /demo: \{ limit: 5, windowSeconds: 3600 \}/);
  });

  test("⚠️  la demande est ENREGISTRÉE avant le CRM et les e-mails", () => {
    const corps = service.slice(service.indexOf("export async function traiterDemande"));
    const ordre = ["enregistrer(d)", "porterAuCrm(d)", "prevenirLEditeur(", "confirmerAuDemandeur(", "noter(id"].map((m) => corps.indexOf(m));
    assert.ok(ordre.every((i) => i > 0), JSON.stringify(ordre));
    assert.deepEqual([...ordre].sort((a, b) => a - b), ordre);
  });

  test("le CRM visé est un réglage du serveur, jamais une donnée du formulaire", () => {
    assert.match(service, /env\.SUPERPDP_ESPACE_PROPRIETAIRE/);
    assert.match(service, /resolveTenantTarget\(espace\)/);
  });

  test("la table : hors RLS, sans séquence, écrite par l'application", () => {
    assert.match(migration, /id\s+uuid PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
    assert.doesNotMatch(migration, /serial|SEQUENCE/i);
    assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON demandes_demo TO nodeos_app;/);
  });

  test("la page est ouverte à tous, et on y arrive depuis l'accueil et l'en-tête", () => {
    assert.match(proxy, /const OUVERTES_A_TOUS = \[[\s\S]{0,200}"\/demo",/);
    assert.match(accueil, /href="\/demo\?depuis=accueil"/);
    // Plus de forfait Enterprise (25/11/2026) : la démo est le bouton de l'offre installée.
    assert.match(accueil, /href="\/demo\?depuis=installation"/);
    assert.match(entete, /href="\/demo"/);
  });

  test("ce qui est gardé est dit, avec sa durée, et une tâche la tient", () => {
    assert.match(politique, /Demande de démonstration : coordonnées professionnelles/);
    assert.match(politique, /La demande : 3 ans après son envoi/);
    assert.match(purge, /DEMANDES_DEMO_ANNEES="\$\{DEMANDES_DEMO_ANNEES:-3\}"/);
    assert.match(purge, /DELETE FROM demandes_demo WHERE recue_le < now\(\) - interval '\$DEMANDES_DEMO_ANNEES years'/);
  });
});
