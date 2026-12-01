import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { MODELES_SESSION } from "@/config/sessions";
import { consigneDAnalyse, dialogueLisible, messageDeSeance, squelette, voixSansNom } from "@/lib/sessions/consigne";
import { nombreDit, nombreEnLettres } from "@/lib/sessions/nombres";
import { extraireJson, montantsNonDits, normaliser, toursDeParole } from "@/lib/sessions/rapport";

import { DATE_SEANCE, NOMS, SEGMENTS, TITRE, TRANSCRIPTION } from "./donnees/reunion";

/**
 * Ce qu'on fait de la réponse d'un modèle avant de l'appeler « compte-rendu ».
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 05/10/2026 : « améliore les résumés de réunion, et fais en sorte qu'il
 * puisse proposer autre chose que des tâches. » La consigne a été refaite — mais
 * une consigne ne se teste pas sans payer un modèle. Ce qui se teste, et qui
 * sépare un compte-rendu d'un texte plausible, c'est ce que le CODE fait de la
 * réponse : chaque citation cherchée là où elle a été dite, chaque montant
 * retrouvé ou signalé, chaque brouillon de message écarté s'il porte une chose
 * que la séance n'a pas dite.
 *
 * Aucun de ces cas n'appelle un fournisseur : la séance est écrite à la main
 * (`donnees/reunion.ts`), et les réponses du « modèle » aussi.
 */

const REUNION = MODELES_SESSION.reunion;
const DIALOGUE = dialogueLisible(SEGMENTS, TRANSCRIPTION, NOMS);

const normaliserReunion = (reponse: Record<string, unknown>, noms = NOMS) =>
  normaliser(reponse, REUNION, dialogueLisible(SEGMENTS, TRANSCRIPTION, noms), SEGMENTS, noms);

const blocs = (rapport: Record<string, unknown>, cle: string) => rapport[cle] as Record<string, unknown>[];

describe("un nombre a-t-il été dit ?", () => {
  test("en toutes lettres, comme on le prononce", () => {
    assert.equal(nombreEnLettres(0), "zéro");
    assert.equal(nombreEnLettres(21), "vingt et un");
    assert.equal(nombreEnLettres(71), "soixante et onze");
    assert.equal(nombreEnLettres(80), "quatre-vingts");
    assert.equal(nombreEnLettres(91), "quatre-vingt-onze");
    assert.equal(nombreEnLettres(200), "deux cents");
    assert.equal(nombreEnLettres(201), "deux cent un");
    assert.equal(nombreEnLettres(1_000), "mille");
    assert.equal(nombreEnLettres(1_200), "mille deux cents");
    assert.equal(nombreEnLettres(15_200), "quinze mille deux cents");
    assert.equal(nombreEnLettres(2_000_000), "deux millions");
    assert.equal(nombreEnLettres(1.5), null);
    assert.equal(nombreEnLettres(-3), null);
  });

  test("⚠️  le même montant, sous les trois écritures d'une transcription", () => {
    // En chiffres, avec ou sans séparateur.
    assert.ok(nombreDit("le devis est à 4 800 euros", 4_800));
    assert.ok(nombreDit("le devis est à 4800 euros", 4_800));
    // En lettres — y compris en fin de phrase, et avec ou sans trait d'union.
    assert.ok(nombreDit("il demande mille deux cents euros.", 1_200));
    assert.ok(nombreDit("Quatre-vingt-dix euros la pièce", 90));
    assert.ok(nombreDit("quatre vingt dix euros la pièce", 90));
    // En forme mixte.
    assert.ok(nombreDit("autour de 15 mille euros", 15_000));
    assert.ok(nombreDit("on parle de 1,5 million", 1_500_000));
  });

  test("⚠️  un montant qui n'a PAS été dit n'est pas retrouvé par un voisin", () => {
    assert.equal(nombreDit("le devis est à 4 800 euros", 8_400), false);
    assert.equal(nombreDit("on se voit en 2026", 20), false, "« 20 » n'est pas dans « 2026 »");
    assert.equal(nombreDit("mille deux cents euros", 1_300), false);
    // « 1,5 m » est un mètre et demi, pas un million et demi.
    assert.equal(nombreDit("un plan de travail de 1,5 m de large", 1_500_000), false);
  });

  test("la séance d'essai : ce qui s'y est dit, et ce qui ne s'y est pas dit", () => {
    assert.ok(nombreDit(DIALOGUE, 4_800), "« 4 800 euros », en chiffres");
    assert.ok(nombreDit(DIALOGUE, 1_200), "« mille deux cents euros », en lettres");
    assert.ok(nombreDit(DIALOGUE, 15), "« quinze pour cent », en lettres");
    assert.equal(nombreDit(DIALOGUE, 5_200), false);
    assert.deepEqual(
      montantsNonDits(["Le chêne coûte 4 800 € et la réparation 1 200 €, soit 6 000 € en tout ; la remise demandée est de 15 %."], DIALOGUE),
      ["6 000 €"],
      "une somme calculée par le modèle n'a pas été dite",
    );
  });
});

