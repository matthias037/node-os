import { test, describe } from "node:test";
import assert from "node:assert/strict";

import type { LlmCallParams } from "@/lib/llm/egress";
import type { MessageComplet } from "@/lib/mail/messages";
import { saisieValide } from "@/lib/agenda/enregistres";
import { cartesDuMessage, lectureUtile, rendezVousDuMessage } from "@/lib/mail/propositions";
import {
  calendrierDeReference,
  demandeAuModele,
  ecartEnJours,
  fichierIcs,
  heureFondee,
  jourEnLettres,
  jourFonde,
  lienDeVisio,
  lienGoogleAgenda,
  lienOutlook,
  lieuFonde,
  lireRendezVous,
  meriteUneLecture,
  momentDe,
  pasEncoreFini,
  plusJours,
  quandEnClair,
  type ContexteDuMessage,
  type RendezVousPropose,
} from "@/lib/mail/rendez-vous-propose";

/**
 * « Ça serait hyper intéressant de faire en sorte que l'IA propose
 *  automatiquement des actions, comme sur Gmail où Gemini propose un bouton
 *  pour remplir le calendrier en fonction du mail reçu. » — le propriétaire,
 *  15/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. ⚠️  UNE DATE QUE L'E-MAIL N'ÉCRIT PAS N'EST JAMAIS PROPOSÉE. Le modèle
 *      lit, la relecture vérifie : un jour sans fondement emporte le
 *      rendez-vous, une heure sans fondement le ramène à la journée. Les cas
 *      qui piègent sont ici : « 10 h 30 » ne fonde pas 10 h, « après-demain »
 *      ne fonde pas demain, « le 14 à 16 h » ne fonde pas 14 h.
 *
 *   2. ⚠️  L'HEURE DE PARIS, CHANGEMENT D'HEURE COMPRIS. 10 h le 16 octobre,
 *      c'est 8 h en temps universel ; le 26, après le passage à l'heure
 *      d'hiver, c'est 9 h. Un agenda qui reçoit l'heure murale comme du temps
 *      universel décale chaque rendez-vous de deux heures.
 *
 *   3. ⚠️  AUCUN LIEN QUI RESSEMBLE. Seuls les services de visioconférence
 *      reconnus à leur nom d'hôte exact entrent dans l'agenda de la personne.
 *
 *   4. ⚠️  LE MODÈLE N'EST APPELÉ QU'UNE FOIS PAR MESSAGE, et jamais pour un
 *      message envoyé ou sans date : rouvrir un message, ou l'écran qui se
 *      rafraîchit après une étoile, ne repaie pas la lecture.
 */

/** Jeudi 15 octobre 2026, 9 h 12 à Paris (heure d'été : 7 h 12 en temps universel). */
const DATE_DU_MESSAGE = "2026-10-15 09:12:00";
/** Le même jeudi, 9 h 30 à Paris. */
const MAINTENANT = Date.UTC(2026, 9, 15, 7, 30);

const contexte = (source: string, maintenant = MAINTENANT): ContexteDuMessage => ({
  source,
  date: DATE_DU_MESSAGE,
  maintenant,
});

const rdv = (p: Partial<RendezVousPropose> = {}): RendezVousPropose => ({
  titre: "Visite de chantier avec M. Leroy",
  jour: "2026-10-16",
  dernierJour: null,
  debut: "10:00",
  fin: "11:00",
  lieu: "",
  visio: null,
  ...p,
});

describe("le calendrier donné au modèle", () => {
  test("les jours se comptent par-dessus les mois et les années", () => {
    assert.equal(plusJours("2026-10-30", 3), "2026-11-02");
    assert.equal(plusJours("2026-12-31", 1), "2027-01-01");
    assert.equal(ecartEnJours("2026-10-15", "2026-10-22"), 7);
    assert.equal(ecartEnJours("2026-10-15", "2026-10-14"), -1);
    // Le passage à l'heure d'hiver (25 octobre) ne fait pas une journée de 23 heures.
    assert.equal(ecartEnJours("2026-10-24", "2026-10-26"), 2);
  });

  test("un jour s'écrit en toutes lettres, le premier du mois avec « 1er »", () => {
    assert.equal(jourEnLettres("2026-10-16"), "vendredi 16 octobre 2026");
    assert.equal(jourEnLettres("2026-11-01"), "dimanche 1er novembre 2026");
    assert.equal(jourEnLettres("2026-10-16", false), "vendredi 16 octobre");
  });

  test("cinq semaines, chaque jour en lettres ET en chiffres, les trois premiers nommés", () => {
    const lignes = calendrierDeReference("2026-10-15").split("\n");
    // Cinq semaines : « le 14 » écrit le 15 tombe le 14 du mois suivant, et doit y être.
    assert.equal(lignes.length, 35);
    assert.equal(lignes[30], "- samedi 14 novembre 2026 = 2026-11-14");
    assert.equal(lignes[0], "- jeudi 15 octobre 2026 = 2026-10-15 (jour du message)");
    assert.equal(lignes[1], "- vendredi 16 octobre 2026 = 2026-10-16 (demain)");
    assert.equal(lignes[2], "- samedi 17 octobre 2026 = 2026-10-17 (après-demain)");
    assert.equal(lignes[7], "- jeudi 22 octobre 2026 = 2026-10-22");
  });

  test("la demande porte la date du message, le calendrier, l'objet et le texte — et le rappel en dernier", () => {
    const demande = demandeAuModele({ date: DATE_DU_MESSAGE, expediteur: "Paul Leroy", objet: "Visite", texte: "Rendez-vous demain à 10 h." });
    assert.match(demande, /^Date du message : jeudi 15 octobre 2026, 09 h 12 \(heure de France\)/);
    assert.match(demande, /- vendredi 16 octobre 2026 = 2026-10-16 \(demain\)/);
    assert.match(demande, /Expéditeur : Paul Leroy\nObjet : Visite/);
    assert.match(demande, /--- Texte de l'e-mail ---\nRendez-vous demain à 10 h\.\n--- Fin de l'e-mail ---/);
    assert.match(demande, /--- Rappel ---[^]*\{"rendezVous": \[\]\}$/);
    assert.doesNotMatch(demande, /\n\n\n/);
  });

  test("sans nom d'expéditeur, la ligne disparaît sans laisser de blanc double", () => {
    const demande = demandeAuModele({ date: DATE_DU_MESSAGE, expediteur: "", objet: "Visite", texte: "Demain." });
    assert.doesNotMatch(demande, /Expéditeur/);
    assert.doesNotMatch(demande, /\n\n\n/);
  });
});

