import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  cheminDeValidation,
  decrireProposition,
  libelleProposition,
  libelleToutConfirmer,
  natureProposition,
  verdictProposition,
  type Proposition,
} from "@/lib/agents/proposition";
import {
  contenuNote,
  donneesEntreprise,
  donneesPiste,
  donneesTache,
} from "@/lib/agents/donnees-execution";
import { pieceJointePourAgent } from "@/lib/agents/pieces-jointes";

/**
 * Le copilote du CRM face à une liste de prospects.
 *
 * ── Ce qui a été mesuré le 15/09/2026 ──────────────────────────────────────
 *
 * Une liste de douze entreprises (`.xlsx`) déposée avec « rajoute ces
 * entreprises ». Le fichier était lu, le modèle voulait bien proposer une fiche
 * par entreprise — et rien n'aboutissait, pour quatre raisons empilées :
 *
 *   • côté plateforme, pas d'agent pour « CRM », un JSON perdu sur un retour à
 *     la ligne, et un schéma qui refusait les créations ;
 *   • côté launcher, `crm` absent des applications ouvrables : TOUTE
 *     proposition du copilote CRM arrivait grisée, « écran inconnu » ;
 *   • aucune création de fiche exécutable — seulement douze formulaires à
 *     ouvrir un par un ;
 *   • la lecture du fichier dépendait du type MIME annoncé par le navigateur.
 *
 * Ces tests fixent la partie launcher, sans réseau.
 */

function proposition(p: Partial<Proposition>): Proposition {
  return { type: "Navigate", ...p } as Proposition;
}

describe("les écrans du CRM s'ouvrent", () => {
  test("⚠️  une proposition vers le CRM n'est plus grisée", () => {
    for (const path of ["/crm/pistes", "/crm/pistes/nouveau", "/crm/affaires", "/crm/entreprises"]) {
      assert.equal(verdictProposition(proposition({ path })).ouvrable, true, path);
    }
  });

  test("un écran de CRM inventé reste refusé", () => {
    assert.equal(verdictProposition(proposition({ path: "/crm/cibles-imaginaires" })).ouvrable, false);
  });

  test("hors forfait, le CRM ne se propose pas", () => {
    const v = verdictProposition(proposition({ path: "/crm/pistes" }), [], ["erp", "rh"]);
    assert.equal(v.ouvrable, false);
  });
});

describe("⚠️  ajouter une piste ou une entreprise", () => {
  const piste = proposition({
    type: "CreerPiste",
    subject: "Ajouter FABREX",
    defaults: {
      first_name: "FABREX",
      organization: "FABREX",
      email: "Contact@fabrex.example",
      mobile_no: "02 31 51 27 51",
      website: "https://www.fabrex.example",
    },
  });

  test("la création est validée contre l'écran où elle écrit", () => {
    // Un client sans le CRM ne doit pas se voir créer une piste qu'il ne
    // pourrait jamais ouvrir.
    assert.equal(cheminDeValidation(piste), "/crm/pistes");
    assert.equal(cheminDeValidation(proposition({ type: "CreerEntreprise" })), "/crm/entreprises");
    assert.equal(cheminDeValidation(proposition({ type: "CreerTache" })), "/gantt/taches");
    const refus = verdictProposition({ ...piste, path: cheminDeValidation(piste) }, [], ["erp"]);
    assert.equal(refus.ouvrable, false);
  });

  test("le bouton dit ce qu'il écrit", () => {
    assert.equal(libelleProposition(piste), "Ajouter la piste");
    assert.equal(libelleProposition(proposition({ type: "CreerEntreprise" })), "Ajouter l'entreprise");
  });

  test("la carte montre les valeurs que la création retiendra", () => {
    const d = decrireProposition(piste);
    assert.equal(d.icone, "piste");
    assert.equal(d.titre, "FABREX");
    const lignes = Object.fromEntries(d.details.map((x) => [x.libelle, x.valeur]));
    assert.equal(lignes["E-mail"], "Contact@fabrex.example");
    assert.equal(lignes["Téléphone"], "02 31 51 27 51");
    assert.equal(lignes["Écran"], "CRM → Pistes");
  });

  test("le bouton groupé nomme ce qu'il crée", () => {
    assert.equal(libelleToutConfirmer([piste, piste, piste], 3), "Ajouter les 3 pistes");
    assert.equal(
      libelleToutConfirmer([piste, proposition({ type: "CreerEntreprise" })], 2),
      "Tout ajouter (2)",
    );
  });
});

