import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { MODELES_SESSION, TYPES_ACTION, type CibleAction } from "@/config/sessions";
import { ressourceParSlug } from "@/config/ressources";
import { trierPrefill } from "@/lib/agents/prefill";
import { estBrouillonDeMessage, libelleProposition, verdictProposition } from "@/lib/agents/proposition";
import {
  COURRIEL_MAX,
  formeDuChamp,
  instantLisible,
  nomDuLocuteur,
  nommer,
  rapportNomme,
  texteDuCompteRendu,
  valeurLisible,
} from "@/lib/sessions/lecture";
import { ouvreUneTrace, plageDemandee } from "@/lib/sessions/plage";
import { prenomEtNom, propositionDEnvoi, propositionsDuRapport } from "@/lib/sessions/propositions";

/**
 * Ce qu'un compte-rendu permet d'OUVRIR — et ce que l'écran en montre.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 05/10/2026 : « fais en sorte qu'il puisse proposer autre chose que des
 * tâches. » Le relevé a montré que le compte-rendu proposait DÉJÀ autre chose —
 * la fiche d'une société évoquée — et que ce bouton était mort : il visait
 * `/erp/prospects/nouveau`, un écran retiré un mois plus tôt. Il sortait grisé,
 * « écran inconnu », et personne ne l'avait relié à sa cause.
 *
 * Le premier test de ce fichier est donc celui qui manquait : CHAQUE cible
 * déclarée au registre des séances mène à un écran qui existe, et chaque champ
 * qu'elle préremplit est un champ de cet écran.
 */

const tout = (v: unknown) => JSON.stringify(v);

/** Un rapport de réunion déjà normalisé, comme la base le garde. */
const RAPPORT = {
  resume: "La commande de chêne est actée. La date de pose de l'Hôtel du Port n'est pas garantie.",
  sujets: [{ sujet: "Commande de chêne", synthese: "Trois semaines de délai.", citation: "", debut_ms: 14_000 }],
  decisions: [{ decision: "Commander les deux lots de chêne", contexte: "Délai de trois semaines", qui: "speaker_1", citation: "c'est acté, on commande les deux lots de chêne cette semaine" }],
  actions: [
    { action: "Passer la commande de chêne", type: "tache", responsable: "speaker_2", echeance: "avant mercredi", echeance_iso: "2026-10-07", objet_message: "", brouillon: "", qui: "speaker_1", citation: "Karim, tu passes la commande avant mercredi" },
    { action: "Rappeler Paul Martin pour valider les dimensions", type: "relance", responsable: "Claire", echeance: "vendredi", echeance_iso: "2026-10-09", objet_message: "", brouillon: "", qui: "speaker_3", citation: "" },
    { action: "Écrire à l'Hôtel du Port pour confirmer la date", type: "message", responsable: "Marie", echeance: "", echeance_iso: "", objet_message: "Confirmation de la pose du 20 octobre", brouillon: "Nous vous confirmons la pose prévue le 20 octobre.", qui: "speaker_1", citation: "" },
    { action: "Préparer le devis de la boulangerie Martin", type: "devis", responsable: "Claire", echeance: "avant jeudi", echeance_iso: "2026-10-08", objet_message: "", brouillon: "", qui: "speaker_3", citation: "" },
  ],
  chiffres: [{ valeur: "4 800 euros", objet: "Devis de la scierie", qui: "speaker_2", citation: "" }],
  suites_commerciales: [
    { societe: "Boulangerie Martin", interlocuteur: "Paul Martin", telephone: "02 31 55 01 01", courriel: "", besoin: "Refaire le comptoir", suite: "Devis avant jeudi", qui: "speaker_3", citation: "" },
  ],
  points_vigilance: ["Un poseur en moins : la date n'est pas garantie."],
  points_ouverts: ["Réparer la plaqueuse ou la remplacer ?"],
};

const LOCUTEURS = [
  { id: "speaker_1", nom: "Marie" },
  { id: "speaker_2", nom: "Karim" },
  { id: "speaker_3" },
];

