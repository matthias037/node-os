import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

import { extraire, ExtractionError } from "@/lib/onboarding/extraction";
import {
  FICHES_MAX,
  apercu,
  associationDuModele,
  associer,
  associerParTitres,
  consigneAssociation,
  emailLisible,
  etendueLue,
  fichesDeFeuille,
  lireParColonnes,
  motifEcart,
  motsDuNom,
  prixLisible,
  siretLisible,
  telephoneLisible,
  villeLisible,
  type Association,
  type TableauLu,
} from "@/lib/onboarding/colonnes";
import { interroger, proposerParColonnes } from "@/lib/onboarding/assistant";

/**
 * Le paramétrage assisté lit un tableur PAR COLONNES.
 *
 * ── Ce qu'un vrai classeur a montré, le 11/10/2026 ──────────────────────────
 *
 * Un fichier de cinq feuilles, tel qu'une entreprise en garde un depuis dix
 * ans : bandeaux fusionnés, titres en ligne 5, totaux tapés à la main,
 * doublons, numéros sans leur zéro, une feuille masquée. L'assistant faisait
 * réécrire chaque ligne par le modèle : 79 secondes, 28 clients sur 31, et les
 * trois autres feuilles — 23 fiches — passées sous silence.
 *
 * Désormais le modèle ne rend qu'une association (« le nom est en colonne 1 »)
 * et le code recopie. Ces tests tiennent les trois promesses : tout est lu,
 * rien n'est inventé, et la lecture survit à l'absence du modèle.
 */

const SRC = path.resolve(import.meta.dirname, "..", "src");
const lire = (chemin: string) => readFileSync(path.join(SRC, chemin), "utf8");

const CLIENTS: TableauLu = {
  feuille: "CLIENTS (2)",
  numeros: [1, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 143],
  lignes: [
    ["FICHIER CLIENTS - NE PAS TRIER !!!!"],
    ["N°", "NOM / RAISON SOC.", "CONTACT", "TEL", "tel 2 / port.", "MAIL", "CP VILLE", "SIRET", "MONTANT"],
    ["----------   PROS   ----------"],
    ["1", "BOULANGERIE DES TROIS CLOCHERS", "Mme Perrine", "02 61 91 10 01", "", "contact@boulangerie.example", "14400 BAYEUX", "", "1250"],
    ["3", "SARL LEMOINE CHARPENTE", "M. Lemoine", "+33 2 61 91 10 03", "", "lemoine@lemoine.example", "50000 ST LO", "412 345 678 00010", "4300"],
    ["3bis", "lemoine sarl (charpente)", "", "02 61 91 10 03", "", "", "saint-lô", "", ""],
    ["6", "EARL du Bocage Vert", "le fils", "261911006", "", "pas de mail", "VIRE", "à demander", "620"],
    ["8", "Pharmacie de la Cathédrale", "", "voir fiche papier", "06.39.98.10.08", "pharmacie@cathedrale,example", "bayeux", "", "env. 3000"],
    ["", "TOTAL PROS 2018", "", "", "", "", "", "", "48250"],
    ["20", "BOULANGERIE 3 CLOCHERS", "", "02 61 91 10 01", "", "", "Bayeux", "", "480"],
    ["", "???", "", "06 39 98 20 99", "", "", "", "", ""],
    ["", "", "", "", "", "", "", "", "", "", "", "test"],
  ],
};
const ASSOCIATION_CLIENTS: Association = {
  feuille: "CLIENTS (2)",
  nature: "client",
  ligneTitres: 1,
  colonnes: { nom: 1, telephone: 3, telephone2: 4, email: 5, ville: 6, siret: 7 },
};