describe("⚠️  ce qu'une piste écrit vraiment", () => {
  test("une liste blanche : un champ inventé par le modèle n'est jamais écrit", () => {
    const r = donneesPiste(
      proposition({
        type: "CreerPiste",
        defaults: { first_name: "Jean", lead_owner: "admin@exemple.fr", converted: 1, naming_series: "X" },
      }),
    );
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.donnees, { first_name: "Jean", status: "New" });
  });

  test("une ligne qui ne nomme qu'une entreprise donne une piste à son nom", () => {
    const r = donneesPiste(proposition({ type: "CreerPiste", defaults: { organization: "CPL Bois" } }));
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.donnees.first_name, "CPL Bois");
      assert.equal(r.donnees.organization, "CPL Bois");
    }
  });

  test("sans nom ni entreprise, rien n'est créé — et on le dit", () => {
    const r = donneesPiste(proposition({ type: "CreerPiste", defaults: { email: "x@y.fr" } }));
    assert.equal(r.ok, false);
  });

  test("⚠️  « N/A » n'est pas une adresse e-mail", () => {
    const r = donneesPiste(
      proposition({ type: "CreerPiste", defaults: { first_name: "APP Diffusion", email: "N/A", mobile_no: "-" } }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.donnees.email, undefined);
      assert.equal(r.donnees.mobile_no, undefined);
    }
  });

  test("une valeur que Frappe refuserait est écartée, pas envoyée", () => {
    // Un téléphone de plus de 20 caractères ou une adresse sans @ font échouer
    // TOUTE la création chez Frappe, avec un message en anglais.
    const r = donneesPiste(
      proposition({
        type: "CreerPiste",
        defaults: { first_name: "IMB", email: "imb-bx.fr", mobile_no: "02 31 51 63 20 poste 12 accueil" },
      }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.donnees.email, undefined);
      assert.equal(r.donnees.mobile_no, undefined);
      assert.match(r.avertissement ?? "", /imb-bx\.fr/);
    }
    const bon = donneesPiste(proposition({ type: "CreerPiste", defaults: { first_name: "ABC", mobile_no: "02 31 517 517" } }));
    assert.ok(bon.ok && bon.donnees.mobile_no === "02 31 517 517");
  });

  test("⚠️  l'adresse et le secteur ne se perdent plus : ils vont en note", () => {
    // Une piste n'a pas de champ d'adresse, et son secteur est un lien vers une
    // liste fermée. Sans la note, ces deux colonnes du fichier disparaissaient.
    const r = donneesPiste(
      proposition({
        type: "CreerPiste",
        defaults: { first_name: "FABREX", adresse: "32 route de Caen, Bayeux 14400", secteur: "Fabrication industriel" },
      }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(r.complement, [
        { libelle: "Adresse", valeur: "32 route de Caen, Bayeux 14400" },
        { libelle: "Secteur", valeur: "Fabrication industriel" },
      ]);
      assert.equal(r.donnees.adresse, undefined, "l'adresse n'est pas un champ de la piste");
    }
    const carte = decrireProposition(
      proposition({ type: "CreerPiste", defaults: { first_name: "FABREX", adresse: "32 route de Caen" } }),
    );
    assert.ok(carte.details.some((x) => x.libelle === "Adresse" && x.valeur === "32 route de Caen"));
  });

  test("⚠️  la note échappe ce qui vient du fichier", () => {
    const html = contenuNote([{ libelle: "Adresse", valeur: '<img src=x onerror="alert(1)"> & co' }]);
    assert.ok(!html.includes("<img"), html);
    assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; co/);
  });

  test("une entreprise exige son nom, qui la nomme dans Frappe", () => {
    assert.equal(donneesEntreprise(proposition({ type: "CreerEntreprise", defaults: {} })).ok, false);
    const r = donneesEntreprise(
      proposition({ type: "CreerEntreprise", defaults: { organization_name: "Hydrotec", website: "https://www.hydrotec.example", industry: "Inventé" } }),
    );
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.donnees, { organization_name: "Hydrotec", website: "https://www.hydrotec.example" });
  });

  test("la tâche garde ses garde-fous", () => {
    const r = donneesTache(
      proposition({ type: "CreerTache", subject: "Rappeler FABREX", defaults: { echeance: "vendredi", priorite: "Urgentissime" } }),
    );
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.donnees, { subject: "Rappeler FABREX", status: "Open" });
  });
});