describe("les tours de parole", () => {
  test("les segments consécutifs d'une même voix font UN tour — comme dans le dialogue envoyé", () => {
    const tours = toursDeParole(SEGMENTS, TRANSCRIPTION, NOMS);
    assert.equal(tours.length, DIALOGUE.split("\n").length);
    assert.deepEqual(tours.slice(0, 3).map((t) => t.qui), ["Marie", "Karim", "Marie"]);
    // Sans nom donné, l'identifiant du transcripteur.
    assert.equal(toursDeParole(SEGMENTS, TRANSCRIPTION, {})[1].qui, "speaker_2");
  });

  test("sans segments, il reste le texte : un tour par ligne, sans instant", () => {
    const tours = toursDeParole([], "Marie : on valide le devis.\nKarim : très bien.", {});
    assert.deepEqual(tours.map((t) => [t.qui, t.plat, t.reperes.length]), [
      ["Marie", "on valide le devis", 0],
      ["Karim", "très bien", 0],
    ]);
  });
});

/** Une réponse comme un bon modèle la rendrait. */
const BONNE_REPONSE = {
  sujets: [
    {
      sujet: "Commande de chêne",
      synthese: "La Scierie du Bessin annonce trois semaines de délai. Karim rappelle qu'il faut commander avant le 15 octobre pour tenir le chantier de l'Hôtel du Port.",
      citation: "La Scierie du Bessin annonce trois semaines de délai",
    },
    {
      sujet: "Panne de la plaqueuse de chants",
      synthese: "La machine est de nouveau en panne. La réparation est chiffrée, mais rien n'est tranché entre réparer et remplacer.",
      citation: "la plaqueuse de chants est encore tombée en panne vendredi",
    },
  ],
  decisions: [
    {
      decision: "Commander les deux lots de chêne cette semaine",
      contexte: "Le délai de la scierie est de trois semaines.",
      qui: "Marie",
      citation: "c'est acté, on commande les deux lots de chêne cette semaine",
    },
  ],
  actions: [
    {
      action: "Passer la commande de chêne à la Scierie du Bessin",
      type: "tache",
      responsable: "Karim",
      echeance: "avant mercredi",
      echeance_iso: "2026-10-07",
      objet_message: "",
      brouillon: "",
      qui: "Marie",
      citation: "Karim, tu passes la commande avant mercredi",
    },
    {
      action: "Rappeler Paul Martin pour valider les dimensions du comptoir",
      type: "Relance",
      responsable: "Claire",
      echeance: "vendredi",
      echeance_iso: "2026-10-09",
      objet_message: "",
      brouillon: "",
      qui: "Claire",
      citation: "je rappelle Paul Martin vendredi pour valider les dimensions du comptoir",
    },
    {
      action: "Écrire à l'Hôtel du Port pour confirmer la date de pose",
      type: "message",
      responsable: "Marie",
      echeance: "",
      echeance_iso: "",
      objet_message: "Confirmation de la pose du 20 octobre",
      brouillon:
        "Bonjour,\n\nNous vous confirmons la pose prévue le 20 octobre. Nous serons deux poseurs au lieu de trois.\n\nCordialement,\nMarie Durand",
      qui: "Marie",
      citation: "j'écris à l'hôtel pour confirmer la date du 20 octobre",
    },
    {
      action: "Préparer le devis de la boulangerie Martin",
      type: "devis",
      responsable: "Claire",
      echeance: "avant jeudi",
      echeance_iso: "2026-10-08",
      objet_message: "",
      brouillon: "",
      qui: "Claire",
      citation: "Je prépare le devis pour la boulangerie Martin avant jeudi",
    },
  ],
  chiffres: [
    { valeur: "4 800 euros", objet: "Devis de la scierie pour les deux lots de chêne", qui: "Karim", citation: "Le devis de la scierie est à 4 800 euros pour les deux lots" },
  ],
  suites_commerciales: [
    {
      societe: "Boulangerie Martin",
      interlocuteur: "Paul Martin",
      telephone: "02 31 55 01 01",
      courriel: "paul.martin@boulangerie-martin.fr",
      besoin: "Refaire le comptoir et trois présentoirs",
      suite: "Devis avant jeudi",
      qui: "Claire",
      citation: "il veut refaire le comptoir et trois présentoirs",
    },
  ],
  points_vigilance: ["Julien est en arrêt : Karim ne garantit pas la date de pose de l'Hôtel du Port."],
  points_ouverts: ["Réparer la plaqueuse de chants ou la remplacer ?"],
  resume:
    "La commande des deux lots de chêne est actée pour cette semaine, pour 4 800 euros. La date de pose de l'Hôtel du Port, le 20 octobre, n'est pas garantie. La réparation de la plaqueuse coûterait 1 200 euros ; rien n'est décidé.",
};