describe("les valeurs sont nettoyées sans rien inventer", () => {
  test("une adresse : la première qui en est une, sinon rien", () => {
    assert.equal(emailLisible("  Gerance@SCI-Hirondelles.example  "), "gerance@sci-hirondelles.example");
    assert.equal(emailLisible("accueil@camping.example / reservation@camping.example"), "accueil@camping.example");
    assert.equal(emailLisible("pas de mail"), "");
    // Une virgule à la place du point : on ne la « corrige » pas, on ne devine pas.
    assert.equal(emailLisible("pharmacie@cathedrale,example"), "");
    assert.equal(emailLisible("écrire à contact@atelier.example."), "contact@atelier.example", "le point de la phrase n'en fait pas partie");
    assert.equal(emailLisible(""), "");
  });

  test("un téléphone français prend une seule forme, d'où qu'il vienne", () => {
    for (const saisie of ["02 61 91 10 03", "0261911003", "02.61.91.10.03", "02-61-91-10-03", "+33 2 61 91 10 03", "+33 (0)2 61 91 10 03", "+33 02 61 91 10 03", "0033261911003"]) {
      assert.deepEqual(telephoneLisible(saisie), { valeur: "02 61 91 10 03", zeroRetabli: false }, saisie);
    }
  });

  test("un commentaire autour du numéro ne le perd pas ; de deux numéros, c'est le premier", () => {
    for (const saisie of ["02 61 91 10 03 (le matin)", "Tél : 0261911003", "bureau 02.61.91.10.03 - demander Josiane", "02 61 91 10 03 / 06 39 98 10 07", "02 61 91 10 03 ou 06 39 98 10 07"]) {
      assert.equal(telephoneLisible(saisie).valeur, "02 61 91 10 03", saisie);
    }
  });

  test("⚠️  des chiffres épars ne sont jamais recollés en numéro", () => {
    // « 0125 » + « 12 03 19 » font dix chiffres commençant par 01 : ce n'est pas un téléphone.
    for (const saisie of ["devis 0125 du 12/03/19", "le 02 à 14h30, code 4512 puis 03", "ref 2019-0261-91", "102 61 91 10 03"]) {
      assert.equal(telephoneLisible(saisie).valeur, "", saisie);
    }
  });

  test("le zéro qu'Excel a retiré est remis, et c'est dit", () => {
    assert.deepEqual(telephoneLisible("261911006"), { valeur: "02 61 91 10 06", zeroRetabli: true });
    assert.deepEqual(telephoneLisible("639982009"), { valeur: "06 39 98 20 09", zeroRetabli: true });
  });

  test("ce qui n'est pas un numéro reste vide", () => {
    for (const saisie of ["voir fiche papier", "", "12", "02 61 91 10", "1234567890", "02 61 91 10 03 04", "le matin", "+33 00 12 34 56 78", "12345678", "2619110060"]) {
      assert.deepEqual(telephoneLisible(saisie), { valeur: "", zeroRetabli: false }, saisie);
    }
  });

  test("un numéro étranger est laissé tel qu'il est écrit", () => {
    assert.deepEqual(telephoneLisible("+44 20  7946 0958"), { valeur: "+44 20 7946 0958", zeroRetabli: false });
    assert.equal(telephoneLisible("appeler le +44 20 7946 0958 après 18 h").valeur, "", "seulement si la case n'est que ce numéro");
  });

  test("SIREN, SIRET ou TVA — et « à demander » n'en est pas un", () => {
    assert.equal(siretLisible("412 345 678 00010"), "41234567800010");
    assert.equal(siretLisible("412.345.678"), "412345678");
    assert.equal(siretLisible("fr 12 345678901"), "FR12345678901");
    assert.equal(siretLisible("à demander"), "");
    assert.equal(siretLisible("1234"), "");
  });

  test("la ville, sans son code postal ni son département", () => {
    assert.equal(villeLisible("14400 BAYEUX"), "Bayeux");
    assert.equal(villeLisible("Caen (14)"), "Caen");
    assert.equal(villeLisible("saint-lô"), "Saint-Lô");
    assert.equal(villeLisible("14520 Port-en-Bessin"), "Port-en-Bessin");
    assert.equal(villeLisible("50000 ST LO"), "St Lo", "une abréviation n'est pas développée : ce serait deviner");
    assert.equal(villeLisible("l'aigle"), "L'Aigle");
    for (const saisie of ["14400", "14", "?", "—", ""]) assert.equal(villeLisible(saisie), "", saisie);
  });

  test("un prix devient un nombre, ou rien", () => {
    assert.equal(prixLisible("185"), "185");
    assert.equal(prixLisible("42,50"), "42.5");
    assert.equal(prixLisible("1 890,00 €"), "1890");
    assert.equal(prixLisible("28 €/m2"), "28");
    assert.equal(prixLisible("850 HT"), "850");
    assert.equal(prixLisible("env. 3000"), "3000");
    for (const saisie of ["voir Michel", "sur devis", "", "12 ou 15", "x2 le dimanche"]) assert.equal(prixLisible(saisie), "", saisie);
  });

  test("les mots qui font un nom : ni forme juridique, ni civilité, ni parenthèse, ni accent", () => {
    assert.deepEqual(motsDuNom("SARL LEMOINE CHARPENTE"), ["charpente", "lemoine"]);
    assert.deepEqual(motsDuNom("lemoine sarl (charpente)"), ["lemoine"]);
    assert.deepEqual(motsDuNom("Mme Guérin"), ["guerin"]);
    assert.deepEqual(motsDuNom("Guerin Mme (portail)"), ["guerin"]);
    assert.deepEqual(motsDuNom("M. et Mme LEFEVRE"), ["lefevre"]);
  });
});

describe("une ligne qui n'est pas une fiche est écartée, et seulement elle", () => {
  test("les totaux, les titres répétés, les lignes sans lettre", () => {
    assert.equal(motifEcart("TOTAL PROS 2018", "NOM", false), "total");
    assert.equal(motifEcart("Sous-total", "NOM", false), "total");
    assert.equal(motifEcart("Totaux", "NOM", false), "total");
    assert.equal(motifEcart("nom", "NOM", false), "titre");
    assert.equal(motifEcart("???", "NOM", false), "sans_nom");
    assert.equal(motifEcart("12", "NOM", false), "sans_nom");
  });

  test("une phrase seule sur sa ligne est une note ; un nom seul reste une fiche", () => {
    assert.equal(motifEcart("TVA 10% si rénovation, sinon 20 !!", "Désignation", true), "note");
    assert.equal(motifEcart("ne pas oublier : remise 5% pour les copains de Michel", "Désignation", true), "note");
    assert.equal(motifEcart("(les nouveaux fournisseurs sont dans le cahier rouge)", "fournisseur", true), "note");
    assert.equal(motifEcart("----------   PROS   ----------", "NOM", true), "note");
    assert.equal(motifEcart("Ets Durand-Morin", "NOM", true), null);
    // La même phrase, entourée de données, n'est plus jugée : c'est un nom bizarre, pas une note.
    assert.equal(motifEcart("Totalement Bois (atelier)", "NOM", false), null, "« Totalement » n'est pas « Total »");
    assert.equal(motifEcart("Dupont : père et fils", "NOM", false), null);
  });
});