describe("⚠️  une pièce jointe ne dépend plus du navigateur", () => {
  const CONTENU = "UEsDBBQAAAAIAA==";
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  test("un tableur annoncé octet-stream part typé, et nommé", () => {
    const url = pieceJointePourAgent("Cibles_Bayeux.xlsx", "application/octet-stream", `data:application/octet-stream;base64,${CONTENU}`);
    assert.equal(url, `data:${XLSX};name=Cibles_Bayeux.xlsx;base64,${CONTENU}`);
  });

  test("un type vide ne fait plus disparaître le fichier", () => {
    const url = pieceJointePourAgent("liste.csv", "", `data:;base64,${CONTENU}`);
    assert.equal(url, `data:text/csv;name=liste.csv;base64,${CONTENU}`);
  });

  test("les séparateurs d'une data URL sont échappés dans le nom", () => {
    const url = pieceJointePourAgent("a;b,c é.xlsx", XLSX, `data:${XLSX};base64,${CONTENU}`);
    const nom = url.slice(url.indexOf("name=") + 5, url.indexOf(";base64,"));
    assert.ok(!nom.includes(";") && !nom.includes(","), nom);
    assert.equal(decodeURIComponent(nom), "a;b,c é.xlsx");
  });

  test("⚠️  une image part inchangée vers le modèle de vision", () => {
    const image = `data:image/png;base64,${CONTENU}`;
    assert.equal(pieceJointePourAgent("photo.png", "image/png", image), image);
  });
});

describe("un message rédigé par l'assistant (30/09/2026)", () => {
  const brouillon = (defaults: Record<string, unknown>) =>
    proposition({ type: "CreateDraft", subject: "Écrire à SAS PAUL LEGRAND", path: "/mail", defaults: { composer: "1", ...defaults } });

  test("la carte montre le message, pas les clés de l'adresse", () => {
    const carte = decrireProposition(brouillon({ a: "contact@laine.fr", objet: "Rendez-vous", corps: "Bonjour,\nPourrions-nous…" }));
    assert.equal(carte.titre, "Écrire à SAS PAUL LEGRAND");
    assert.deepEqual(
      carte.details.map((d) => d.libelle),
      ["Écran", "À", "Objet", "Message"],
    );
    assert.equal(carte.details.find((d) => d.libelle === "Message")?.valeur, "Bonjour,\nPourrions-nous…");
    assert.ok(!carte.details.some((d) => ["a", "objet", "corps", "composer"].includes(d.libelle)));
  });

  test("sans adresse, la carte le dit au lieu d'inventer", () => {
    const carte = decrireProposition(brouillon({ objet: "Rendez-vous", corps: "Bonjour" }));
    assert.equal(carte.details.find((d) => d.libelle === "À")?.valeur, "adresse à compléter dans la messagerie");
  });

  test("le bouton ouvre la messagerie préremplie, et rien ne part tout seul", () => {
    const p = brouillon({ a: "contact@laine.fr", objet: "Rendez-vous", corps: "Bonjour" });
    assert.equal(natureProposition(p), "formulaire");
    assert.equal(libelleProposition(p), "Ouvrir le message prérempli");
    const v = verdictProposition(p, [], ["crm", "mail"]);
    assert.ok(v.ouvrable);
    if (v.ouvrable) assert.match(v.href, /^\/mail\?composer=1&a=contact%40laine\.fr&objet=Rendez-vous&corps=Bonjour$/);
  });

  test("un formulaire du CRM garde son libellé", () => {
    const p = proposition({ type: "CreateDraft", path: "/crm/pistes/nouveau", defaults: { first_name: "Jean" } });
    assert.equal(libelleProposition(p), "Ouvrir le formulaire prérempli");
  });
});