const proposer = (rapport: Record<string, unknown> = RAPPORT, plus: Partial<Parameters<typeof propositionsDuRapport>[0]> = {}) =>
  propositionsDuRapport({
    type: "reunion",
    rapport,
    titreSession: "Point d'atelier du lundi",
    dateSession: "05/10/2026",
    idSession: "9f0c1a2b-0000-4000-8000-000000000001",
    locuteurs: LOCUTEURS,
    lecteur: "Marie Durand",
    ...plus,
  });

/** Toutes les cibles déclarées au registre, avec le champ qui les porte. */
function ciblesDuRegistre(): { ou: string; cible: CibleAction }[] {
  return Object.values(MODELES_SESSION).flatMap((m) =>
    m.champs.flatMap((c) => [
      ...(c.cible ? [{ ou: `${m.id}.${c.cle}`, cible: c.cible }] : []),
      ...Object.entries(c.ciblesParValeur?.cibles ?? {}).map(([v, cible]) => ({ ou: `${m.id}.${c.cle}[${v}]`, cible })),
    ]),
  );
}

describe("le registre : chaque suite mène quelque part", () => {
  test("⚠️  chaque cible vise un écran qui EXISTE — le bouton mort du 05/09/2026", () => {
    const cibles = ciblesDuRegistre();
    assert.ok(cibles.length >= 6);
    for (const { ou, cible } of cibles) {
      const v = verdictProposition({ type: "CreateDraft", path: cible.chemin, defaults: {} });
      assert.ok(v.ouvrable, `${ou} → ${cible.chemin} : ${v.ouvrable ? "" : v.motif}`);
    }
    // Celui qui était visé, et qui n'existe plus.
    assert.equal(verdictProposition({ path: "/erp/prospects/nouveau" }).ouvrable, false);
  });

  test("⚠️  chaque champ prérempli est un champ de l'écran visé — sinon le bouton promet plus qu'il ne pose", () => {
    for (const { ou, cible } of ciblesDuRegistre()) {
      if (cible.genre === "message") continue;
      const slug = cible.chemin.split("/")[2];
      const ressource = ressourceParSlug(slug);
      assert.ok(ressource, `${ou} : aucune ressource « ${slug} »`);
      const champs = new Set([...ressource.champs, ...(ressource.champsOptionnels ?? [])].map((c) => c.nom));
      const poses = [
        ...Object.values(cible.correspondance),
        ...(cible.description ? [cible.description] : []),
        ...(cible.personne ? [cible.personne.prenom, cible.personne.nom] : []),
      ];
      for (const champ of poses) assert.ok(champs.has(champ), `${ou} : « ${champ} » n'est pas un champ de ${cible.chemin}`);
    }
  });

  test("les types d'action du registre ont chacun un libellé, et un seul par défaut : la tâche", () => {
    const type = MODELES_SESSION.reunion.champs.find((c) => c.cle === "actions")?.colonnes?.find((c) => c.cle === "type");
    assert.deepEqual(type?.valeurs, [...TYPES_ACTION]);
    assert.equal(type?.defaut, "tache");
    for (const t of TYPES_ACTION) assert.ok(type?.libelles?.[t], t);
  });
});