describe("les colonnes se reconnaissent à leurs titres, sans modèle", () => {
  test("le fichier clients : titres en deuxième ligne, deux colonnes de téléphone", () => {
    assert.deepEqual(associerParTitres(CLIENTS), ASSOCIATION_CLIENTS);
  });

  test("un tarif est une liste d'articles", () => {
    const tarif: TableauLu = { feuille: "Feuil2", lignes: [["TARIFS 2017 (PAS A JOUR)"], ["Désignation", "Réf", "PU HT", "Unité", "notes"], ["Pose fenêtre", "POSE", "185", "pièce", ""]] };
    assert.deepEqual(associerParTitres(tarif), { feuille: "Feuil2", nature: "article", ligneTitres: 1, colonnes: { nom: 0, reference: 1, prix: 2, unite: 3 } });
  });

  test("un prénom fait une liste de salariés ; le nom de la feuille fait des fournisseurs", () => {
    const equipe: TableauLu = { feuille: "équipe", lignes: [["Prénom", "NOM", "poste", "mail"], ["Kévin", "MAUGER", "menuisier", ""]] };
    assert.deepEqual(associerParTitres(equipe), { feuille: "équipe", nature: "salarie", ligneTitres: 0, colonnes: { prenom: 0, nom: 1, poste: 2, email: 3 } });
    const achats: TableauLu = { feuille: "Fournisseurs ANCIEN", lignes: [["Société", "tel", "mail", "ville"], ["Scierie", "02 61 91 30 01", "", "Balleroy"]] };
    assert.equal(associerParTitres(achats).nature, "fournisseur");
    assert.deepEqual(associerParTitres(achats).colonnes, { nom: 0, telephone: 1, email: 2, ville: 3 });
  });

  test("sans ligne de titres reconnaissable, la feuille ne propose rien", () => {
    const notes: TableauLu = { feuille: "Feuil3", lignes: [["penser à rappeler le client du portail"], ["mail envoyé le 12"], ["12", "45", "78"]] };
    assert.equal(associerParTitres(notes).nature, "aucune");
    // Un seul titre connu ne suffit pas, et il faut celui du nom.
    assert.equal(associerParTitres({ feuille: "x", lignes: [["Nom"], ["Dupont"]] }).nature, "aucune");
    assert.equal(associerParTitres({ feuille: "x", lignes: [["Tél", "Mail"], ["02 61 91 10 01", "a@b.example"]] }).nature, "aucune");
  });

  test("une ligne riche en titres mais sans celui du nom ne prend pas la place de la vraie", () => {
    const t: TableauLu = { feuille: "x", lignes: [["Tél", "Mail", "Ville"], ["Nom", "Tél"], ["Dupont", "02 61 91 10 01"]] };
    assert.deepEqual(associerParTitres(t), { feuille: "x", nature: "client", ligneTitres: 1, colonnes: { nom: 0, telephone: 1 } });
  });

  test("une phrase qui contient « client » n'est pas un titre de colonne", () => {
    const t: TableauLu = { feuille: "x", lignes: [["Liste des clients à rappeler avant la fin du mois de mars", "mail à envoyer ensuite"], ["Nom", "Tél"], ["Dupont", "02 61 91 10 01"]] };
    assert.equal(associerParTitres(t).ligneTitres, 1);
  });
});

describe("ce que le modèle répond n'est jamais cru sur parole", () => {
  const reponse = (feuilles: unknown[]) => ({ feuilles });

  test("une association juste est reprise telle quelle", () => {
    const brut = reponse([{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1, telephone: 3, email: 5 } }]);
    assert.deepEqual(associationDuModele(brut, CLIENTS, 0), { feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1, telephone: 3, email: 5 } });
  });

  test("un champ inconnu, un rang hors de la feuille, un rang qui n'est pas un entier : écartés", () => {
    const brut = reponse([{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1, prix: 8, mot_de_passe: 2, telephone: 99, email: -1, ville: "6", siret: 7.5 } }]);
    assert.deepEqual(associationDuModele(brut, CLIENTS, 0)?.colonnes, { nom: 1 });
  });

  test("une ligne de titres hors de la feuille vaut « pas de titres »", () => {
    const brut = reponse([{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 400, colonnes: { nom: 1 } }]);
    assert.equal(associationDuModele(brut, CLIENTS, 0)?.ligneTitres, -1);
  });

  test("sans colonne de nom, une nature inventée ou une réponse informe : inutilisable", () => {
    assert.equal(associationDuModele(reponse([{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { email: 5 } }]), CLIENTS, 0), null);
    assert.equal(associationDuModele(reponse([{ feuille: "CLIENTS (2)", nature: "prospect", ligneTitres: 1, colonnes: { nom: 1 } }]), CLIENTS, 0), null);
    for (const brut of [null, "client", {}, { feuilles: "CLIENTS" }, { feuilles: [null] }]) assert.equal(associationDuModele(brut, CLIENTS, 0), null);
  });

  test("un salarié peut n'avoir qu'un prénom", () => {
    const equipe: TableauLu = { feuille: "équipe", lignes: [["Prénom", "poste"], ["Kévin", "menuisier"]] };
    const brut = reponse([{ feuille: "équipe", nature: "salarie", ligneTitres: 0, colonnes: { prenom: 0, poste: 1 } }]);
    assert.deepEqual(associationDuModele(brut, equipe, 0)?.colonnes, { prenom: 0, poste: 1 });
  });

  test("la feuille se retrouve par son nom ; par sa place seulement si rien ne manque", () => {
    const deux = reponse([
      { feuille: "Autre", nature: "aucune" },
      { feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1 } },
    ]);
    assert.equal(associationDuModele(deux, CLIENTS, 0)?.nature, "client", "par le nom, quelle que soit la place");
    const malNommee = reponse([{ feuille: "Clients 2", nature: "client", ligneTitres: 1, colonnes: { nom: 1 } }]);
    assert.equal(associationDuModele(malNommee, CLIENTS, 0)?.nature, "client", "un nom mal recopié ne perd pas la feuille");
    assert.equal(associationDuModele(reponse(["rien", { feuille: "Clients 2", nature: "client", ligneTitres: 1, colonnes: { nom: 1 } }]), CLIENTS, 0), null);
  });

  test("le modèle a le dernier mot là où il s'est prononcé ; les titres comblent ses oublis", () => {
    const duModele: Association = { feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1, telephone: 4 } };
    const retenue = associer(CLIENTS, duModele);
    assert.equal(retenue.colonnes.telephone, 4, "son choix du téléphone reste");
    assert.equal(retenue.colonnes.email, 5, "l'e-mail qu'il a oublié est repris des titres");
    assert.equal(retenue.colonnes.telephone2, undefined, "une colonne déjà prise n'est pas reprise sous un autre nom");
    // Une autre lecture de la feuille (autre nature, autre ligne de titres) n'est pas mélangée.
    const autre: Association = { feuille: "CLIENTS (2)", nature: "fournisseur", ligneTitres: 1, colonnes: { nom: 2 } };
    assert.deepEqual(associer(CLIENTS, autre), autre);
  });

  test("⚠️  « aucune liste », dit d'une feuille dont les titres en désignent une : c'est la liste qui est proposée", () => {
    // Essai du 11/10/2026 : le tarif entier écarté parce que son bandeau disait « PAS À JOUR ».
    const aucune: Association = { feuille: "CLIENTS (2)", nature: "aucune", ligneTitres: -1, colonnes: {} };
    assert.deepEqual(associer(CLIENTS, aucune), ASSOCIATION_CLIENTS);
    const notes: TableauLu = { feuille: "Feuil3", lignes: [["à faire lundi"], ["rappeler le plombier"]] };
    assert.equal(associer(notes, { ...aucune, feuille: "Feuil3" }).nature, "aucune", "sans titres, « aucune » reste « aucune »");
  });

  test("sans réponse du modèle, les titres suffisent", () => {
    assert.deepEqual(associer(CLIENTS, null), ASSOCIATION_CLIENTS);
  });
});