describe("faut-il seulement lire le message", () => {
  test("un indice de date ou d'heure suffit", () => {
    for (const texte of [
      "Bonjour, je vous propose un rendez-vous jeudi.",
      "Livraison prévue le 16/10 sur le chantier.",
      "On se retrouve à 14h30 devant l'atelier ?",
      "Réunion de lancement le 3 novembre, merci de confirmer.",
      "Can we schedule a call tomorrow afternoon?",
      "Je passerai demain matin vers midi au bureau.",
    ]) {
      assert.equal(meriteUneLecture(texte), true, texte);
    }
  });

  test("sans date ni heure, le modèle n'est pas appelé", () => {
    assert.equal(meriteUneLecture("Bonjour, veuillez trouver ci-joint notre catalogue. Cordialement."), false);
    assert.equal(meriteUneLecture("Merci beaucoup, bonne journée à vous et à toute l'équipe !"), false);
    // Trop court pour fixer quoi que ce soit.
    assert.equal(meriteUneLecture("ok jeudi"), false);
  });
});

describe("un jour n'est proposé que s'il est écrit dans l'e-mail", () => {
  const fonde = (jour: string, texte: string) => jourFonde(jour, texte, "2026-10-15");

  test("écrit avec son mois, en chiffres, ou en entier", () => {
    assert.equal(fonde("2026-10-16", "Rendez-vous le 16 octobre."), true);
    assert.equal(fonde("2026-10-16", "Quand : ven. 16 oct. 2026 10:00 – 11:00"), true);
    assert.equal(fonde("2026-11-01", "Salon le 1er novembre à Caen."), true);
    assert.equal(fonde("2026-10-16", "Livraison le 16/10 au matin."), true);
    assert.equal(fonde("2026-10-16", "Livraison le 16.10.2026."), true);
    assert.equal(fonde("2026-10-16", "Date : 2026-10-16"), true);
    assert.equal(fonde("2026-10-16", "Meeting on October 16th at 10am."), true);
  });

  test("le bon numéro, le bon mois", () => {
    assert.equal(fonde("2026-11-16", "Rendez-vous le 16 octobre."), false);
    assert.equal(fonde("2026-10-17", "Rendez-vous le 16 octobre."), false);
    assert.equal(fonde("2026-10-06", "Rendez-vous le 16 octobre."), false);
    // Un prix n'est pas une date : « 16,10 € ».
    assert.equal(fonde("2026-10-16", "Le prix unitaire est de 16,10 € hors taxes."), false);
  });

  test("« demain », « après-demain », « aujourd'hui » — au bon écart du jour du message", () => {
    assert.equal(fonde("2026-10-16", "On se voit demain à 10 h."), true);
    assert.equal(fonde("2026-10-17", "On se voit après-demain à 10 h."), true);
    assert.equal(fonde("2026-10-15", "Je passe cet après-midi."), true);
    // ⚠️  « après-demain » contient « demain » : il ne fonde PAS le lendemain.
    assert.equal(fonde("2026-10-16", "On se voit après-demain à 10 h."), false);
    assert.equal(fonde("2026-10-17", "On se voit demain à 10 h."), false);
  });

  test("un jour de la semaine, dans les deux semaines qui suivent", () => {
    assert.equal(fonde("2026-10-20", "Rendez-vous mardi prochain."), true);
    assert.equal(fonde("2026-10-22", "Rendez-vous jeudi prochain au dépôt."), true);
    assert.equal(fonde("2026-10-23", "Rendez-vous vendredi 23 au dépôt."), true);
    // Le vendredi 16 n'est pas « vendredi 23 ».
    assert.equal(fonde("2026-10-16", "Rendez-vous vendredi 23 au dépôt."), false);
    // Au-delà de deux semaines, un jour de la semaine seul ne fonde plus rien.
    assert.equal(fonde("2026-11-05", "Rendez-vous jeudi."), false);
    // Le mauvais jour de la semaine.
    assert.equal(fonde("2026-10-21", "Rendez-vous jeudi."), false);
  });

  test("son seul numéro après « le » : le PROCHAIN jour qui le porte", () => {
    // Le message est du 15 octobre : « le 14 », c'est le 14 novembre ; « le 20 », le 20 octobre.
    assert.equal(fonde("2026-11-14", "Rendez-vous le 14 à 16h, au dépôt."), true);
    assert.equal(fonde("2026-10-20", "Je passe le 20 au matin."), true);
    assert.equal(fonde("2026-10-15", "On se voit le 15 à 18h ?"), true);
    // Pas le 14 d'un autre mois, ni un nombre qui n'est pas un jour.
    assert.equal(fonde("2026-12-14", "Rendez-vous le 14 à 16h, au dépôt."), false);
    assert.equal(fonde("2026-10-20", "Remise de 20 % sur le 20 m2 commandé."), false);
    assert.equal(fonde("2026-10-20", "Livraison le 20 m3 de béton."), false);
    assert.equal(fonde("2026-10-20", "Le prix est le 20,50 € unitaire."), false);
    assert.equal(fonde("2026-10-20", "Commande du 20 pièces."), false);
  });

  test("un jour qui n'existe pas n'est jamais fondé", () => {
    assert.equal(fonde("2026-02-30", "Le 30 février."), false);
    assert.equal(fonde("16/10/2026", "Le 16/10/2026."), false);
  });
});