describe("ce qu'on garde de la réponse", () => {
  const rapport = normaliserReunion(BONNE_REPONSE);

  test("toutes les sections du registre existent, dans leur forme", () => {
    for (const champ of REUNION.champs) {
      const v = rapport[champ.cle];
      if (champ.forme === "texte") assert.equal(typeof v, "string", champ.cle);
      else assert.ok(Array.isArray(v), champ.cle);
    }
    // Une réponse vide ne plante rien et n'invente rien.
    const vide = normaliserReunion({});
    assert.equal(vide.resume, "");
    assert.deepEqual(vide.actions, []);
    assert.equal("montants_a_verifier" in vide, false);
  });

  test("⚠️  une citation est datée au SEGMENT qui la porte, pas au début du tour", () => {
    // « Le devis de la scierie est à 4 800 euros » est le TROISIÈME segment du
    // tour de Karim : le tour commence à 14 s, la phrase à 31 s.
    assert.equal(blocs(rapport, "chiffres")[0].debut_ms, 31_000);
    // Les deux sujets : leur repère ramène au passage.
    assert.deepEqual(blocs(rapport, "sujets").map((b) => b.debut_ms), [14_000, 174_000]);
    assert.equal(blocs(rapport, "decisions")[0].debut_ms, 40_000);
  });

  test("le type d'une action : reconnu malgré la casse, l'accent ou un synonyme — et « tache » par défaut", () => {
    assert.deepEqual(blocs(rapport, "actions").map((a) => a.type), ["tache", "relance", "message", "devis"]);
    const autres = normaliserReunion({
      actions: [
        { action: "A", type: "Tâche" },
        { action: "B", type: "e-mail" },
        { action: "C", type: "rendez-vous" },
        { action: "D", type: "n'importe quoi" },
        { action: "E" },
      ],
    });
    assert.deepEqual(blocs(autres, "actions").map((a) => a.type), ["tache", "message", "relance", "tache", "tache"]);
  });

  test("⚠️  une gravité hors référentiel reste RÉTROGRADÉE : elle n'a pas de défaut", () => {
    const audit = normaliser(
      { non_conformites: [{ ecart: "Extincteur périmé", gravite: "moyenne" }, { ecart: "Issue encombrée", gravite: "Majeure" }, { ecart: "Sans cote" }] },
      MODELES_SESSION.audit,
      DIALOGUE,
      SEGMENTS,
      NOMS,
    );
    assert.deepEqual(blocs(audit, "non_conformites").map((b) => b.gravite), ["non cotée", "majeure", ""]);
  });

  test("une échéance qui a la forme d'une date sans en être une est retirée", () => {
    const r = normaliserReunion({ actions: [{ action: "A", echeance_iso: "2026-02-30" }, { action: "B", echeance_iso: "vendredi" }, { action: "C", echeance_iso: "2026-10-09" }] });
    assert.deepEqual(blocs(r, "actions").map((a) => a.echeance_iso), ["", "", "2026-10-09"]);
  });

  test("une ligne répétée, ou sans intitulé, n'est pas un bloc", () => {
    const r = normaliserReunion({
      decisions: [{ decision: "Commander le chêne" }, { decision: "commander le chêne." }, { decision: "" }, "pas un objet"],
      points_ouverts: ["Réparer ou remplacer ?", "réparer ou remplacer", ""],
    });
    assert.equal(blocs(r, "decisions").length, 1);
    assert.deepEqual(r.points_ouverts, ["Réparer ou remplacer ?"]);
  });
});