describe("les fiches d'une feuille", () => {
  const lues = fichesDeFeuille(CLIENTS, ASSOCIATION_CLIENTS);
  const fiche = (nom: string) => lues.fiches.find((f) => f.champs.nom === nom);

  test("chaque client une fois : les doublons sont fusionnés, les totaux et les notes écartés", () => {
    assert.deepEqual(lues.fiches.map((f) => f.champs.nom), ["BOULANGERIE DES TROIS CLOCHERS", "SARL LEMOINE CHARPENTE", "EARL du Bocage Vert", "Pharmacie de la Cathédrale"]);
    assert.equal(lues.doublons, 2);
    // Le bandeau « PROS », le total, « ??? » et le reste d'essai en bas de feuille.
    assert.equal(lues.ecartees, 4);
  });

  test("rien de ce qui précède les titres n'est une fiche", () => {
    assert.ok(!lues.fiches.some((f) => /FICHIER|NOM \/ RAISON/.test(f.champs.nom)));
  });

  test("les champs sont ceux de la ligne, nettoyés", () => {
    assert.deepEqual(fiche("SARL LEMOINE CHARPENTE")?.champs, { nom: "SARL LEMOINE CHARPENTE", email: "lemoine@lemoine.example", telephone: "02 61 91 10 03", ville: "St Lo", siret: "41234567800010" });
    assert.deepEqual(fiche("EARL du Bocage Vert")?.champs, { nom: "EARL du Bocage Vert", email: "", telephone: "02 61 91 10 06", ville: "Vire", siret: "" });
  });

  test("le second numéro sert quand le premier n'en est pas un", () => {
    assert.equal(fiche("Pharmacie de la Cathédrale")?.champs.telephone, "06 39 98 10 08");
  });

  test("la source dit la ligne DU FICHIER, et ce qui a été réparé ou laissé vide", () => {
    assert.equal(fiche("BOULANGERIE DES TROIS CLOCHERS")?.source, "« CLIENTS (2) », ligne 7");
    assert.equal(fiche("EARL du Bocage Vert")?.source, "« CLIENTS (2) », ligne 10 — zéro du téléphone rétabli");
    assert.equal(fiche("Pharmacie de la Cathédrale")?.source, "« CLIENTS (2) », ligne 11 — e-mail illisible, laissé vide");
  });

  test("un doublon ne fait que combler les vides de la première ligne", () => {
    const t: TableauLu = { feuille: "c", lignes: [["Nom", "Tél", "Mail", "Ville"], ["Garage du Pont", "02 61 91 10 02", "", ""], ["GARAGE DU PONT", "02 61 91 10 99", "garage@pont.example", "Caen"]] };
    const r = fichesDeFeuille(t, associerParTitres(t));
    assert.equal(r.fiches.length, 1);
    assert.deepEqual(r.fiches[0].champs, { nom: "Garage du Pont", email: "garage@pont.example", telephone: "02 61 91 10 02", ville: "Caen", siret: "" });
  });

  test("⚠️  le même téléphone ne suffit pas : un gérant a souvent deux sociétés", () => {
    const t: TableauLu = { feuille: "c", lignes: [["Nom", "Tél"], ["SCI Les Hirondelles", "06 39 98 10 10"], ["Garage Bertin", "06 39 98 10 10"], ["Bertin Garage (atelier)", "06 39 98 10 10"]] };
    const r = fichesDeFeuille(t, associerParTitres(t));
    assert.deepEqual(r.fiches.map((f) => f.champs.nom), ["SCI Les Hirondelles", "Garage Bertin"]);
    assert.equal(r.doublons, 1);
  });

  test("⚠️  deux articles qui ne diffèrent que par leur parenthèse sont DEUX articles", () => {
    const t: TableauLu = {
      feuille: "Feuil2",
      lignes: [["Désignation", "Réf", "PU HT", "Unité"], ["Déplacement (- de 20 km)", "DEPL1", "35", "forfait"], ["Déplacement (+ de 20 km)", "DEPL2", "voir Michel", "forfait"], ["déplacement (- de 20 km)", "", "36", ""], ["Autre libellé", "depl2", "40", ""], ["TVA 10% si rénovation, sinon 20 !!"]],
    };
    const r = fichesDeFeuille(t, associerParTitres(t));
    assert.deepEqual(r.fiches.map((f) => [f.champs.nom, f.champs.reference, f.champs.prix]), [["Déplacement (- de 20 km)", "DEPL1", "35"], ["Déplacement (+ de 20 km)", "DEPL2", "40"]]);
    // Même désignation, puis même référence : deux doublons. La note du bas : écartée.
    assert.equal(r.doublons, 2);
    assert.equal(r.ecartees, 1);
  });

  test("deux salariés du même nom restent deux personnes", () => {
    const t: TableauLu = { feuille: "équipe", lignes: [["Prénom", "NOM", "poste", "mail"], ["Michel", "LEBRUN", "gérant", ""], ["Josiane", "LEBRUN", "compta", ""], ["Kévin : 2 jours à rattraper de 2018"]] };
    const r = fichesDeFeuille(t, associerParTitres(t));
    assert.deepEqual(r.fiches.map((f) => `${f.champs.prenom} ${f.champs.nom}`), ["Michel LEBRUN", "Josiane LEBRUN"]);
    assert.equal(r.ecartees, 1);
  });

  test("une feuille sans liste ne rend rien, et ne compte rien", () => {
    assert.deepEqual(fichesDeFeuille(CLIENTS, { feuille: "CLIENTS (2)", nature: "aucune", ligneTitres: -1, colonnes: {} }), { feuille: "CLIENTS (2)", nature: "aucune", fiches: [], doublons: 0, ecartees: 0 });
  });

  test("sans numéros de ligne, c'est le rang dans le tableau", () => {
    const t: TableauLu = { feuille: "", lignes: [["Nom", "Mail"], ["Dupont", "dupont@atelier.example"]] };
    assert.equal(fichesDeFeuille(t, associerParTitres(t)).fiches[0].source, "ligne 2", "un CSV n'a pas de feuille à nommer");
  });
});