describe("une heure n'est gardée que si elle est écrite", () => {
  test("les façons de l'écrire", () => {
    assert.equal(heureFondee("10:00", "Rendez-vous à 10h."), true);
    assert.equal(heureFondee("10:00", "Rendez-vous à 10 h."), true);
    assert.equal(heureFondee("10:00", "Rendez-vous à 10h00."), true);
    assert.equal(heureFondee("10:00", "Rendez-vous à 10 heures."), true);
    assert.equal(heureFondee("09:00", "Rendez-vous à 9h."), true);
    assert.equal(heureFondee("10:30", "Rendez-vous à 10 h 30."), true);
    assert.equal(heureFondee("10:30", "Quand : 10:30 - 11:30"), true);
    assert.equal(heureFondee("10:30", "Rendez-vous à 10 heures et demie."), true);
    assert.equal(heureFondee("12:00", "On déjeune à midi."), true);
    assert.equal(heureFondee("14:00", "Call at 2 pm."), true);
    assert.equal(heureFondee("14:30", "Call at 2:30pm."), true);
    assert.equal(heureFondee("09:00", "Call at 9 a.m."), true);
  });

  test("les deux bornes d'une plage", () => {
    assert.equal(heureFondee("14:00", "Visite de 14 à 16 h."), true);
    assert.equal(heureFondee("16:00", "Visite de 14 à 16 h."), true);
    assert.equal(heureFondee("14:00", "Visite 14-16h."), true);
    assert.equal(heureFondee("14:00", "Visite de 14h à 16h."), true);
  });

  test("ce qui ressemble à une heure sans en être une", () => {
    // ⚠️  « 10 h 30 » ne fonde PAS 10 h.
    assert.equal(heureFondee("10:00", "Rendez-vous à 10 h 30."), false);
    assert.equal(heureFondee("10:00", "Rendez-vous à 10h30."), false);
    assert.equal(heureFondee("10:00", "Rendez-vous à 10 heures 30."), false);
    // ⚠️  « le 14 à 16 h » : 14 est un jour.
    assert.equal(heureFondee("14:00", "Rendez-vous le 14 à 16h."), false);
    assert.equal(heureFondee("16:00", "Rendez-vous le 14 à 16h."), true);
    // Un jour, un prix, une référence.
    assert.equal(heureFondee("10:00", "Rendez-vous le 10 octobre."), false);
    assert.equal(heureFondee("10:00", "Montant : 1 210,00 €."), false);
    assert.equal(heureFondee("10:00", "Facture n° 2026-10."), false);
    assert.equal(heureFondee("14:00", "Call at 2 am."), false);
    assert.equal(heureFondee("25:00", "Rendez-vous à 25h."), false);
  });
});

describe("un lieu n'est gardé que si ses mots sont dans l'e-mail", () => {
  test("recopié librement, il reste fondé", () => {
    const texte = "Rendez-vous sur le chantier de la rue des Lilas à Bayeux.";
    assert.equal(lieuFonde("Chantier, rue des Lilas, Bayeux", texte), true);
    assert.equal(lieuFonde("Rue des Lilas", texte), true);
  });

  test("inventé, il tombe", () => {
    const texte = "Rendez-vous sur le chantier de la rue des Lilas à Bayeux.";
    assert.equal(lieuFonde("Hôtel de ville de Caen", texte), false);
    assert.equal(lieuFonde("", texte), false);
  });
});