describe("ce que la séance n'a pas dit", () => {
  test("⚠️  une citation reformulée est effacée, et le bloc le DIT", () => {
    const r = normaliserReunion({
      decisions: [{ decision: "Commander le chêne", qui: "Marie", citation: "on valide la commande des deux lots de chêne" }],
    });
    const d = blocs(r, "decisions")[0];
    assert.equal(d.citation, "");
    assert.equal(d.citation_absente, true);
    assert.equal("debut_ms" in d, false);
  });

  test("⚠️  …sauf pour le REPÈRE d'un sujet : introuvable, il disparaît sans alarme", () => {
    const r = normaliserReunion({ sujets: [{ sujet: "Le chêne", synthese: "Délai de trois semaines.", citation: "ils ont discuté du bois et de ses délais" }] });
    const sujet = blocs(r, "sujets")[0];
    assert.equal(sujet.citation, "");
    assert.equal("citation_absente" in sujet, false, "la synthèse d'un sujet n'a jamais prétendu citer quelqu'un");
    assert.equal("qui" in sujet, false, "aucun « qui » n'est demandé pour un sujet");
  });

  test("⚠️  les bons mots attribués à la mauvaise personne : l'attribution est corrigée, et dite", () => {
    const r = normaliserReunion({
      decisions: [{ decision: "Commander le chêne", qui: "Karim", citation: "c'est acté, on commande les deux lots de chêne cette semaine" }],
    });
    const d = blocs(r, "decisions")[0];
    assert.equal(d.qui, "Marie");
    assert.equal(d.qui_corrige, true);
  });

  test("une citation à cheval sur deux voix n'est le tour de parole de personne", () => {
    const r = normaliserReunion({
      decisions: [{ decision: "X", qui: "Karim", citation: "Je m'en occupe. Claire, la boulangerie Martin" }],
    });
    assert.equal(blocs(r, "decisions")[0].citation_absente, true);
  });

  test("⚠️  le numéro dicté en chiffres est gardé ; l'adresse dictée en toutes lettres n'est PAS reconstituée", () => {
    const s = blocs(normaliserReunion(BONNE_REPONSE), "suites_commerciales")[0];
    assert.equal(s.telephone, "02 31 55 01 01");
    assert.equal(s.courriel, "", "« paul point martin arobase… » n'est pas une adresse lue");
    assert.equal(s.courriel_absent, true);
  });

  test("⚠️  un montant du compte-rendu que personne n'a prononcé est SIGNALÉ", () => {
    const juste = normaliserReunion(BONNE_REPONSE);
    assert.equal("montants_a_verifier" in juste, false, "4 800 € (en chiffres) et 1 200 € (en lettres) ont été dits");

    const faux = normaliserReunion({
      ...BONNE_REPONSE,
      resume: "La commande de chêne est actée pour 5 800 euros. La remise demandée par la boulangerie est de 15 %.",
      decisions: [{ decision: "Commander le chêne, soit 6 000 € avec la réparation" }],
    });
    assert.deepEqual(faux.montants_a_verifier, ["5 800 euros", "6 000 €"]);
  });
});