describe("le classeur entier, et ce qu'on en dit", () => {
  const tarif: TableauLu = { feuille: "Feuil2", lignes: [["Désignation", "Réf", "PU HT"], ["Pose fenêtre", "POSE", "185"]] };
  const notes: TableauLu = { feuille: "Feuil3", lignes: [["à faire lundi"]] };

  test("des comptes exacts, par nature, et ce qui n'a pas été repris", () => {
    const tableaux = [CLIENTS, tarif, notes];
    const lecture = lireParColonnes(tableaux, tableaux.map((t) => associer(t, null)), { feuillesMasquees: ["sauv avant tri"] });
    assert.equal(lecture.total, 5);
    assert.equal(
      lecture.message,
      "J'ai trouvé 4 clients et 1 article. 2 doublons fusionnés, 4 lignes écartées (titres, totaux, notes). " +
        "Sans liste à reprendre : « Feuil3 ». Feuille masquée, non lue : « sauv avant tri ». " +
        "Relisez, décochez ce qui ne convient pas : rien n'est enregistré avant.",
    );
  });

  test("une seule nature, aucun tri à signaler : la phrase reste juste", () => {
    const lecture = lireParColonnes([tarif], [associer(tarif, null)]);
    assert.equal(lecture.message, "J'ai trouvé 1 article. Relisez, décochez ce qui ne convient pas : rien n'est enregistré avant.");
  });

  test("rien de reconnu : on dit ce qu'il faudrait, on ne propose rien", () => {
    const lecture = lireParColonnes([notes], [associer(notes, null)]);
    assert.deepEqual(lecture.fiches, []);
    assert.match(lecture.message, /ni clients, ni fournisseurs, ni articles, ni salariés/);
    assert.match(lecture.message, /une ligne de titres/);
  });

  test(`au-delà de ${FICHES_MAX} fiches, l'écran en montre ${FICHES_MAX} et le dit`, () => {
    const beaucoup: TableauLu = { feuille: "clients", lignes: [["Nom", "Ville"], ...Array.from({ length: FICHES_MAX + 37 }, (_, i) => [`Client numéro ${i + 1}`, "Caen"])] };
    const lecture = lireParColonnes([beaucoup], [associer(beaucoup, null)]);
    assert.equal(lecture.fiches.length, FICHES_MAX);
    assert.equal(lecture.total, FICHES_MAX + 37);
    assert.match(lecture.message, new RegExp(`J'ai trouvé ${FICHES_MAX + 37} clients\\.`));
    assert.match(lecture.message, new RegExp(`Je vous en montre ${FICHES_MAX} sur ${FICHES_MAX + 37}`));
  });

  test("les lignes au-delà du plafond de lecture sont annoncées", () => {
    const long: TableauLu = { ...tarif, lignesNonLues: 1200 };
    assert.match(lireParColonnes([long], [associer(long, null)]).message, /1200 lignes n'ont pas été lues/);
    assert.deepEqual(etendueLue([long, notes]), { lignesLues: 3, lignesTotales: 1203, tronque: true });
    assert.deepEqual(etendueLue([tarif]), { lignesLues: 2, lignesTotales: 2, tronque: false });
  });
});

describe("ce que le modèle voit : quelques lignes, numérotées", () => {
  test("chaque cellule porte le rang de sa colonne, les vides sont omises", () => {
    const vue = apercu([CLIENTS]);
    assert.match(vue, /^### Feuille « CLIENTS \(2\) » — 12 ligne\(s\)$/m);
    assert.match(vue, /^L1: 0=N° ¦ 1=NOM \/ RAISON SOC\. ¦ 2=CONTACT ¦ 3=TEL/m);
    assert.match(vue, /^L5: 0=3bis ¦ 1=lemoine sarl \(charpente\) ¦ 3=02 61 91 10 03 ¦ 6=saint-lô$/m);
  });

  test("le modèle ne reçoit pas le fichier : quatorze lignes par feuille, le reste compté", () => {
    const long: TableauLu = { feuille: "clients", lignes: [["Nom", "Ville"], ...Array.from({ length: 400 }, (_, i) => [`Client ${i}`, "Caen"])] };
    const vue = apercu([long]);
    assert.equal(vue.split("\n").filter((l) => /^L\d+:/.test(l)).length, 14);
    assert.match(vue, /… et 387 autre\(s\) ligne\(s\) de la même forme\.$/);
    assert.ok(!vue.includes("Client 20"));
  });

  test("une cellule longue est coupée — sauf si elle porte une adresse", () => {
    const t: TableauLu = { feuille: "x", lignes: [["Commentaire très long ".repeat(10), `${"a".repeat(50)}@domaine-vraiment-long.example`]] };
    const vue = apercu([t]);
    assert.ok(vue.includes(`0=${"Commentaire très long ".repeat(10).slice(0, 40)} ¦`), "quarante caractères, pas un de plus");
    assert.ok(vue.includes(`${"a".repeat(50)}@domaine-vraiment-long.example`), "une adresse coupée ne serait plus masquée");
  });

  test("la consigne nomme les champs du produit et les jetons tels qu'ils sont", () => {
    const consigne = consigneAssociation();
    assert.match(consigne, /"client" → "nom", "email", "telephone", "ville", "siret", "telephone2"/);
    assert.match(consigne, /"article" → "nom", "reference", "prix", "unite"/);
    assert.match(consigne, /__PII_EMAIL_1__/);
    assert.match(consigne, /Tu ne recopies AUCUNE ligne/);
    assert.match(consigne, /« pas à jour », reste une liste/);
  });
});

// ── Le vrai lecteur de classeurs ────────────────────────────────────────────

async function classeur(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const f = wb.addWorksheet("CLIENTS (2)");
  f.mergeCells("A1:E1");
  f.getCell("A1").value = "FICHIER CLIENTS - NE PAS TRIER";
  f.getRow(3).values = ["N°", "NOM", "TEL", "VILLE", "MONTANT"];
  f.mergeCells("A4:E4");
  f.getCell("A4").value = "---- PROS ----";
  f.getRow(5).values = [1, "Boulangerie des Trois Clochers", 261911001, "Bayeux", { formula: "100*2", result: 200 }];
  f.getRow(6).values = [2, "Garage du Vieux Pont", "02 61 91 10 02", null, new Date(Date.UTC(2018, 10, 5))];
  f.getRow(7).values = [3, "Pharmacie de la Cathédrale", "02 61 91 10 08", null, { error: "#REF!" }];
  // « Bayeux » fusionné sur trois lignes : la ville vaut pour chacune.
  f.mergeCells("D5:D7");
  f.getCell("H40").value = "test";
  wb.addWorksheet("Feuil3");
  const cachee = wb.addWorksheet("sauv avant tri");
  cachee.state = "hidden";
  cachee.getRow(1).values = ["NOM", "TEL"];
  cachee.getRow(2).values = ["Menuiserie Concurrente (PAS CLIENT)", "02 61 91 10 91"];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("le classeur est lu en grilles", () => {
  test("une fusion n'est lue qu'une fois ; une fusion verticale vaut pour chaque ligne", async () => {
    const e = await extraire(await classeur(), "clients.xlsx");
    assert.deepEqual(e.tableaux?.[0].lignes, [
      ["FICHIER CLIENTS - NE PAS TRIER", "", "", "", ""],
      ["N°", "NOM", "TEL", "VILLE", "MONTANT"],
      ["---- PROS ----", "", "", "", ""],
      ["1", "Boulangerie des Trois Clochers", "261911001", "Bayeux", "200"],
      ["2", "Garage du Vieux Pont", "02 61 91 10 02", "Bayeux", "2018-11-05"],
      ["3", "Pharmacie de la Cathédrale", "02 61 91 10 08", "Bayeux", ""],
      ["", "", "", "", "", "", "", "test"],
    ]);
    assert.deepEqual(e.tableaux?.[0].numeros, [1, 3, 4, 5, 6, 7, 40], "les numéros sont ceux du fichier");
  });

  test("⚠️  une feuille masquée n'est pas lue, mais elle est nommée ; une feuille vide ne compte pas", async () => {
    const e = await extraire(await classeur(), "clients.xlsx");
    assert.deepEqual(e.tableaux?.map((t) => t.feuille), ["CLIENTS (2)"]);
    assert.deepEqual(e.feuillesMasquees, ["sauv avant tri"]);
    assert.ok(!JSON.stringify(e.tableaux).includes("Concurrente"));
  });

  test("de bout en bout, sans modèle : trois clients, le zéro rétabli, la ville de la fusion", async () => {
    const e = await extraire(await classeur(), "clients.xlsx");
    const tableaux = e.tableaux ?? [];
    const lecture = lireParColonnes(tableaux, tableaux.map((t) => associer(t, null)), { feuillesMasquees: e.feuillesMasquees });
    assert.deepEqual(
      lecture.fiches.map((f) => [f.champs.nom, f.champs.telephone, f.champs.ville, f.source]),
      [
        ["Boulangerie des Trois Clochers", "02 61 91 10 01", "Bayeux", "« CLIENTS (2) », ligne 5 — zéro du téléphone rétabli"],
        ["Garage du Vieux Pont", "02 61 91 10 02", "Bayeux", "« CLIENTS (2) », ligne 6"],
        ["Pharmacie de la Cathédrale", "02 61 91 10 08", "Bayeux", "« CLIENTS (2) », ligne 7"],
      ],
    );
    assert.match(lecture.message, /^J'ai trouvé 3 clients\. 2 lignes écartées \(titres, totaux, notes\)\. Feuille masquée, non lue : « sauv avant tri »\./);
  });

  test("le texte destiné aux autres lecteurs (Atelier, dossiers) n'a pas changé de forme", async () => {
    const e = await extraire(await classeur(), "clients.xlsx");
    assert.equal(e.nature, "tableur");
    assert.match(e.texte, /^### Feuille « CLIENTS \(2\) »\n/);
    assert.match(e.texte, /### Feuille « sauv avant tri »/);
    assert.deepEqual(e.feuilles, ["CLIENTS (2)", "Feuil3", "sauv avant tri"]);
  });

  test("un fichier illisible est refusé en disant quoi faire", async () => {
    // Un ancien .xls, ou un .xlsx écrit par un autre logiciel qu'Excel.
    await assert.rejects(extraire(Buffer.from("pas un classeur"), "clients.xls"), (err: unknown) => {
      assert.ok(err instanceof ExtractionError);
      assert.match(err.message, /Ouvrez-le dans Excel, faites « Enregistrer sous » au format \.xlsx/);
      return true;
    });
  });
});

describe("un CSV est une grille lui aussi", () => {
  test("point-virgule, guillemets, retour à la ligne entre guillemets", async () => {
    const csv = 'Nom;Tél;Ville\n"Dupont, Fils & Cie";02 61 91 10 01;Caen\n\n"Atelier ""Le Rabot""";;"Saint-Lô\n(Manche)"\n';
    const e = await extraire(Buffer.from(csv, "utf8"), "clients.csv");
    assert.deepEqual(e.tableaux, [
      {
        feuille: "",
        lignes: [["Nom", "Tél", "Ville"], ["Dupont, Fils & Cie", "02 61 91 10 01", "Caen"], ['Atelier "Le Rabot"', "", "Saint-Lô (Manche)"]],
        numeros: [1, 2, 4],
        lignesNonLues: 0,
      },
    ]);
  });

  test("la virgule et la tabulation sont reconnues à leur fréquence", async () => {
    const virgule = await extraire(Buffer.from("Nom,Mail\nDupont,dupont@atelier.example\n"), "c.csv");
    assert.deepEqual(virgule.tableaux?.[0].lignes[1], ["Dupont", "dupont@atelier.example"]);
    const tabulation = await extraire(Buffer.from("Nom\tVille\nDupont, Fils\tCaen\n"), "c.csv");
    assert.deepEqual(tabulation.tableaux?.[0].lignes[1], ["Dupont, Fils", "Caen"]);
  });

  test("⚠️  un CSV d'Excel en Windows-1252 garde ses accents", async () => {
    // « Société Générale ; Saint-Lô », tel qu'Excel l'enregistre en France.
    const octets = Buffer.from([...Buffer.from("Nom;Ville\nSoci", "latin1"), 0xe9, 0x74, 0xe9, ...Buffer.from(" G", "latin1"), 0xe9, 0x6e, 0xe9, ...Buffer.from("rale;Saint-L", "latin1"), 0xf4, 0x0a]);
    const e = await extraire(octets, "clients.csv");
    assert.deepEqual(e.tableaux?.[0].lignes[1], ["Société Générale", "Saint-Lô"]);
    assert.ok(!e.texte.includes("\uFFFD"), "le texte destiné au modèle non plus");
  });

  test("un UTF-8 correct n'est jamais relu autrement, et sa marque d'ordre disparaît", async () => {
    const e = await extraire(Buffer.from("\uFEFFNom;Ville\nCrêperie du Vieux Bassin;Honfleur\n", "utf8"), "clients.csv");
    assert.deepEqual(e.tableaux?.[0].lignes, [["Nom", "Ville"], ["Crêperie du Vieux Bassin", "Honfleur"]]);
  });

  test("un fichier texte n'est pas une grille", async () => {
    const e = await extraire(Buffer.from("Nom;Ville\nDupont;Caen\n"), "notes.txt");
    assert.equal(e.tableaux, undefined);
  });
});

// ── Le modèle, remplacé par un faux fournisseur ─────────────────────────────

describe("proposer par colonnes : un seul appel, et la lecture survit à son échec", () => {
  const fetchDOrigine = globalThis.fetch;
  const cleDOrigine = process.env.MISTRAL_API_KEY;
  let appels: { corps: { messages: { role: string; content: string }[]; response_format?: unknown; temperature?: number } }[] = [];
  let repondre: () => Response;

  const completion = (contenu: unknown) =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(contenu) } }], usage: { prompt_tokens: 900, completion_tokens: 60 } }), { status: 200, headers: { "Content-Type": "application/json" } });

  beforeEach(() => {
    appels = [];
    process.env.MISTRAL_API_KEY = "cle-de-test";
    globalThis.fetch = (async (_adresse: string | URL | Request, init?: RequestInit) => {
      appels.push({ corps: JSON.parse(String(init?.body)) });
      return repondre();
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
    if (cleDOrigine === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = cleDOrigine;
  });

  const demande = () => proposerParColonnes({ tableaux: [CLIENTS], feuillesMasquees: [], nomFichier: "clients.xlsx", tenantId: "00000000-0000-0000-0000-000000000000", userId: null });

  test("le modèle reçoit un aperçu masqué, et rend une association — les lignes viennent du code", async () => {
    repondre = () => completion({ feuilles: [{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1, telephone: 3, email: 5, ville: 6, siret: 7 } }] });
    const r = await demande();
    assert.equal(appels.length, 1, "un seul appel, quelle que soit la taille du fichier");
    const envoye = appels[0].corps.messages.map((m) => m.content).join("\n");
    assert.ok(!envoye.includes("contact@boulangerie.example"), "aucune adresse en clair chez le fournisseur");
    assert.ok(!envoye.includes("02 61 91 10 01"), "aucun téléphone en clair non plus");
    assert.match(envoye, /__PII_EMAIL_\d+__/);
    assert.deepEqual(appels[0].corps.response_format, { type: "json_object" });
    assert.equal(appels[0].corps.temperature, 0);
    // Les valeurs rendues sont les VRAIES : elles n'ont jamais quitté le serveur.
    assert.deepEqual(r.fiches[0].champs, { nom: "BOULANGERIE DES TROIS CLOCHERS", email: "contact@boulangerie.example", telephone: "02 61 91 10 01", ville: "Bayeux", siret: "" });
    assert.equal(r.fiches.length, 4);
    assert.deepEqual([r.promptTokens, r.completionTokens], [900, 60]);
    assert.match(r.message, /^J'ai trouvé 4 clients\./);
  });

  test("des titres que seul le modèle sait lire : c'est SON association qui fait les fiches", async () => {
    const etrange: TableauLu = { feuille: "Feuil1", lignes: [["Qui", "Joindre", "Où"], ["Scierie des Grands Chênes", "02 61 91 30 01", "14490 BALLEROY"]] };
    assert.equal(associerParTitres(etrange).nature, "aucune", "les titres seuls n'y voient rien");
    repondre = () => completion({ feuilles: [{ feuille: "Feuil1", nature: "fournisseur", ligneTitres: 0, colonnes: { nom: 0, telephone: 1, ville: 2 } }] });
    const r = await proposerParColonnes({ tableaux: [etrange], nomFichier: "f.xlsx", tenantId: "00000000-0000-0000-0000-000000000000", userId: null });
    assert.deepEqual(r.fiches.map((f) => [f.nature, f.champs.nom, f.champs.telephone, f.champs.ville]), [["fournisseur", "Scierie des Grands Chênes", "02 61 91 30 01", "Balleroy"]]);
  });

  test("la feuille masquée est dite dans le message", async () => {
    repondre = () => new Response("panne", { status: 503 });
    const r = await proposerParColonnes({ tableaux: [CLIENTS], feuillesMasquees: ["sauv avant tri"], nomFichier: "f.xlsx", tenantId: "00000000-0000-0000-0000-000000000000", userId: null });
    assert.match(r.message, /Feuille masquée, non lue : « sauv avant tri »\./);
  });

  test("⚠️  le fournisseur en panne : les titres des colonnes prennent le relais", async () => {
    repondre = () => new Response("panne", { status: 503 });
    const r = await demande();
    assert.equal(r.fiches.length, 4);
    assert.deepEqual([r.promptTokens, r.completionTokens], [0, 0]);
  });

  test("une réponse qui n'est pas une association : pareil, sans erreur", async () => {
    repondre = () => new Response(JSON.stringify({ choices: [{ message: { content: "Voici les clients : Boulangerie…" } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { status: 200 });
    assert.equal((await demande()).fiches.length, 4);
    repondre = () => completion({ feuilles: [{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { email: 5 } }] });
    assert.equal((await demande()).fiches.length, 4, "sans colonne de nom, l'association du modèle est écartée");
  });

  test("le message est écrit par le code : aucun jeton, aucune phrase du modèle", async () => {
    repondre = () => completion({ message: "Les jetons __PII_PHONE_1__ sont conservés.", feuilles: [{ feuille: "CLIENTS (2)", nature: "client", ligneTitres: 1, colonnes: { nom: 1 } }] });
    const r = await demande();
    assert.ok(!/jeton|__PII/.test(r.message));
  });

  test("la lecture ligne à ligne (PDF, demande écrite) attend plus longtemps, et nomme les vrais jetons", async () => {
    repondre = () => completion({ message: "Deux clients trouvés.", fiches: [{ nature: "client", champs: { nom: "Dupont" } }] });
    const r = await interroger({ question: "seulement les clients de Caen", extraction: null, entreprise: "Atelier", secteur: "Services", tenantId: "00000000-0000-0000-0000-000000000000", userId: null });
    assert.equal(r.fiches.length, 1);
    assert.match(appels[0].corps.messages[0].content, /__PII_EMAIL_1__/);
    assert.ok(!appels[0].corps.messages[0].content.includes("[EMAIL_1]"), "la consigne décrivait des jetons qui n'existent pas");
    const source = lire("lib/onboarding/assistant.ts");
    assert.match(source, /const DELAI_LECTURE_MS = 150_000;/);
    assert.match(source, /temperature: 0\.1,\s+timeoutMs: DELAI_LECTURE_MS,/);
    assert.match(source, /timeoutMs: DELAI_ASSOCIATION_MS,/);
  });
});

describe("les deux routes de l'assistant prennent le même chemin", () => {
  for (const route of ["app/api/onboarding/assistant/route.ts", "app/api/onboarding/demo/route.ts"]) {
    test(`${route} : un tableur sans demande passe par les colonnes, une demande par le modèle`, () => {
      const source = lire(route);
      assert.match(source, /const tableaux = extraction\?\.tableaux\?\.length && !question\.trim\(\) \? extraction\.tableaux : null;/);
      assert.match(source, /const reponse = tableaux\s+\? await proposerParColonnes\(\{\s+tableaux,\s+feuillesMasquees: extraction\?\.feuillesMasquees,/);
      assert.match(source, /: await interroger\(\{/);
      // L'écran ne doit pas annoncer « lu partiellement » d'un fichier lu en entier.
      assert.match(source, /\.\.\.\(tableaux \? etendueLue\(tableaux\) : \{\}\),/);
    });
  }

  test("le plafond de l'écran est le même des deux côtés", () => {
    assert.equal(FICHES_MAX, 100);
    assert.match(lire("lib/onboarding/assistant.ts"), /return sorties\.slice\(0, 100\);/);
  });
});