describe("la réponse du modèle, relue", () => {
  const TEXTE = "Objet : Visite\nBonjour, je vous confirme la visite de chantier demain à 10 h, rue des Lilas à Bayeux.";

  test("un rendez-vous fondé passe, nettoyé", () => {
    const lus = lireRendezVous(
      { rendezVous: [{ titre: "  « Visite de chantier »  ", jour: "2026-10-16", debut: "10:00", fin: "", lieu: "Rue des Lilas, Bayeux" }] },
      contexte(TEXTE),
    );
    assert.deepEqual(lus, [
      { titre: "Visite de chantier", jour: "2026-10-16", dernierJour: null, debut: "10:00", fin: null, lieu: "Rue des Lilas, Bayeux", visio: null },
    ]);
  });

  test("les heures du modèle sont remises en forme", () => {
    const [lu] = lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2026-10-16", debut: "10h", fin: "" }] }, contexte(TEXTE));
    assert.equal(lu.debut, "10:00");
  });

  test("un jour sans fondement emporte le rendez-vous", () => {
    assert.deepEqual(lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2026-10-20", debut: "10:00" }] }, contexte(TEXTE)), []);
  });

  test("une heure sans fondement ramène à la journée", () => {
    const [lu] = lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2026-10-16", debut: "09:00", fin: "10:00" }] }, contexte(TEXTE));
    assert.equal(lu.debut, null);
    assert.equal(lu.fin, null);
  });

  test("une fin avant le début, ou sans fondement, est effacée — le début reste", () => {
    const texte = "Réunion demain de 10h à 9h, oui c'est une coquille.";
    const [lu] = lireRendezVous({ rendezVous: [{ titre: "Réunion", jour: "2026-10-16", debut: "10:00", fin: "09:00" }] }, contexte(texte));
    assert.deepEqual([lu.debut, lu.fin], ["10:00", null]);
    const [autre] = lireRendezVous({ rendezVous: [{ titre: "Réunion", jour: "2026-10-16", debut: "10:00", fin: "12:00" }] }, contexte(TEXTE));
    assert.deepEqual([autre.debut, autre.fin], ["10:00", null]);
  });

  test("un lieu inventé, ou qui est un lien, est effacé", () => {
    const [lu] = lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2026-10-16", debut: "10:00", lieu: "Mairie de Caen" }] }, contexte(TEXTE));
    assert.equal(lu.lieu, "");
    const [lien] = lireRendezVous(
      { rendezVous: [{ titre: "Visite", jour: "2026-10-16", debut: "10:00", lieu: "https://exemple.fr/rue-des-lilas-bayeux" }] },
      contexte(`${TEXTE} https://exemple.fr/rue-des-lilas-bayeux`),
    );
    assert.equal(lien.lieu, "");
  });

  test("le nom d'un service de visio n'est pas un lieu", () => {
    const texte = "Réunion Microsoft Teams demain à 10h. Rejoindre la réunion en ligne.";
    for (const lieu of ["Réunion Microsoft Teams", "Visio", "En ligne", "Google Meet"]) {
      const [lu] = lireRendezVous({ rendezVous: [{ titre: "Réunion", jour: "2026-10-16", debut: "10:00", lieu }] }, contexte(`${texte} ${lieu}`));
      assert.equal(lu.lieu, "", lieu);
    }
  });

  test("plusieurs jours : en journées entières, le dernier jour écrit lui aussi, deux semaines au plus", () => {
    const salon = "Le salon se tient du 2 au 5 novembre 2026, Paris Expo Porte de Versailles.";
    const [lu] = lireRendezVous({ rendezVous: [{ titre: "Salon", jour: "2026-11-02", dernierJour: "2026-11-05", debut: "09:00", lieu: "Paris Expo Porte de Versailles" }] }, contexte(salon));
    assert.deepEqual([lu.jour, lu.dernierJour, lu.debut, lu.fin], ["2026-11-02", "2026-11-05", null, null]);
    // Un dernier jour que l'e-mail n'écrit pas, avant le premier, ou trop loin : un seul jour.
    for (const dernierJour of ["2026-11-06", "2026-11-01", "2026-11-02", "pas une date"]) {
      const [seul] = lireRendezVous({ rendezVous: [{ titre: "Salon", jour: "2026-11-02", dernierJour }] }, contexte(salon));
      assert.equal(seul.dernierJour, null, dernierJour);
    }
    const loin = "Formation du 2 au 20 novembre 2026.";
    const [long] = lireRendezVous({ rendezVous: [{ titre: "Formation", jour: "2026-11-02", dernierJour: "2026-11-20" }] }, contexte(loin));
    assert.equal(long.dernierJour, null);
  });

  test("un jeton du bouclier n'arrive pas dans le titre, un titre trop long est coupé", () => {
    const [lu] = lireRendezVous(
      { rendezVous: [{ titre: "Appel avec __PII_EMAIL_1__ au sujet du devis", jour: "2026-10-16", debut: "10:00" }] },
      contexte(TEXTE),
    );
    assert.equal(lu.titre, "Appel avec au sujet du devis");
    const [long] = lireRendezVous({ rendezVous: [{ titre: "Visite ".repeat(30), jour: "2026-10-16", debut: "10:00" }] }, contexte(TEXTE));
    assert.ok(long.titre.length <= 91, long.titre);
    assert.ok(long.titre.endsWith("…"));
    const [vide] = lireRendezVous({ rendezVous: [{ titre: "", jour: "2026-10-16", debut: "10:00" }] }, contexte(TEXTE));
    assert.equal(vide.titre, "Rendez-vous");
  });

  test("ni avant le message, ni à plus d'un an et demi, ni déjà fini", () => {
    const texte = "Nous étions là le 14 octobre ; prochaine visite le 16 octobre 2028.";
    assert.deepEqual(lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2026-10-14" }] }, contexte(texte)), []);
    assert.deepEqual(lireRendezVous({ rendezVous: [{ titre: "Visite", jour: "2028-10-16" }] }, contexte(texte)), []);
    // Le message annonce 8 h ce matin ; il est 9 h 30.
    const matin = "Je passe ce matin à 8h pour le relevé.";
    assert.deepEqual(lireRendezVous({ rendezVous: [{ titre: "Relevé", jour: "2026-10-15", debut: "08:00" }] }, contexte(matin)), []);
    // Commencé avant le message, même s'il dure encore : pas proposé — on n'inscrit pas des jours passés.
    const salon = "Le salon se tient du 12 octobre au 18 octobre au parc des expositions.";
    assert.deepEqual(lireRendezVous({ rendezVous: [{ titre: "Salon", jour: "2026-10-12", dernierJour: "2026-10-18" }] }, contexte(salon)), []);
    // La journée d'aujourd'hui, elle, n'est finie qu'à minuit.
    assert.equal(lireRendezVous({ rendezVous: [{ titre: "Relevé", jour: "2026-10-15" }] }, contexte(matin)).length, 1);
  });

  test("au plus deux, sans doublon", () => {
    const texte = "Réunions demain à 10h, à 14h et à 16h.";
    const lus = lireRendezVous(
      {
        rendezVous: [
          { titre: "A", jour: "2026-10-16", debut: "10:00" },
          { titre: "A bis", jour: "2026-10-16", debut: "10:00" },
          { titre: "B", jour: "2026-10-16", debut: "14:00" },
          { titre: "C", jour: "2026-10-16", debut: "16:00" },
        ],
      },
      contexte(texte),
    );
    assert.deepEqual(lus.map((r) => r.titre), ["A", "B"]);
  });

  test("le lien de visio ne s'attache qu'à un rendez-vous seul", () => {
    const visio = { url: "https://meet.google.com/abc-defg-hij", service: "Google Meet" };
    const seul = lireRendezVous({ rendezVous: [{ titre: "Point", jour: "2026-10-16", debut: "10:00" }] }, contexte(TEXTE), visio);
    assert.deepEqual(seul[0].visio, visio);
    const deux = lireRendezVous(
      { rendezVous: [{ titre: "A", jour: "2026-10-16", debut: "10:00" }, { titre: "B", jour: "2026-10-16" }] },
      contexte(TEXTE),
      visio,
    );
    assert.deepEqual(deux.map((r) => r.visio), [null, null]);
  });

  test("une réponse illisible ne propose rien", () => {
    for (const brut of [null, "texte", 42, {}, { rendezVous: "demain" }, { rendezVous: [null, 3, "x", { jour: 20261016 }] }]) {
      assert.deepEqual(lireRendezVous(brut, contexte(TEXTE)), []);
    }
  });
});

describe("le lien de visioconférence, trouvé par nous", () => {
  test("les services reconnus, dans le HTML comme dans le texte", () => {
    assert.deepEqual(lienDeVisio('<a href="https://meet.google.com/abc-defg-hij">Rejoindre</a>'), {
      url: "https://meet.google.com/abc-defg-hij",
      service: "Google Meet",
    });
    const teams = lienDeVisio(
      '<a href="https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%7d&amp;btype=a">Teams</a>',
    );
    assert.equal(teams?.service, "Microsoft Teams");
    assert.match(teams?.url ?? "", /context=%7b%7d&btype=a$/);
    assert.equal(lienDeVisio("", "Lien : https://us02web.zoom.us/j/8123456789?pwd=abc.")?.url, "https://us02web.zoom.us/j/8123456789?pwd=abc");
  });

  test("ce qui ressemble n'est pas pris", () => {
    for (const texte of [
      "https://teams.microsoft.com.exemple.net/l/meetup-join/19",
      "https://exemple.net/?u=https%3A%2F%2Fmeet.google.com%2Fabc-defg-hij",
      "http://meet.google.com/abc-defg-hij",
      "https://meet.google.com/landing",
      "https://user:secret@meet.google.com/abc-defg-hij",
      "https://zoom.us.exemple.net/j/123",
    ]) {
      assert.equal(lienDeVisio(texte), null, texte);
    }
  });
});

describe("ce qui part dans l'agenda", () => {
  test("l'heure de Paris devient du temps universel, changement d'heure compris", () => {
    const ete = momentDe(rdv());
    assert.ok(!ete.jourEntier);
    assert.equal(ete.debut.toISOString(), "2026-10-16T08:00:00.000Z");
    assert.equal(ete.fin.toISOString(), "2026-10-16T09:00:00.000Z");
    const hiver = momentDe(rdv({ jour: "2026-10-26", fin: null }));
    assert.ok(!hiver.jourEntier);
    assert.equal(hiver.debut.toISOString(), "2026-10-26T09:00:00.000Z");
    // Sans fin : une heure.
    assert.equal(hiver.fin.toISOString(), "2026-10-26T10:00:00.000Z");
    assert.deepEqual(momentDe(rdv({ debut: null, fin: null })), { jourEntier: true, premierJour: "2026-10-16", dernierJour: "2026-10-16" });
  });

  test("une journée entière n'est finie que le lendemain à minuit, heure de Paris", () => {
    const journee = rdv({ debut: null, fin: null });
    assert.equal(pasEncoreFini(journee, Date.UTC(2026, 9, 16, 21, 59)), true);
    assert.equal(pasEncoreFini(journee, Date.UTC(2026, 9, 16, 22, 0)), false);
    // Plusieurs jours : le lendemain du DERNIER, et après le passage à l'heure d'hiver (minuit à Paris = 23 h UTC).
    const salon = rdv({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null });
    assert.equal(pasEncoreFini(salon, Date.UTC(2026, 10, 5, 22, 59)), true);
    assert.equal(pasEncoreFini(salon, Date.UTC(2026, 10, 5, 23, 0)), false);
  });

  test("ce que l'écran affiche", () => {
    assert.equal(quandEnClair(rdv(), 2026), "vendredi 16 octobre · 10 h – 11 h");
    assert.equal(quandEnClair(rdv({ debut: "09:30", fin: null }), 2026), "vendredi 16 octobre · 9 h 30");
    assert.equal(quandEnClair(rdv({ debut: null, fin: null }), 2026), "vendredi 16 octobre · journée");
    assert.equal(quandEnClair(rdv({ jour: "2027-01-12", debut: null, fin: null }), 2026), "mardi 12 janvier 2027 · journée");
    assert.equal(quandEnClair(rdv({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null }), 2026), "du lundi 2 au jeudi 5 novembre");
    assert.equal(
      quandEnClair(rdv({ jour: "2026-10-30", dernierJour: "2026-11-02", debut: null, fin: null }), 2026),
      "du vendredi 30 octobre au lundi 2 novembre",
    );
    assert.equal(
      quandEnClair(rdv({ jour: "2026-12-30", dernierJour: "2027-01-02", debut: null, fin: null }), 2026),
      "du mercredi 30 décembre au samedi 2 janvier 2027",
    );
  });

  test("Google Agenda : les deux bornes en temps universel, la fin d'une journée exclue", () => {
    const lien = new URL(lienGoogleAgenda(rdv({ lieu: "Rue des Lilas, Bayeux" }), "D'après l'e-mail « Visite & devis <urgent> »"));
    assert.equal(lien.origin + lien.pathname, "https://calendar.google.com/calendar/render");
    assert.equal(lien.searchParams.get("action"), "TEMPLATE");
    assert.equal(lien.searchParams.get("text"), "Visite de chantier avec M. Leroy");
    assert.equal(lien.searchParams.get("dates"), "20261016T080000Z/20261016T090000Z");
    assert.equal(lien.searchParams.get("location"), "Rue des Lilas, Bayeux");
    // Google lit la description comme du HTML.
    assert.equal(lien.searchParams.get("details"), "D'après l'e-mail « Visite &amp; devis &lt;urgent&gt; »");
    const journee = new URL(lienGoogleAgenda(rdv({ debut: null, fin: null }), ""));
    assert.equal(journee.searchParams.get("dates"), "20261016/20261017");
    assert.equal(journee.searchParams.get("location"), null);
    const salon = new URL(lienGoogleAgenda(rdv({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null }), ""));
    assert.equal(salon.searchParams.get("dates"), "20261102/20261106");
  });

  test("sans lieu, c'est le lien de la visio qui sert de lieu", () => {
    const visio = { url: "https://meet.google.com/abc-defg-hij", service: "Google Meet" };
    const lien = new URL(lienGoogleAgenda(rdv({ visio }), ""));
    assert.equal(lien.searchParams.get("location"), visio.url);
  });

  test("Outlook : Microsoft 365 ou Outlook.com, les instants en temps universel, la journée avec `allday`", () => {
    const lien = new URL(lienOutlook(rdv(), "Texte", "outlook.office.com"));
    assert.equal(lien.origin + lien.pathname, "https://outlook.office.com/calendar/deeplink/compose");
    assert.equal(lien.searchParams.get("path"), "/calendar/action/compose");
    assert.equal(lien.searchParams.get("rru"), "addevent");
    assert.equal(lien.searchParams.get("subject"), "Visite de chantier avec M. Leroy");
    assert.equal(lien.searchParams.get("startdt"), "2026-10-16T08:00:00Z");
    assert.equal(lien.searchParams.get("enddt"), "2026-10-16T09:00:00Z");
    assert.equal(lien.searchParams.get("body"), "Texte");
    // Les espaces en %20 : Outlook a déjà été vu réécrire un objet encodé avec « + ».
    assert.doesNotMatch(lien.search, /\+/);
    const perso = new URL(lienOutlook(rdv({ debut: null, fin: null }), "Texte", "outlook.live.com"));
    assert.equal(perso.host, "outlook.live.com");
    assert.equal(perso.searchParams.get("startdt"), "2026-10-16");
    assert.equal(perso.searchParams.get("enddt"), "2026-10-17");
    assert.equal(perso.searchParams.get("allday"), "true");
    const salon = new URL(lienOutlook(rdv({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null }), "Texte", "outlook.office.com"));
    assert.deepEqual([salon.searchParams.get("startdt"), salon.searchParams.get("enddt")], ["2026-11-02", "2026-11-06"]);
  });

  test("le fichier .ics : CR LF, lignes de 75 octets au plus, textes échappés, fin d'une journée exclue", () => {
    const description = "D'après l'e-mail « Visite ; devis, chantier » de Paul Leroy, reçu dans NØDE OS. ".repeat(3);
    const ics = fichierIcs(rdv({ lieu: "Rue des Lilas, Bayeux" }), description, "mail-abc@node-os.fr", MAINTENANT);
    assert.ok(ics.endsWith("\r\n"));
    assert.doesNotMatch(ics.replace(/\r\n/g, ""), /\n/);
    for (const ligne of ics.split("\r\n")) assert.ok(Buffer.byteLength(ligne, "utf8") <= 75, ligne);
    const deplie = ics.replace(/\r\n /g, "");
    assert.match(deplie, /\r\nUID:mail-abc@node-os\.fr\r\n/);
    assert.match(deplie, /\r\nDTSTAMP:20261015T073000Z\r\n/);
    assert.match(deplie, /\r\nDTSTART:20261016T080000Z\r\nDTEND:20261016T090000Z\r\n/);
    assert.match(deplie, /\r\nSUMMARY:Visite de chantier avec M\. Leroy\r\n/);
    assert.match(deplie, /\r\nDESCRIPTION:D'après l'e-mail « Visite \\; devis\\, chantier »/);
    assert.match(deplie, /\r\nLOCATION:Rue des Lilas\\, Bayeux\r\n/);
    assert.match(deplie, /\r\nTRANSP:OPAQUE\r\n/);

    const journee = fichierIcs(rdv({ debut: null, fin: null }), "Texte", "mail-abc@node-os.fr", MAINTENANT);
    assert.match(journee, /\r\nDTSTART;VALUE=DATE:20261016\r\nDTEND;VALUE=DATE:20261017\r\n/);
    assert.match(journee, /\r\nTRANSP:TRANSPARENT\r\n/);
    assert.doesNotMatch(journee, /LOCATION/);
    const salon = fichierIcs(rdv({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null }), "Texte", "mail-abc@node-os.fr", MAINTENANT);
    assert.match(salon, /\r\nDTSTART;VALUE=DATE:20261102\r\nDTEND;VALUE=DATE:20261106\r\n/);
  });
});

describe("la lecture d'un message", () => {
  let numero = 0;
  /** Un message reçu, avec un identifiant neuf : la mémoire des lectures est partagée par tout le fichier. */
  const message = (p: Partial<MessageComplet> = {}): MessageComplet => ({
    id: `essai-${++numero}`,
    objet: "Visite de chantier",
    expediteur: "paul.leroy@exemple.fr",
    expediteurNom: "Paul Leroy",
    destinataires: "contact@atelier.fr",
    date: DATE_DU_MESSAGE,
    recu: true,
    piecesJointes: false,
    boite: "contact",
    lienDoctype: null,
    lienNom: null,
    ouvertureSignalee: false,
    ouvertureSignaleeLe: null,
    entreLe: null,
    contenuHtml: "<p>Bonjour,</p><p>Je vous confirme la visite de chantier demain à 10h, rue des Lilas à Bayeux.</p>",
    texteBrut: null,
    copie: null,
    repondA: null,
    ...p,
  });

  /** Un modèle de substitution, qui compte ses appels et garde ce qu'on lui a envoyé. */
  function modele(reponse: unknown | (() => Promise<never>)) {
    const appels: LlmCallParams[] = [];
    const appeler = async (p: LlmCallParams) => {
      appels.push(p);
      if (typeof reponse === "function") return (reponse as () => Promise<never>)();
      return { maskedContent: JSON.stringify(reponse) };
    };
    return { appels, appeler };
  }

  const VISITE = { rendezVous: [{ titre: "Visite de chantier", jour: "2026-10-16", debut: "10:00", fin: "", lieu: "rue des Lilas, Bayeux" }] };

  test("le modèle reçoit le texte masqué, le niveau faible, du JSON — et la visite est proposée", async () => {
    const { appels, appeler } = modele(VISITE);
    const m = message({ contenuHtml: "<p>Visite demain à 10h, rue des Lilas à Bayeux. Mon numéro : 06 12 34 56 78.</p>" });
    const lus = await rendezVousDuMessage({ tenantId: "t-a", userId: "u-a", message: m, maintenant: MAINTENANT, appeler });
    assert.equal(appels.length, 1);
    assert.equal(appels[0].niveau, "faible");
    assert.equal(appels[0].json, true);
    assert.equal(appels[0].temperature, 0);
    assert.equal(appels[0].feature, "mail_propositions");
    assert.equal(appels[0].tenantId, "t-a");
    assert.equal(appels[0].userId, "u-a");
    assert.match(appels[0].messages[1].content, /Expéditeur : Paul Leroy\n/);
    // L'adresse de l'expéditeur n'est jamais donnée au modèle.
    assert.doesNotMatch(appels[0].messages[1].content, /paul\.leroy@exemple\.fr/);
    assert.deepEqual(lus, [
      { titre: "Visite de chantier", jour: "2026-10-16", dernierJour: null, debut: "10:00", fin: null, lieu: "rue des Lilas, Bayeux", visio: null },
    ]);
  });

  test("le lien de visio est cherché dans le message, pas demandé au modèle", async () => {
    const { appeler } = modele(VISITE);
    const m = message({
      contenuHtml:
        '<p>Visite demain à 10h, rue des Lilas à Bayeux.</p><p><a href="https://meet.google.com/abc-defg-hij">Rejoindre la visio</a></p>',
    });
    const [lu] = await rendezVousDuMessage({ tenantId: "t-b", userId: "u-b", message: m, maintenant: MAINTENANT, appeler });
    assert.deepEqual(lu.visio, { url: "https://meet.google.com/abc-defg-hij", service: "Google Meet" });
  });

  test("UNE lecture par message : rouvrir le message ne rappelle pas le modèle", async () => {
    const { appels, appeler } = modele(VISITE);
    const m = message();
    await rendezVousDuMessage({ tenantId: "t-c", userId: "u-c", message: m, maintenant: MAINTENANT, appeler });
    await rendezVousDuMessage({ tenantId: "t-c", userId: "u-c", message: m, maintenant: MAINTENANT + 60_000, appeler });
    // Un collègue qui ouvre le même message de la boîte partagée : même lecture.
    await rendezVousDuMessage({ tenantId: "t-c", userId: "u-c2", message: m, maintenant: MAINTENANT + 120_000, appeler });
    assert.equal(appels.length, 1);
  });

  test("deux ouvertures simultanées ne font qu'un appel", async () => {
    const { appels, appeler } = modele(VISITE);
    const m = message();
    await Promise.all([
      rendezVousDuMessage({ tenantId: "t-d", userId: "u-d", message: m, maintenant: MAINTENANT, appeler }),
      rendezVousDuMessage({ tenantId: "t-d", userId: "u-d", message: m, maintenant: MAINTENANT, appeler }),
    ]);
    assert.equal(appels.length, 1);
  });

  test("le même identifiant dans un autre espace, ou un texte complété, est relu", async () => {
    const { appels, appeler } = modele(VISITE);
    const m = message();
    await rendezVousDuMessage({ tenantId: "t-e", userId: "u-e", message: m, maintenant: MAINTENANT, appeler });
    await rendezVousDuMessage({ tenantId: "t-e2", userId: "u-e", message: m, maintenant: MAINTENANT, appeler });
    await rendezVousDuMessage({
      tenantId: "t-e",
      userId: "u-e",
      message: { ...m, contenuHtml: `${m.contenuHtml}<p>PS : prévoir les plans.</p>` },
      maintenant: MAINTENANT,
      appeler,
    });
    assert.equal(appels.length, 3);
  });

  test("resservie plus tard, une lecture ne repropose pas un rendez-vous fini depuis", async () => {
    const { appels, appeler } = modele({ rendezVous: [{ titre: "Livraison", jour: "2026-10-15", debut: "11:00" }] });
    const m = message({ contenuHtml: "<p>Livraison aujourd'hui à 11h au dépôt.</p>" });
    assert.equal((await rendezVousDuMessage({ tenantId: "t-f", userId: "u-f", message: m, maintenant: MAINTENANT, appeler })).length, 1);
    // 12 h 30 à Paris, même lecture (pas d'appel de plus) : la livraison de 11 h est finie.
    const apres = Date.UTC(2026, 9, 15, 10, 30);
    assert.deepEqual(await rendezVousDuMessage({ tenantId: "t-f", userId: "u-f", message: m, maintenant: apres, appeler }), []);
    assert.equal(appels.length, 1);
  });

  test("au-delà de six heures, le message est relu", async () => {
    const { appels, appeler } = modele(VISITE);
    const m = message();
    await rendezVousDuMessage({ tenantId: "t-f2", userId: "u-f2", message: m, maintenant: MAINTENANT, appeler });
    await rendezVousDuMessage({ tenantId: "t-f2", userId: "u-f2", message: m, maintenant: MAINTENANT + 6 * 3_600_000 - 1, appeler });
    assert.equal(appels.length, 1);
    await rendezVousDuMessage({ tenantId: "t-f2", userId: "u-f2", message: m, maintenant: MAINTENANT + 6 * 3_600_000, appeler });
    assert.equal(appels.length, 2);
  });

  test("un message envoyé, ou sans date ni heure, n'est jamais lu", async () => {
    const { appels, appeler } = modele(VISITE);
    const envoye = message({ recu: false });
    const sansDate = message({ contenuHtml: "<p>Merci pour votre retour, je vous envoie le catalogue.</p>", objet: "Catalogue" });
    assert.equal(lectureUtile(envoye), false);
    assert.equal(lectureUtile(sansDate), false);
    assert.equal(lectureUtile(message()), true);
    assert.deepEqual(await rendezVousDuMessage({ tenantId: "t-g", userId: "u-g", message: envoye, maintenant: MAINTENANT, appeler }), []);
    assert.deepEqual(await rendezVousDuMessage({ tenantId: "t-g", userId: "u-g", message: sansDate, maintenant: MAINTENANT, appeler }), []);
    assert.equal(appels.length, 0);
  });

  test("un modèle en panne : rien n'est proposé, rien ne lève, et l'on réessaie deux minutes plus tard", async () => {
    let echoue = true;
    const appels: number[] = [];
    const appeler = async () => {
      appels.push(1);
      if (echoue) throw new Error("saturé");
      return { maskedContent: JSON.stringify(VISITE) };
    };
    const m = message();
    const avertir = console.warn;
    const avertissements: string[] = [];
    console.warn = (texte: string) => avertissements.push(texte);
    try {
      assert.deepEqual(await rendezVousDuMessage({ tenantId: "t-h", userId: "u-h", message: m, maintenant: MAINTENANT, appeler }), []);
      echoue = false;
      // Dans les deux minutes : l'échec est resservi.
      assert.deepEqual(await rendezVousDuMessage({ tenantId: "t-h", userId: "u-h", message: m, maintenant: MAINTENANT + 60_000, appeler }), []);
      assert.equal(appels.length, 1);
      const lus = await rendezVousDuMessage({ tenantId: "t-h", userId: "u-h", message: m, maintenant: MAINTENANT + 3 * 60_000, appeler });
      assert.equal(lus.length, 1);
      assert.equal(appels.length, 2);
    } finally {
      console.warn = avertir;
    }
    // Le motif seulement — ni l'objet, ni le texte du message.
    assert.deepEqual(avertissements, ["[mail-propositions] lecture impossible : Error"]);
  });

  test("une personne a une borne de lectures par jour, qui repart le lendemain", async () => {
    const { appels, appeler } = modele({ rendezVous: [] });
    for (let i = 0; i < 300; i++) {
      await rendezVousDuMessage({ tenantId: "t-i", userId: "u-i", message: message(), maintenant: MAINTENANT, appeler });
    }
    assert.equal(appels.length, 300);
    await rendezVousDuMessage({ tenantId: "t-i", userId: "u-i", message: message(), maintenant: MAINTENANT, appeler });
    assert.equal(appels.length, 300);
    // Une autre personne n'est pas bornée par la première.
    await rendezVousDuMessage({ tenantId: "t-i", userId: "u-i2", message: message(), maintenant: MAINTENANT, appeler });
    assert.equal(appels.length, 301);
    await rendezVousDuMessage({ tenantId: "t-i", userId: "u-i", message: message(), maintenant: MAINTENANT + 86_400_000, appeler });
    assert.equal(appels.length, 302);
  });

  test("les cartes : ce que l'écran affiche, les trois agendas, et un fichier au nom lisible", async () => {
    const { appeler } = modele(VISITE);
    const [carte] = await cartesDuMessage({ tenantId: "t-j", userId: "u-j", message: message(), maintenant: MAINTENANT, appeler });
    assert.equal(carte.titre, "Visite de chantier");
    assert.equal(carte.quand, "vendredi 16 octobre · 10 h");
    assert.equal(carte.lieu, "rue des Lilas, Bayeux");
    assert.equal(carte.visio, null);
    assert.equal(new URL(carte.liens.google).searchParams.get("dates"), "20261016T080000Z/20261016T090000Z");
    assert.equal(new URL(carte.liens.outlook).host, "outlook.office.com");
    assert.equal(new URL(carte.liens["outlook-com"]).host, "outlook.live.com");
    assert.equal(
      new URL(carte.liens.google).searchParams.get("details"),
      "D'après l'e-mail « Visite de chantier » de Paul Leroy, reçu dans NØDE OS.",
    );
    assert.match(carte.ics, /\r\nUID:mail-[0-9a-f]{24}@node-os\.fr\r\n/);
    assert.equal(carte.nomFichier, "visite-de-chantier.ics");
    // Ce que « Ajouter à mon agenda » enregistre : relu par la route comme une saisie du navigateur.
    const m = message();
    const [autre] = await cartesDuMessage({ tenantId: "t-j2", userId: "u-j", message: m, maintenant: MAINTENANT, appeler: modele(VISITE).appeler });
    assert.deepEqual(autre.saisie, {
      titre: "Visite de chantier",
      jour: "2026-10-16",
      dernierJour: null,
      debut: "10:00",
      fin: null,
      lieu: "rue des Lilas, Bayeux",
      visio: null,
      note: "D'après l'e-mail « Visite de chantier » de Paul Leroy, reçu dans NØDE OS.",
      origine: m.id,
    });
    assert.deepEqual(saisieValide(autre.saisie), autre.saisie);
  });

  test("le même rendez-vous du même message garde le même identifiant de fichier", async () => {
    const m = message();
    const [a] = await cartesDuMessage({ tenantId: "t-k", userId: "u-k", message: m, maintenant: MAINTENANT, appeler: modele(VISITE).appeler });
    const [b] = await cartesDuMessage({ tenantId: "t-k2", userId: "u-k", message: m, maintenant: MAINTENANT + 1000, appeler: modele(VISITE).appeler });
    const uid = (ics: string) => /\r\nUID:([^\r]+)\r\n/.exec(ics)?.[1];
    assert.equal(uid(a.ics), uid(b.ics));
  });
});