describe("le brouillon d'un message", () => {
  const action = (plus: Record<string, unknown>) =>
    blocs(normaliserReunion({ actions: [{ action: "Écrire à l'Hôtel du Port", type: "message", ...plus }] }), "actions")[0];

  test("gardé pour un message — sans le « Bonjour » ni la signature que le modèle y a mis", () => {
    const a = blocs(normaliserReunion(BONNE_REPONSE), "actions")[2];
    assert.equal(a.brouillon, "Nous vous confirmons la pose prévue le 20 octobre. Nous serons deux poseurs au lieu de trois.");
    assert.equal(a.objet_message, "Confirmation de la pose du 20 octobre");
    assert.equal("brouillon_ecarte" in a, false);
  });

  test("⚠️  écarté EN ENTIER s'il porte un trou, une adresse ou un montant que la séance n'a pas dits", () => {
    for (const [brouillon, pourquoi] of [
      ["Bonjour [Nom du client], nous confirmons la pose.", "un texte à trous"],
      ["Nous confirmons la pose. Écrivez-nous à contact@atelier-durand.fr.", "une adresse inventée"],
      ["Nous confirmons la pose, pour un montant de 3 500 euros.", "un montant jamais prononcé"],
      ["Nous confirmons la pose : https://atelier-durand.fr/suivi", "un lien de son cru"],
      ["Écrivez à __PII_EMAIL_3__ pour confirmer.", "un marqueur du bouclier non restitué"],
    ] as const) {
      const a = action({ brouillon });
      assert.equal(a.brouillon, "", pourquoi);
      assert.equal(a.brouillon_ecarte, true, pourquoi);
    }
    // Un montant DIT en séance y a sa place.
    assert.notEqual(action({ brouillon: "Le devis de la scierie est de 4 800 euros." }).brouillon, "");
  });

  test("jamais gardé pour autre chose qu'un message", () => {
    const r = normaliserReunion({ actions: [{ action: "Refaire le planning", type: "tache", objet_message: "Planning", brouillon: "Voici le planning." }] });
    const a = blocs(r, "actions")[0];
    assert.equal(a.brouillon, "");
    assert.equal(a.objet_message, "");
    assert.equal("brouillon_ecarte" in a, false, "rien n'a été écarté : il n'y avait pas lieu d'en écrire un");
  });
});