describe("une suite par nature", () => {
  const suites = proposer();
  const parChemin = (chemin: string) => suites.filter((s) => s.chemin === chemin);

  test("⚠️  le type de l'action choisit l'écran : planning, CRM, messagerie, devis", () => {
    assert.deepEqual(
      suites.map((s) => [s.intitule.split(" ")[0], s.cible]),
      [
        ["Passer", "Tâche du planning"],
        ["Rappeler", "Relance du CRM"],
        ["Écrire", "Message à écrire"],
        ["Préparer", "Devis à préparer"],
        ["Boulangerie", "Piste du CRM"],
      ],
    );
    // Toutes ouvrables, et aucune ne perd une valeur en route.
    for (const s of suites) {
      const v = verdictProposition(s.proposition);
      assert.ok(v.ouvrable, s.intitule);
      if (s.chemin === "/mail" || !v.ouvrable) continue;
      const ressource = ressourceParSlug(s.chemin.split("/")[2]);
      assert.ok(ressource);
      const tri = trierPrefill(ressource, new URLSearchParams(v.href.split("?")[1] ?? ""));
      assert.deepEqual(tri.ignores, [], `${s.intitule} : une valeur serait écartée par le formulaire`);
    }
  });

  test("une tâche : l'intitulé, l'échéance DATÉE, et une description qui dit d'où elle vient", () => {
    const d = parChemin("/gantt/taches/nouveau")[0].proposition.defaults ?? {};
    assert.equal(d.subject, "Passer la commande de chêne");
    assert.equal(d.exp_end_date, "2026-10-07");
    assert.match(String(d.description), /Responsable annoncé en réunion : Karim — à confirmer\./);
    assert.match(String(d.description), /Extrait : « Karim, tu passes la commande avant mercredi » — Marie/);
    assert.match(String(d.description), /Issu de « Point d'atelier du lundi » du 05\/10\/2026\./);
    assert.equal("project" in d, false, "aucun projet n'est deviné depuis un nom prononcé");
  });

  test("une relance : dans le CRM, avec son échéance", () => {
    const s = parChemin("/crm/relances/nouveau")[0];
    assert.equal(s.proposition.defaults?.title, "Rappeler Paul Martin pour valider les dimensions");
    assert.equal(s.proposition.defaults?.due_date, "2026-10-09");
    assert.deepEqual(s.precisions, ["Responsable annoncé : Claire", "Échéance : vendredi"]);
    assert.equal(libelleProposition(s.proposition), "Ouvrir le formulaire prérempli");
  });

  test("⚠️  un message : la messagerie, sur un brouillon SIGNÉ de celui qui lit — et sans destinataire", () => {
    const s = parChemin("/mail")[0];
    assert.ok(estBrouillonDeMessage(s.proposition));
    assert.equal(libelleProposition(s.proposition), "Ouvrir le message prérempli");
    const d = s.proposition.defaults ?? {};
    assert.equal(d.objet, "Confirmation de la pose du 20 octobre");
    assert.equal(d.corps, "Bonjour,\n\nNous vous confirmons la pose prévue le 20 octobre.\n\nCordialement,\nMarie Durand");
    assert.equal("a" in d, false, "une adresse dictée ne se reconstitue pas");
    assert.ok(s.precisions.includes("Brouillon prêt à relire"));
  });

  test("un message sans brouillon retenu : l'objet est l'action, et le texte reste à écrire", () => {
    const sans = structuredClone(RAPPORT);
    Object.assign(sans.actions[2], { objet_message: "", brouillon: "" });
    const s = proposer(sans, { lecteur: null }).find((x) => x.chemin === "/mail");
    assert.equal(s?.proposition.defaults?.objet, "Écrire à l'Hôtel du Port pour confirmer la date");
    assert.equal(s?.proposition.defaults?.corps, "Bonjour,\n\nCordialement,");
    assert.ok(s?.precisions.includes("Message à rédiger"));
  });

  test("⚠️  un devis s'ouvre VIDE, et le bouton le dit : « Ouvrir l'écran », pas « prérempli »", () => {
    const s = parChemin("/erp/devis/nouveau")[0];
    assert.equal(s.proposition.defaults, undefined);
    assert.equal(libelleProposition(s.proposition), "Ouvrir l'écran");
    const v = verdictProposition(s.proposition);
    assert.deepEqual(v, { ouvrable: true, href: "/erp/devis/nouveau" });
  });

  test("une société évoquée : une PISTE, la personne en prénom et nom, le numéro dicté", () => {
    const d = parChemin("/crm/pistes/nouveau")[0].proposition.defaults ?? {};
    assert.deepEqual(d, { organization: "Boulangerie Martin", mobile_no: "02 31 55 01 01", first_name: "Paul", last_name: "Martin" });
  });

  test("un compte-rendu d'AVANT les types : toutes ses actions restent des tâches", () => {
    const ancien = { actions: [{ action: "Relancer le fournisseur", responsable: "Paul", echeance: "vendredi", echeance_iso: "" }] };
    const [s] = proposer(ancien);
    assert.equal(s.chemin, "/gantt/taches/nouveau");
    assert.match(String(s.proposition.defaults?.description), /Échéance annoncée : « vendredi »\./);
  });

  test("un écran retiré à la personne : la suite est grisée, avec son motif", () => {
    const tache = proposer()[0];
    assert.deepEqual(verdictProposition(tache.proposition, ["gantt/taches"]), { ouvrable: false, motif: "écran non accessible" });
  });

  test("l'audit garde son plan d'action en tâches ; l'entretien ne propose rien à créer", () => {
    const audit = propositionsDuRapport({
      type: "audit",
      rapport: { plan_action: [{ action: "Remplacer l'extincteur", responsable: "", echeance: "", echeance_iso: "2026-11-01" }] },
      titreSession: "Audit sécurité",
      dateSession: null,
      idSession: "x",
    });
    assert.deepEqual(audit.map((a) => [a.chemin, a.proposition.defaults?.exp_end_date]), [["/gantt/taches/nouveau", "2026-11-01"]]);
    assert.deepEqual(
      propositionsDuRapport({ type: "entretien", rapport: { objectifs: [{ objectif: "Former un apprenti" }] }, titreSession: "E", dateSession: null, idSession: "x" }),
      [],
    );
  });
});

describe("le nom d'une personne", () => {
  test("prénom et nom, civilité comprise", () => {
    assert.deepEqual(prenomEtNom("Paul Martin"), { prenom: "Paul", nom: "Martin" });
    assert.deepEqual(prenomEtNom("Jean-Pierre de la Tour"), { prenom: "Jean-Pierre", nom: "de la Tour" });
    assert.deepEqual(prenomEtNom("Madame Sophie Martin"), { prenom: "Sophie", nom: "Martin" });
    assert.deepEqual(prenomEtNom("M. Leroy"), { prenom: "M.", nom: "Leroy" });
    assert.deepEqual(prenomEtNom("Mme Leroy"), { prenom: "Mme", nom: "Leroy" });
    assert.deepEqual(prenomEtNom("Claire"), { prenom: "Claire", nom: "" });
  });

  test("⚠️  ce qui n'est pas un nom ne devient pas une personne", () => {
    assert.equal(prenomEtNom(""), null);
    assert.equal(prenomEtNom("speaker_2"), null);
    assert.equal(prenomEtNom("Intervenant 2"), null);
    assert.equal(prenomEtNom("le directeur des achats"), null);
    // Sans personne nommée, la société tient lieu de prénom — seul champ obligatoire d'une piste.
    const sans = { suites_commerciales: [{ societe: "Scierie du Bessin", interlocuteur: "le commercial" }] };
    assert.deepEqual(proposer(sans)[0].proposition.defaults, { organization: "Scierie du Bessin", first_name: "Scierie du Bessin" });
  });
});

describe("les intervenants sous leur nom", () => {
  test("nommé, il prend son nom ; sinon « Intervenant 2 » — jamais « speaker_2 »", () => {
    assert.equal(nomDuLocuteur("speaker_1", LOCUTEURS), "Marie");
    assert.equal(nomDuLocuteur("speaker_3", LOCUTEURS), "Intervenant 3");
    assert.equal(nomDuLocuteur("speaker_3"), "Intervenant 3");
    assert.equal(nomDuLocuteur("Voix A"), "Voix A", "un identifiant d'une autre forme est rendu tel quel");
  });

  test("⚠️  dans un texte : l'identifiant entier, pas son début", () => {
    const douze = [...LOCUTEURS, { id: "speaker_12", nom: "Zoé" }];
    assert.equal(nommer("speaker_1 demande à speaker_12 et à speaker_3.", douze), "Marie demande à Zoé et à Intervenant 3.");
    // Écrit autrement par le modèle : c'est le numéro qui désigne la personne.
    assert.equal(nommer("Selon Speaker 2, c'est faisable.", LOCUTEURS), "Selon Karim, c'est faisable.");
    assert.equal(nommer("Selon speaker 7, c'est faisable.", LOCUTEURS), "Selon Intervenant 7, c'est faisable.");
    assert.equal(nommer("mon_speaker_1x reste tel quel", LOCUTEURS), "mon_speaker_1x reste tel quel");
    assert.equal(nommer("Rien à nommer ici.", LOCUTEURS), "Rien à nommer ici.");
  });

  test("le compte-rendu entier est nommé — sans toucher à l'original", () => {
    const nomme = rapportNomme(RAPPORT, LOCUTEURS);
    assert.equal(nomme.decisions[0].qui, "Marie");
    assert.equal(nomme.actions[0].responsable, "Karim");
    assert.equal(nomme.actions[1].qui, "Intervenant 3");
    assert.equal(nomme.sujets[0].debut_ms, 14_000, "ce qui n'est pas du texte n'est pas touché");
    assert.equal(RAPPORT.decisions[0].qui, "speaker_1");
    // Et les suites à donner parlent le même langage que la page.
    assert.equal(tout(proposer()).includes("speaker_"), false);
  });
});

describe("ce que l'écran montre", () => {
  const reunion = MODELES_SESSION.reunion;
  const sujets = reunion.champs.find((c) => c.cle === "sujets")!;
  const type = reunion.champs.find((c) => c.cle === "actions")!.colonnes!.find((c) => c.cle === "type")!;

  test("⚠️  les sujets d'un ANCIEN compte-rendu — de simples titres — restent une liste", () => {
    assert.equal(formeDuChamp(sujets, ["Le chêne", "La plaqueuse"]), "liste");
    assert.equal(formeDuChamp(sujets, [{ sujet: "Le chêne", synthese: "…" }]), "blocs");
    assert.equal(formeDuChamp(sujets, []), "blocs");
  });

  test("le type d'une action se lit en français ; absent, il vaut « Tâche »", () => {
    assert.equal(valeurLisible(type, "relance"), "Relance");
    assert.equal(valeurLisible(type, ""), "Tâche");
    assert.equal(valeurLisible(type, undefined), "Tâche");
    assert.equal(valeurLisible({}, "majeure"), "majeure");
  });

  test("l'instant d'un passage", () => {
    assert.equal(instantLisible(0), "0:00");
    assert.equal(instantLisible(31_000), "0:31");
    assert.equal(instantLisible(754_000), "12:34");
    assert.equal(instantLisible(3_754_000), "1:02:34");
  });
});

describe("le compte-rendu, à envoyer", () => {
  const texte = texteDuCompteRendu({ type: "reunion", rapport: rapportNomme(RAPPORT, LOCUTEURS), titre: "Point d'atelier du lundi", date: "05/10/2026", signataire: "Marie Durand" });

  test("l'essentiel, les décisions, qui fait quoi pour quand, ce qui reste ouvert", () => {
    assert.match(texte, /^Bonjour,\n\nVoici le compte-rendu de « Point d'atelier du lundi » du 05\/10\/2026\.\n/);
    assert.match(texte, /\nL'ESSENTIEL\nLa commande de chêne est actée\./);
    assert.match(texte, /\nDÉCISIONS ACTÉES\n– Commander les deux lots de chêne \(Contexte : Délai de trois semaines\)\n/);
    assert.match(texte, /\n– Passer la commande de chêne \(Responsable : Karim ; Échéance : avant mercredi\)\n/);
    assert.match(texte, /\nPOINTS EN SUSPENS\n– Réparer la plaqueuse ou la remplacer \?\n\nCordialement,\nMarie Durand$/);
  });

  test("⚠️  ce qui est noté pour SOI ne part pas : sociétés évoquées, points de vigilance, brouillons", () => {
    for (const interdit of ["Boulangerie Martin (", "02 31 55 01 01", "Refaire le comptoir", "Un poseur en moins", "Nous vous confirmons", "Relance", "Tâche", "2026-10-07", "speaker_"]) {
      assert.equal(texte.includes(interdit), false, interdit);
    }
  });

  test("⚠️  borné, coupé à une fin de ligne, et la coupe est DITE", () => {
    const long = { ...RAPPORT, points_ouverts: Array.from({ length: 120 }, (_, i) => `Question numéro ${i + 1} restée sans réponse à l'issue de la réunion.`) };
    const coupe = texteDuCompteRendu({ type: "reunion", rapport: long, titre: "Longue réunion", signataire: "Marie Durand" });
    assert.ok(coupe.length <= COURRIEL_MAX, `${coupe.length} caractères`);
    assert.match(coupe, /\n\(…\) La suite figure dans le compte-rendu complet\.\n\nCordialement,\nMarie Durand$/);
    // La dernière ligne gardée est entière.
    assert.match(coupe.split("\n(…)")[0].trimEnd().split("\n").at(-1) ?? "", /restée sans réponse à l'issue de la réunion\.$/);
  });

  test("la proposition : un brouillon dans la messagerie — rien, pour un rapport vide", () => {
    const p = propositionDEnvoi({ type: "reunion", rapport: RAPPORT, titreSession: "Point d'atelier du lundi", dateSession: "05/10/2026", locuteurs: LOCUTEURS, lecteur: "Marie Durand" });
    assert.ok(p && estBrouillonDeMessage(p));
    assert.equal(p.defaults?.objet, "Compte-rendu — Point d'atelier du lundi (05/10/2026)");
    assert.equal(p.defaults?.corps, texte);
    assert.ok(verdictProposition(p).ouvrable);
    assert.equal(propositionDEnvoi({ type: "reunion", rapport: null, titreSession: "T", dateSession: null }), null);
    assert.equal(propositionDEnvoi({ type: "reunion", rapport: { resume: "", actions: [] }, titreSession: "T", dateSession: null }), null);
  });

  test("une synthèse d'entretien et un rapport d'audit s'envoient de la même façon", () => {
    const entretien = texteDuCompteRendu({ type: "entretien", rapport: { resume: "Bilan positif.", objectifs: [{ objectif: "Former un apprenti", echeance: "juin" }] }, titre: "Entretien annuel" });
    assert.match(entretien, /RÉSUMÉ DE L'ENTRETIEN\nBilan positif\.\n\nOBJECTIFS ET ENGAGEMENTS\n– Former un apprenti \(Échéance : juin\)\n\nCordialement,$/);
    const audit = texteDuCompteRendu({ type: "audit", rapport: { non_conformites: [{ ecart: "Extincteur périmé", gravite: "majeure", exigence: "Vérification annuelle" }] }, titre: "Audit" });
    assert.match(audit, /– Extincteur périmé \(Gravité : majeure ; Exigence concernée : Vérification annuelle\)/);
  });
});

describe("l'enregistrement, servi par plages", () => {
  test("les trois formes d'une demande", () => {
    assert.deepEqual(plageDemandee("bytes=0-499", 1000), { debut: 0, fin: 499 });
    assert.deepEqual(plageDemandee("bytes=500-", 1000), { debut: 500, fin: 999 });
    assert.deepEqual(plageDemandee("bytes=-200", 1000), { debut: 800, fin: 999 });
    // La sonde de Safari.
    assert.deepEqual(plageDemandee("bytes=0-1", 1000), { debut: 0, fin: 1 });
    // Une fin au-delà du fichier est ramenée à sa taille.
    assert.deepEqual(plageDemandee("bytes=900-5000", 1000), { debut: 900, fin: 999 });
    assert.deepEqual(plageDemandee("bytes=-5000", 1000), { debut: 0, fin: 999 });
  });

  test("⚠️  hors du fichier : le navigateur doit l'apprendre ; illisible : le fichier entier", () => {
    assert.equal(plageDemandee("bytes=1000-", 1000), "insatisfiable");
    assert.equal(plageDemandee("bytes=-0", 1000), "insatisfiable");
    for (const illisible of [null, "", "bytes=", "bytes=-", "bytes=a-b", "items=0-5", "bytes=0-1,5-9", "bytes=500-100"]) {
      assert.equal(plageDemandee(illisible, 1000), null, String(illisible));
    }
    assert.equal(plageDemandee("bytes=0-", 0), null);
  });

  test("⚠️  une écoute, une trace — et aucune plage ne permet d'y échapper", () => {
    const t0 = 1_000_000;
    assert.equal(ouvreUneTrace("dirigeant:seance-a", t0), true, "la première demande est consignée, quelle que soit sa plage");
    assert.equal(ouvreUneTrace("dirigeant:seance-a", t0 + 5_000), false, "les morceaux suivants de la même écoute ne le sont pas");
    assert.equal(ouvreUneTrace("dirigeant:seance-b", t0 + 5_000), true, "une autre séance est une autre écoute");
    assert.equal(ouvreUneTrace("autre:seance-a", t0 + 5_000), true, "une autre personne aussi");
    assert.equal(ouvreUneTrace("dirigeant:seance-a", t0 + 11 * 60_000), true, "dix minutes plus tard, c'est une nouvelle écoute");
  });
});