describe("ce qui est envoyé au modèle", () => {
  test("⚠️  le résumé s'écrit EN DERNIER : il conclut ce qui vient d'être relevé", () => {
    const cles = [...squelette(REUNION).matchAll(/^ {2}"([a-z_]+)":/gm)].map((m) => m[1]);
    assert.deepEqual([...cles].sort(), REUNION.champs.map((c) => c.cle).sort(), "toutes les sections, et elles seules");
    assert.equal(cles.at(-1), "resume");
    assert.ok(cles.indexOf("decisions") < cles.indexOf("resume"));
    // L'audit aussi : son périmètre est un texte de synthèse.
    assert.match(squelette(MODELES_SESSION.audit).trim().split("\n").at(-2) ?? "", /"perimetre"/);
  });

  test("un sujet n'a pas de « qui » : son repère n'est la citation de personne", () => {
    const s = squelette(REUNION);
    assert.match(s, /"sujets": \[\{ "sujet": "…", "synthese": "…", "citation": "…" \}\]/);
    assert.match(s, /"decisions": \[\{ "decision": "…", "contexte": "…", "qui": "…", "citation": "…" \}\]/);
    assert.match(consigneDAnalyse(REUNION), /dans « sujets », il n'y a pas de « qui »/);
    // Un type sans sujets ni échéances n'en reçoit pas la consigne.
    assert.doesNotMatch(consigneDAnalyse(MODELES_SESSION.entretien), /REPÈRE|echeance_iso/);
  });

  test("la consigne nomme les quatre types d'action, et les deux champs du message", () => {
    const c = consigneDAnalyse(REUNION);
    for (const mot of ["« relance »", "« message »", "« devis »", "« tache »", "« objet_message »", "« brouillon »"]) {
      assert.ok(c.includes(mot), mot);
    }
  });

  test("⚠️  la séance est datée à l'heure de PARIS, pas à celle du serveur", () => {
    // Mardi 6 octobre, 0 h 30 à Paris — encore lundi 22 h 30 en temps universel.
    const m = messageDeSeance({ titre: TITRE, dateSeance: new Date("2026-10-05T22:30:00Z"), dialogue: "…", tronquee: false });
    assert.match(m, /^Séance du mardi 6 octobre 2026\./);
    assert.match(messageDeSeance({ titre: TITRE, dateSeance: DATE_SEANCE, dialogue: "…", tronquee: false }), /^Séance du lundi 5 octobre 2026\./);
    assert.match(messageDeSeance({ titre: TITRE, dialogue: "…", tronquee: true }), /Transcription tronquée/);
  });
});

describe("qui est qui", () => {
  const SANS_NOM = {};
  const proposer = (participants: unknown, noms: Record<string, string> = SANS_NOM) =>
    normaliserReunion({ participants }, noms).noms_proposes as { locuteur: string; nom: string }[] | undefined;

  test("la consigne ne demande des noms que s'il reste des voix anonymes", () => {
    assert.deepEqual(voixSansNom(SEGMENTS, SANS_NOM), ["speaker_1", "speaker_2", "speaker_3"]);
    assert.deepEqual(voixSansNom(SEGMENTS, { speaker_1: "Marie", speaker_2: "  " }), ["speaker_2", "speaker_3"]);
    assert.deepEqual(voixSansNom(SEGMENTS, NOMS), []);

    const avec = consigneDAnalyse(REUNION, ["speaker_2", "speaker_3"]);
    assert.match(avec, /« participants » — pour chaque voix restée sans nom \(speaker_2, speaker_3\)/);
    assert.match(avec, /continue de désigner cette\n {2}voix par son identifiant/);
    // En tête du squelette : savoir qui est qui aide à lire le reste.
    assert.match(squelette(REUNION, true), /^\{\n {2}"participants": \[\{ "locuteur": "…", "nom": "…", "citation": "…" \}\],\n {2}"sujets"/);
    // Tout le monde est nommé : la question n'est pas posée.
    assert.doesNotMatch(consigneDAnalyse(REUNION, []), /« participants »|"participants"/);
    assert.doesNotMatch(squelette(REUNION), /"participants"/);
  });

  test("⚠️  une proposition tient si le nom a été DIT — et pour une voix qui existe, sans nom", () => {
    const retenues = proposer([
      { locuteur: "speaker_2", nom: "Karim", citation: "Karim, tu passes la commande avant mercredi" },
      { locuteur: "speaker_3", nom: "Claire", citation: "Claire, la boulangerie Martin" },
      // Le nom n'est pas dans les mots cités.
      { locuteur: "speaker_1", nom: "Sophie", citation: "Bonjour à tous, on fait le point de la semaine" },
      // Une voix que la séance ne connaît pas.
      { locuteur: "speaker_9", nom: "Paul", citation: "J'ai vu Paul Martin jeudi" },
    ]);
    assert.deepEqual(retenues?.map((p) => [p.locuteur, p.nom]), [["speaker_2", "Karim"], ["speaker_3", "Claire"]]);
  });

  test("⚠️  jamais deux voix sous le même nom, jamais des mots qui n'ont pas été dits", () => {
    assert.deepEqual(
      proposer([
        { locuteur: "speaker_2", nom: "Karim", citation: "Karim, tu passes la commande avant mercredi" },
        { locuteur: "speaker_3", nom: "Karim", citation: "Karim, tu refais le planning de pose d'ici mercredi" },
        { locuteur: "speaker_1", nom: "Julien", citation: "Julien, tu nous dis ce que tu en penses" },
      ])?.map((p) => p.locuteur),
      ["speaker_2"],
    );
    // Une fonction, une minuscule, un identifiant : ce ne sont pas des noms.
    assert.equal(
      proposer([
        { locuteur: "speaker_2", nom: "le chef d'atelier", citation: "Karim, tu passes la commande avant mercredi" },
        { locuteur: "speaker_2", nom: "speaker_2", citation: "Karim, tu passes la commande avant mercredi" },
      ]),
      undefined,
    );
  });

  test("⚠️  le nom PROPOSÉ pour une voix n'est pas une « attribution corrigée »", () => {
    // Le modèle, invité à dire qui est qui, écrit « Karim » là où le dialogue dit « speaker_2 ».
    const r = normaliserReunion(
      {
        participants: [{ locuteur: "speaker_2", nom: "Karim", citation: "Karim, tu passes la commande avant mercredi" }],
        chiffres: [{ valeur: "4 800 euros", objet: "Chêne", qui: "Karim", citation: "Le devis de la scierie est à 4 800 euros pour les deux lots" }],
        decisions: [{ decision: "Commander le chêne", qui: "Karim", citation: "c'est acté, on commande les deux lots de chêne cette semaine" }],
      },
      SANS_NOM,
    );
    // La même voix : l'identifiant est remis, sans alarme.
    assert.deepEqual([blocs(r, "chiffres")[0].qui, "qui_corrige" in blocs(r, "chiffres")[0]], ["speaker_2", false]);
    // Une AUTRE voix (speaker_1 a dit ces mots) : là, c'est bien une correction.
    assert.deepEqual([blocs(r, "decisions")[0].qui, blocs(r, "decisions")[0].qui_corrige], ["speaker_1", true]);
  });

  test("une voix déjà nommée n'est plus à nommer — et son nom n'est proposé à personne d'autre", () => {
    const noms = { speaker_2: "Karim" };
    assert.equal(
      proposer(
        [
          { locuteur: "speaker_2", nom: "Karim", citation: "Karim, tu passes la commande avant mercredi" },
          { locuteur: "speaker_3", nom: "Karim", citation: "Karim, tu passes la commande avant mercredi" },
        ],
        noms,
      ),
      undefined,
    );
  });
});

describe("la réponse brute", () => {
  test("un objet JSON, même enrobé", () => {
    assert.deepEqual(extraireJson('{"resume":"ok"}'), { resume: "ok" });
    assert.deepEqual(extraireJson('```json\n{"resume":"ok"}\n```'), { resume: "ok" });
    assert.deepEqual(extraireJson('Voici le compte-rendu : {"resume":"ok"} — bonne lecture.'), { resume: "ok" });
    assert.equal(extraireJson("désolé, je ne peux pas"), null);
    assert.equal(extraireJson('{"resume": "coupé au mil'), null, "une réponse tronquée n'est pas un rapport");
  });
});
