import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { lieuDeLaCarte, objetEntier } from "@/lib/marches/affichage";
import { lireAnnonce, type Annonce } from "@/lib/marches/annonce";
import { ESSAIS_MAX, FICHES_A_LA_FOIS, aEcrire, aJuger, ceQuiEstDit, preparerPourLEspace, type AtelierDeLAssistant, type AvisConnu, type FicheConnue } from "@/lib/marches/assistant/passe";
import { FICHES_PAR_PASSE, lancerLAssistant, lireLAssistant, plafondDuJour, preparerLEspace, preparerSiBesoin } from "@/lib/marches/assistant/service";
import { lireDossier } from "@/lib/marches/dossier";
import {
  CONSIGNE_DE_LA_FICHE,
  CONSIGNE_DE_LA_PERTINENCE,
  LONGUEUR_DU_METIER,
  MARCHES_PAR_JUGEMENT,
  VERSION_DE_FICHE,
  VERSION_DE_PERTINENCE,
  demandeDeLaFiche,
  demandeDePertinence,
  empreinteDuMetier,
  faitsDuDossier,
  fonderLaFiche,
  lireFaits,
  lireFiche,
  lirePertinences,
  metierConnu,
  metierEnClairPropre,
  porteUnePersonne,
  premierePhrase,
  raisonQuiSuppose,
  sansBroderie,
  sansMecanique,
  type MarcheAJuger,
  type MetierDeLEntreprise,
} from "@/lib/marches/fiche";
import { FicheImpossible, avecGarde, ecrireLaFiche, jugerLesMarches } from "@/lib/marches/fiche-ia";
import { descripteurConnu, libelleDuDescripteur } from "@/lib/marches/referentiel";
import { LIBELLES_DE_L_AVIS, LONGUEUR_DU_METIER_AFFICHEE, faitsEnPuces, lotVise, rangDeLAvis, type FaitsDuMarche, type FicheDeMarche, type Pertinence } from "@/lib/marches/fiche-type";

/**
 * L'assistant des marchés publics (13/10/2026) : la fiche qu'il écrit d'avance
 * de chaque avis, l'avis « votre métier ? », et la passe qui les fait écrire.
 *
 * Aucun réseau, aucune base, aucun modèle : la passe reçoit un ATELIER de
 * papier qui note chaque geste. Ce que le VRAI modèle rend se mesure ailleurs
 * (`./ops/banc-fiches.sh`, payant) ; les broderies qu'on lui retire ici sont
 * celles qu'il a réellement écrites ce jour-là.
 *
 * Les acheteurs, les entreprises et les personnes sont inventés.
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

const annonce = (id: string, objet = "Marché d'essai", suite: Record<string, unknown> = {}): Annonce =>
  lireAnnonce({ idweb: id, objet, nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: "2026-11-06T12:00:00+01:00", famille: "FNS", famille_libelle: "Marchés entre 90 k€ et seuils européens", type_marche: ["SERVICES"], descripteur_code: [186], descripteur_libelle: ["Logiciel"], code_departement: ["14"], ...suite })!;

/* ───────────────────────────── Les faits ───────────────────────────── */

describe("les faits d'un marché : lus par le code, jamais par le modèle", () => {
  test("le montant, la durée, les lots, le jugement, la visite", () => {
    const dossier = lireDossier({ MAPA: { initial: { duree: { nbMois: "12" }, criteres: { criterePondere: [{ criterePCT: "60", critere: "Prix" }, { criterePCT: "40", critere: "Valeur technique" }] } } } });
    assert.deepEqual(faitsDuDossier(dossier), { montant: dossier.montant, duree: "12 mois", lots: 0, jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" }, visite: false });
  });

  test("les lots se comptent, la visite se dit, et chaque texte est borné", () => {
    const lot = { titre: "Lot", description: "", montant: "", duree: "", lieu: "", criteres: [] };
    const dossier = { ...lireDossier({}), montant: "150 000 € estimés", duree: "48 mois", lots: [lot, lot, lot], visite: "Visite obligatoire — sur rendez-vous" };
    assert.deepEqual(faitsDuDossier(dossier), { montant: "150 000 € estimés", duree: "48 mois", lots: 3, jugement: { valeur: "", precision: "" }, visite: true });
    const bavard = faitsDuDossier({ ...lireDossier({}), montant: "m".repeat(500), duree: "d".repeat(500) });
    assert.deepEqual([bavard.montant.length, bavard.duree.length, bavard.lots, bavard.visite], [120, 80, 0, false]);
  });

  test("un avis qui n'écrit rien : rien — pas un zéro", () => {
    assert.deepEqual(faitsDuDossier(lireDossier({})), { montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false });
  });

  test("relus de la base : ce qui n'a pas la forme attendue est rendu vide", () => {
    const faits: FaitsDuMarche = { montant: "150 000 € estimés", duree: "48 mois", lots: 3, jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" }, visite: true };
    assert.deepEqual(lireFaits(JSON.parse(JSON.stringify(faits))), faits);
    assert.deepEqual(lireFaits(null), { montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false });
    assert.deepEqual(lireFaits({ montant: 150000, duree: ["48"], lots: "3", jugement: "60 %", visite: "oui" }), { montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false });
    assert.equal(lireFaits({ lots: -2 }).lots, 0);
    assert.equal(lireFaits({ lots: 2.5 }).lots, 0);
    assert.equal(lireFaits({ lots: 100_000 }).lots, 999);
    assert.equal(lireFaits({ montant: "x".repeat(500) }).montant.length, 120);
  });

  test("en puces, dans l'ordre où on les lit — et rien pour ce que l'avis ne dit pas", () => {
    assert.deepEqual(faitsEnPuces({ montant: "150 000 € estimés", duree: "48 mois", lots: 3, jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" }, visite: true }), ["150 000 € estimés", "48 mois", "3 lots", "Prix 60 %", "Visite obligatoire"]);
    assert.deepEqual(faitsEnPuces({ montant: "", duree: "", lots: 1, jugement: { valeur: "Selon le lot", precision: "Les critères changent d'un lot à l'autre" }, visite: false }), ["1 lot"]);
    assert.deepEqual(faitsEnPuces({ montant: "", duree: "", lots: 0, jugement: { valeur: "À lire", precision: "Écrit en toutes lettres, plus bas" }, visite: false }), []);
    // Un poids sans son nom ne dit rien : la puce se tait.
    assert.deepEqual(faitsEnPuces({ montant: "", duree: "", lots: 0, jugement: { valeur: "60 %", precision: "" }, visite: false }), []);
  });
});

describe("le lot que l'objet de l'avis désigne : lu par le code, pour une explication qui décrit volontiers le projet entier", () => {
  test("un seul lot nommé, ou une relance : la puce le dit", () => {
    for (const [objet, attendu] of [
      ["Réhabilitation de la salle des fêtes d'Essai - relance du lot 3 - suite à déclaration sans suite", "Relance du lot 3"],
      ["Construction des locaux techniques - Relance du lot n°5 - Ascenseurs", "Relance du lot 5"],
      ["Construction du siège - Lot n°02 « Gros œuvre » – Relance suite à résiliation", "Relance du lot 2"],
      ["Reconsultation du lot n°04 - Échafaudages", "Relance du lot 4"],
      ["FOURNITURE DE MOBILIERS - RELANCE LOTS 7 ET 8", "Relance des lots 7 et 8"],
      ["AIRES DE JEUX - RELANCE LOTS 1, 2, et 4", "Relance des lots 1, 2 et 4"],
      ["Missions de contrôle - RELANCE LOTS N°2 ET 3", "Relance des lots 2 et 3"],
      ["Outillage - RELANCE des lots n° 1, 5 et ajout du lot 8", "Relance des lots 1, 5 et 8"],
      ["Rénovation du gymnase - relance des lots 12 & 3", "Relance des lots 3 et 12"],
      ["Relance du lot 4 puis, de nouveau, du lot 4", "Relance du lot 4"],
      ["Travaux de l'école d'Essai - lot 1", "Lot 1"],
      ["LOT 3 - LA TECHNIQUE AUDIOVISUELLE", "Lot 3"],
      ["Lot 2_ Installation générale du mobilier", "Lot 2"],
      ["Lot 1 bis - Travaux de voirie", "Lot 1 bis"],
      ["Remplacement de la production de froid - Lot 03 - Process Froid", "Lot 3"],
      ["Plantations - Lot 2 : Deuxième phase (2026-2027)", "Lot 2"],
      ["Lot 3 : 12 fenêtres", "Lot 3"],
      ["Assurance des véhicules lot n°5", "Lot 5"],
    ] as const) assert.equal(lotVise(objet), attendu, objet);
  });

  test("⚠️  dans le doute, rien : la liste des lots du marché, un compte, une suite qu'on ne sait pas lire, un nom de lieu", () => {
    for (const objet of [
      // Plusieurs lots nommés sans relance : c'est la liste des lots du marché.
      "Traitement des déchets - Lot 1 : Bois - Lot 2 : Plâtre",
      "Comptabilité (lot 1) et gestion de paie (lot 2)",
      "Concession de plage – Lots 2, 5, 10, 11, 13 et 18",
      // Un compte de lots.
      "Fourniture de carburants (7 lots)",
      "Transports scolaires 2 lots - 2027",
      "MISE A DISPOSITION DE PERSONNELS 3 LOTS",
      // Une suite qu'on ne sait pas lire en entier : en dire le début serait faux.
      "Restructuration du centre hospitalier - Lots 7 8 10 11",
      "Services d'assurances - lots 1 à 6",
      "Travaux - lots 2 – 5",
      "Travaux de l'école - lot 1 - 2 classes",
      "ASSURANCES - RELANCE LOT 2A ET LOT 2B",
      "RELANCE DES LOTS 1, 2, 3, 4, 5, 6, 7, 8 et 9",
      // Ce qui n'est pas un lot de marché.
      "Aménagement des abords des lots 5.3 et 5.4",
      "Ventilateurs pour les collèges de LOT-ET-GARONNE",
      "Confortement d'un talus - Canton Lot et Palanges",
      "Déchets du SYDED DU LOT",
      "Réseaux du lotissement 3",
      "Aménagement de l'îlot 3",
      "Travaux du sous-lot 3",
      "Achat d'un lot 2026 de fournitures",
      // Une relance sans lot nommé, et rien du tout.
      "Entretien des espaces verts - relance",
      "Entretien des espaces verts",
      "",
    ]) assert.equal(lotVise(objet), "", objet);
  });

  test("la carte ne le dit que là où le titre de l'assistant a remplacé l'objet", () => {
    const carte = sansCommentaires(source("src/components/crm/marches/carte-expliquee.tsx"));
    assert.match(carte, /const lot = expliquee \? lotVise\(annonce\.objet\) : "";/);
    assert.match(carte, /\{lot \? <Pastille ton="attention">\{lot\}<\/Pastille> : null\}/);
    assert.match(carte, /\{puces\.length > 0 \|\| lot \? \(/);
  });
});

/* ───────────────────────────── Ce qui part au modèle ───────────────────────────── */

describe("la demande de fiche : ce que le code a lu de l'avis, pas l'avis entier", () => {
  const a = annonce("26-100", "Acquisition d'un logiciel de billetterie pour trois piscines");

  test("l'objet, l'acheteur, le genre, la description, les titres des lots", () => {
    const demande = demandeDeLaFiche(a, { description: "Le logiciel gère la caisse et le contrôle d'accès.", lots: [{ titre: "Lot 1 : Logiciel", description: "", montant: "", duree: "", lieu: "", criteres: [] }, { titre: "Lot 2 : Bornes", description: "", montant: "", duree: "", lieu: "", criteres: [] }] });
    assert.equal(
      demande,
      ["Objet : Acquisition d'un logiciel de billetterie pour trois piscines", "Acheteur : Commune d'Essai", "Type de marché : Services", "Catégorie : De 90 k€ aux seuils européens", "Description : Le logiciel gère la caisse et le contrôle d'accès.", "Découpé en 2 parties :\n- Lot 1 : Logiciel\n- Lot 2 : Bornes"].join("\n"),
    );
  });

  test("⚠️  l'objet que la liste a coupé part ENTIER quand l'avis l'écrit — le vrai modèle complétait le mot coupé", () => {
    // Relevé le 13/10/2026 : « … processus d'état des li » → « le suivi des liaisons ». L'avis disait « états des lieux ».
    const coupe = annonce("26-98600", "Le grand port, ci-après dénommé « Haropa Port », dispose d'une solution web, Domaps, permettant de piloter ses processus d'état des li");
    const intitule = "Le grand port, ci-après dénommé « HAROPA PORT », dispose d'une solution web, DOMAPS, permettant de piloter ses processus d'état des lieux sur l'espace portuaire.\nHAROPA PORT souhaite confier à des tiers la maintenance de la solution DOMAPS";
    const demande = demandeDeLaFiche(coupe, { description: "", lots: [], intitule });
    assert.match(demande, /^Objet : Le grand port, ci-après dénommé « HAROPA PORT », dispose d'une solution web, DOMAPS, permettant de piloter ses processus d'état des lieux sur l'espace portuaire\. HAROPA PORT souhaite confier à des tiers la maintenance de la solution DOMAPS$/m);
    assert.doesNotMatch(demande, /état des li(?!eux)/);
    // Sans intitulé à lire, la demande est celle d'avant.
    assert.match(demandeDeLaFiche(coupe, { description: "", lots: [] }), /processus d'état des li$/m);
    // Une description qui redit l'intitulé entier n'est pas répétée.
    assert.doesNotMatch(demandeDeLaFiche(coupe, { description: intitule, lots: [], intitule }), /Description/);
  });

  test("l'objet entier : seulement quand l'intitulé de l'avis COMMENCE par l'objet de la liste", () => {
    const objet = "Prestations d'entretien des espaces verts de la commune et de ses";
    const suite = "Prestations d'entretien des espaces verts de la commune et de ses écoles, pour trois ans";
    assert.equal(objetEntier(objet, suite), suite);
    // À la casse et aux blancs près : la liste du BOAMP réécrit les capitales et aplatit les retours à la ligne.
    assert.equal(objetEntier(objet.toUpperCase(), suite), suite);
    assert.equal(objetEntier(objet, suite.replace(" de la ", "\n de  la ")), suite);
    // Le même texte, pas plus long : rien à remplacer.
    assert.equal(objetEntier(objet, objet), objet);
    assert.equal(objetEntier(objet, ""), objet);
    // ⚠️  Un intitulé qui dit AUTRE chose ne remplace pas l'objet : on ne sait pas lequel la liste a montré.
    assert.equal(objetEntier(objet, "Relance du lot 3 : taille des haies du stade municipal et de ses abords, pour trois ans"), objet);
    assert.equal(objetEntier(objet, `Avis rectificatif — ${suite}`), objet);
    // Un objet trop court pour qu'on reconnaisse le même texte : gardé tel quel.
    assert.equal(objetEntier("Travaux", "Travaux de voirie et réseaux divers, programme 2027"), "Travaux");
    // Un intitulé interminable est borné, sur un mot entier.
    const long = objetEntier(objet, `${suite} ${"et autres prestations ".repeat(80)}`);
    assert.ok(long.length <= 901 && long.endsWith("…") && long.startsWith(suite));
  });

  test("⚠️  un objet que la liste dit coupé, sans intitulé pour le compléter : son dernier morceau est ôté, et c'est dit", () => {
    // La liste finit certains objets coupés par des points de suspension : le dernier mot peut n'être qu'un morceau.
    assert.equal(objetEntier("Réfection et mise en conformité des complexes d'étanchéité de...", ""), "Réfection et mise en conformité des complexes d'étanchéité […]");
    assert.equal(objetEntier("Réfection et mise en conformité des complexes d'étanch…", ""), "Réfection et mise en conformité des complexes […]");
    // Avec son intitulé, il est complété, pas tronqué.
    assert.equal(objetEntier("Réfection et mise en conformité des complexes d'étanchéité de...", "Réfection et mise en conformité des complexes d'étanchéité des toitures"), "Réfection et mise en conformité des complexes d'étanchéité des toitures");
    // Un objet entier n'est jamais touché, même sans point final.
    assert.equal(objetEntier("Prestations de maintenance du parc informatique", ""), "Prestations de maintenance du parc informatique");
  });

  test("la consigne dit quoi faire d'un texte coupé : ne rien compléter", () => {
    assert.match(CONSIGNE_DE_LA_FICHE, /a été COUPÉ : tu n'écris rien de ce qui manque, et tu ne complètes jamais un mot coupé\./);
    // Une consigne revue fait réécrire toutes les fiches : c'est voulu, les anciennes ont pu compléter un mot.
    assert.equal(VERSION_DE_FICHE, 2);
  });

  test("⚠️  jamais les mots-clés du BOAMP : le vrai modèle décrivait le travail d'après eux", () => {
    const demande = demandeDeLaFiche(a, { description: "", lots: [] });
    assert.doesNotMatch(demande, /Logiciel\b.*BOAMP|Mots-clés|Classement/);
    assert.doesNotMatch(sansCommentaires(source("src/lib/marches/fiche.ts")).slice(0, sansCommentaires(source("src/lib/marches/fiche.ts")).indexOf("export function demandeDePertinence")), /descripteurs/);
  });

  test("un avis sans catégorie ni genre : la ligne manque, elle n'est pas écrite vide", () => {
    const nu = annonce("26-101", "Entretien des espaces verts", { famille_libelle: "", type_marche: [] });
    assert.equal(demandeDeLaFiche(nu, { description: "", lots: [] }), "Objet : Entretien des espaces verts\nAcheteur : Commune d'Essai");
  });

  test("une description qui redit l'objet n'est pas répétée", () => {
    assert.doesNotMatch(demandeDeLaFiche(a, { description: "  Acquisition d'un logiciel de billetterie   pour trois piscines ", lots: [] }), /Description/);
  });

  test("ce qui ne parle que de procédure ne part pas : le vrai modèle en tirait « sans prix fixe » pour des prix fermes", () => {
    assert.equal(sansMecanique("Accord-cadre à bon de commande Lot unique Mono-attributaire Prix fermes Sans montant minimum et avec montant maximum"), "");
    assert.equal(sansMecanique("Les prestations sont réglées par des prix forfaitaires"), "");
    assert.equal(sansMecanique("La présente consultation est passée dans le respect des articles R. 2123-1 du Code de la commande publique. Elle concerne le centre aquatique et deux bassins d'apprentissage."), "Elle concerne le centre aquatique et deux bassins d'apprentissage.");
    assert.equal(sansMecanique("Le marché est reconductible trois fois ; il porte sur l'entretien de vingt ascenseurs."), "il porte sur l'entretien de vingt ascenseurs.");
    assert.equal(sansMecanique("  Fourniture   de repas  "), "Fourniture de repas");
    assert.doesNotMatch(demandeDeLaFiche(a, { description: "Accord-cadre mono-attributaire à prix unitaires.", lots: [] }), /Description/);
  });

  test("chaque tournure de procédure, seule, fait partir sa phrase — et ce qui parle du travail reste", () => {
    const mecanique = [
      "Accord-cadre de services.", "Émission de bons de commande.", "Des marchés subséquents suivront.", "Marché mono-attributaire.", "Marché multi attributaire.",
      "Prix fermes.", "Prix unitaires.", "Prix révisables.", "Prix global et définitif.", "Montant minimum de dix euros.", "Montant maxi annuel.",
      "Procédure adaptée.", "Procédure formalisée.", "Appel d'offres en procédure ouverte.", "Procédure restreinte.", "Code de la commande publique.",
      "Selon l'article L. 2125-1.", "Articles R2123-1 et suivants.", "Marché reconductible.", "Une tranche ferme.", "Deux tranches optionnelles.", "Tranche conditionnelle.",
      "La consultation est passée en ligne.", "Lot unique.", "Les variantes sont interdites.",
    ];
    for (const phrase of mecanique) assert.equal(sansMecanique(phrase), "", phrase);
    for (const phrase of ["Fourniture de repas.", "Le prix des repas est affiché.", "Une tranche de travaux par an.", "Trois lots de menuiserie.", "Entretien de vingt ascenseurs."]) assert.equal(sansMecanique(phrase), phrase, phrase);
    // ⚠️  Le point de « L. » ne coupe pas la phrase : coupée là, la référence d'article restait.
    assert.equal(sansMecanique("Entretien des parcs. Selon l'article L. 2125-1 du code. Tonte chaque mois."), "Entretien des parcs. Tonte chaque mois.");
  });

  test("douze lots au plus, des titres bornés, une description bornée", () => {
    const lots = Array.from({ length: 20 }, (_, i) => ({ titre: `Lot ${i + 1} : ${"x".repeat(300)}`, description: "", montant: "", duree: "", lieu: "", criteres: [] }));
    const demande = demandeDeLaFiche(a, { description: "mot ".repeat(1_000), lots });
    assert.match(demande, /Découpé en 20 parties :/);
    assert.equal(demande.match(/^- Lot/gm)?.length, 12);
    assert.ok(demande.split("\n").every((l) => l.length <= 1_620), "aucune ligne ne dépasse sa borne");
    assert.ok(demande.split("\n").filter((l) => l.startsWith("- ")).every((l) => l.length <= 143 && l.endsWith("…")), "un titre de lot tient en cent quarante caractères");
    assert.ok(demande.split("\n").find((l) => l.startsWith("Description : "))!.length > 1_000, "la description, elle, a seize cents caractères");
  });

  test("la consigne interdit ce que le vrai modèle a brodé, et ne promet que trois champs", () => {
    for (const mot of ["TRADUIS", "AUCUN exemple", "Tu ne dis PAS pourquoi", "Aucun nom de personne", "Ni montant, ni date, ni durée", "UNE SEULE phrase"]) assert.ok(CONSIGNE_DE_LA_FICHE.includes(mot), mot);
    assert.deepEqual([...CONSIGNE_DE_LA_FICHE.matchAll(/^ {2}"(\w+)":/gm)].map((m) => m[1]), ["titre", "enClair", "pourQui"]);
    // Ses exemples ne viennent d'aucun métier du parc : un exemple « logiciel » revenait tel quel dans les titres.
    assert.doesNotMatch(CONSIGNE_DE_LA_FICHE, /logiciel de billetterie|ordinateurs de la mairie/i);
  });
});

/* ───────────────────────────── Ce qu'on garde de la réponse ───────────────────────────── */

describe("la réponse du modèle, sans ses broderies", () => {
  test("la parenthèse d'exemples est ôtée — relevé : « (comme Word, Excel, PowerPoint) »", () => {
    assert.equal(sansBroderie("La mairie forme ses agents aux outils bureautiques (comme Word, Excel, PowerPoint)."), "La mairie forme ses agents aux outils bureautiques.");
    assert.equal(sansBroderie("Des produits de nettoyage (liquides, poudres, etc.) pour les locaux."), "Des produits de nettoyage pour les locaux.");
    assert.equal(sansBroderie("Un logiciel (par exemple de caisse) pour la piscine."), "Un logiciel pour la piscine.");
    assert.equal(sansBroderie("Des outils (balais, serpillières, …) pour les agents."), "Des outils pour les agents.");
    assert.equal(sansBroderie("Des outils (balais, seaux...) pour les agents."), "Des outils pour les agents.");
    assert.equal(sansBroderie("Des équipements (ex. des bennes) pour la voirie."), "Des équipements pour la voirie.");
    assert.equal(sansBroderie("Du mobilier (tel que des bancs) pour le parc."), "Du mobilier pour le parc.");
  });

  test("les exemples à la suite aussi — relevé : « comme Word, Excel, PowerPoint et Internet »", () => {
    assert.equal(sansBroderie("Apprendre aux agents à utiliser les outils bureautiques comme Word, Excel, PowerPoint et Internet."), "Apprendre aux agents à utiliser les outils bureautiques.");
    assert.equal(sansBroderie("La ville achète du matériel, notamment des balais et des seaux."), "La ville achète du matériel.");
    assert.equal(sansBroderie("Des équipements tels que des bennes."), "Des équipements.");
  });

  test("ce qui est ôté ne laisse pas de blanc devant la ponctuation", () => {
    assert.equal(sansBroderie("Un logiciel (par exemple de caisse) , livré en mai."), "Un logiciel, livré en mai.");
    assert.equal(sansBroderie("Un logiciel , livré ; en mai ."), "Un logiciel, livré; en mai.");
  });

  test("une parenthèse qui précise, sans exemple, reste", () => {
    assert.equal(sansBroderie("Le département construit un bâtiment (deux niveaux)."), "Le département construit un bâtiment (deux niveaux).");
  });

  test("la phrase qui suppose part entière — relevé : « et peut-être diffusion si c'est inclus »", () => {
    assert.equal(sansBroderie("Le département veut un magazine. Il faut le concevoir, l'imprimer, et peut-être le diffuser si c'est inclus."), "Le département veut un magazine.");
    assert.equal(sansBroderie("Il utilise sans doute déjà un outil."), "");
    assert.equal(sansBroderie("Le port fait entretenir son logiciel. Il souhaite probablement le remplacer."), "Le port fait entretenir son logiciel.");
  });

  test("chaque mot qui suppose, seul, fait partir sa phrase", () => {
    for (const mot of ["peut-être", "sans doute", "probablement", "vraisemblablement", "éventuellement", "si c'est inclus", "si c’est inclus", "si besoin", "au besoin"]) {
      assert.equal(sansBroderie(`La ville achète des bancs. Elle les fera poser ${mot}.`), "La ville achète des bancs.", mot);
    }
    // « Besoin » seul ne suppose rien.
    assert.equal(sansBroderie("La ville a besoin de bancs."), "La ville a besoin de bancs.");
  });

  test("une seule phrase : la suite est du remplissage — et une abréviation ne la termine pas", () => {
    assert.equal(premierePhrase("L'université fait entretenir son application. Elle existe déjà."), "L'université fait entretenir son application.");
    assert.equal(premierePhrase("La commune fait rénover l'église St. Martin de Caen. Elle date de 1850."), "La commune fait rénover l'église St. Martin de Caen.");
    assert.equal(premierePhrase("Une seule phrase sans point"), "Une seule phrase sans point");
    assert.equal(premierePhrase("Le lot vaut 1 250,50 euros. Ensuite rien."), "Le lot vaut 1 250,50 euros.");
    // Un point suivi d'une minuscule ne finit pas la phrase.
    assert.equal(premierePhrase("La commune fait entretenir env. dix parcs. Ensuite rien."), "La commune fait entretenir env. dix parcs.");
    assert.equal(premierePhrase("  Une phrase !  Une autre.  "), "Une phrase !");
    assert.equal(premierePhrase(""), "");
  });
});

describe("ce qu'une fiche gardée ne porte jamais : une personne", () => {
  const oui = ["Contact : marie.exemple@mairie-essai.example", "Appeler le 02 31 00 00 00", "Tél. +33 6 12 34 56 78", "0612345678", "Renseignements auprès de Mme Dupont", "M. Jean-Pierre Martin suit le dossier", "voir Monsieur Durand", "Écrire à __PII_EMAIL_1__", "Dr Lefèvre", "3 licences @ 50 €", "suivre @mairie_essai", "achats@mairie"];
  const non = ["La commune d'Essai achète un logiciel", "Marché de 150 000 euros sur 48 mois", "Travaux à l'école Jules-Ferry", "Lot 2 : menuiseries", "Rue du Docteur-Roux", "Le département de la Manche", "17 bennes pour 2026", "Monsieur le Maire signe le marché", "La mairie de Mme-la-Générale"];
  for (const t of oui) test(`refusé : « ${t} »`, () => assert.equal(porteUnePersonne(t), true));
  for (const t of non) test(`admis : « ${t} »`, () => assert.equal(porteUnePersonne(t), false));
});

describe("lire la fiche que le modèle rend", () => {
  const bonne = { titre: "Logiciel de caisse pour trois piscines.", enClair: "L'agglomération achète un logiciel pour gérer les entrées de ses trois piscines.", pourQui: "Pour un éditeur de logiciels." };

  test("trois textes, sans point final au titre ni au métier", () => {
    assert.deepEqual(lireFiche(bonne), { titre: "Logiciel de caisse pour trois piscines", enClair: "L'agglomération achète un logiciel pour gérer les entrées de ses trois piscines.", pourQui: "Pour un éditeur de logiciels" });
  });

  test("sans Markdown, sans guillemets autour, sur une ligne", () => {
    const lue = lireFiche({ titre: "**Logiciel** de `caisse`", enClair: "« L'agglomération achète\n un [logiciel](https://exemple.example/x) pour ses piscines. »", pourQui: '"Pour un éditeur"' });
    assert.deepEqual(lue, { titre: "Logiciel de caisse", enClair: "L'agglomération achète un logiciel pour ses piscines.", pourQui: "Pour un éditeur" });
  });

  test("une seule phrase gardée, les broderies ôtées", () => {
    const lue = lireFiche({ ...bonne, enClair: "La mairie forme ses agents aux outils bureautiques (comme Word, Excel). Les formations doivent couvrir les outils du personnel." });
    assert.equal(lue?.enClair, "La mairie forme ses agents aux outils bureautiques.");
  });

  test("le titre et le métier concerné perdent leurs broderies aussi", () => {
    assert.deepEqual(lireFiche({ titre: "Outils bureautiques (comme Word, Excel)", enClair: "La mairie forme ses agents aux outils bureautiques.", pourQui: "Pour un organisme de formation, notamment en bureautique." }), {
      titre: "Outils bureautiques",
      enClair: "La mairie forme ses agents aux outils bureautiques.",
      pourQui: "Pour un organisme de formation",
    });
  });

  test("⚠️  refusée, pas réparée : une trace de personne dans le titre ou l'explication", () => {
    assert.equal(lireFiche({ ...bonne, titre: "Logiciel suivi par Mme Dupont" }), null);
    assert.equal(lireFiche({ ...bonne, enClair: "La commune achète un logiciel ; écrire à achats@mairie-essai.example pour le dossier." }), null);
    assert.equal(lireFiche({ ...bonne, enClair: "La commune achète un logiciel, renseignements au 02 31 00 00 00 auprès du service." }), null);
    assert.equal(lireFiche({ ...bonne, titre: "Logiciel pour __PII_EMAIL_1__ et ses piscines" }), null);
  });

  test("dans le métier, la trace d'une personne le vide — la fiche, elle, reste", () => {
    assert.deepEqual(lireFiche({ ...bonne, pourQui: "Pour M. Durand, éditeur" })?.pourQui, "");
    assert.equal(lireFiche({ ...bonne, pourQui: "Non précisé dans l'avis" })?.pourQui, "");
    assert.equal(lireFiche({ ...bonne, pourQui: 42 })?.pourQui, "");
  });

  test("refusée : pas de titre, pas d'explication, ou « non précisé »", () => {
    assert.equal(lireFiche(null), null);
    assert.equal(lireFiche("un texte"), null);
    assert.equal(lireFiche({}), null);
    assert.equal(lireFiche({ ...bonne, titre: "" }), null);
    assert.equal(lireFiche({ ...bonne, titre: "Achat" }), null);
    assert.equal(lireFiche({ ...bonne, enClair: "Un achat." }), null);
    assert.equal(lireFiche({ ...bonne, enClair: { fr: "un objet" } }), null);
    assert.equal(lireFiche({ ...bonne, titre: "Objet non précisé dans l'avis" }), null);
    assert.equal(lireFiche({ ...bonne, enClair: "Ce que l'acheteur veut n'est pas dit, non communiqué à ce stade." }), null);
    // Une explication qui n'était que supposition ne laisse rien.
    assert.equal(lireFiche({ ...bonne, enClair: "L'acheteur veut sans doute remplacer son logiciel actuel par un autre." }), null);
  });

  test("bornée : un titre de cent dix caractères, une phrase de trois cent vingt", () => {
    const lue = lireFiche({ titre: `Logiciel ${"de gestion ".repeat(30)}`, enClair: `La commune achète ${"un logiciel de gestion ".repeat(40)}`, pourQui: `Pour ${"un éditeur ".repeat(40)}` })!;
    assert.ok(lue.titre.length <= 111 && lue.titre.endsWith("…"));
    assert.ok(lue.enClair.length <= 321 && lue.enClair.endsWith("…"));
    assert.ok(lue.pourQui.length <= 161);
  });
});

describe("la fiche, confrontée à ce qui est parti au modèle", () => {
  const fiche = { titre: "Logiciel de caisse", enClair: "L'agglomération achète un logiciel pour ses piscines.", pourQui: "Pour un éditeur" };
  const demande = "Objet : Acquisition d'un logiciel\nDescription : 17 bornes, 150 000 euros au plus, marché 2026-14";

  test("sans chiffre : fondée", () => {
    assert.deepEqual(fonderLaFiche(fiche, demande), fiche);
  });

  test("un nombre qui vient de l'avis est toléré, quelle que soit son écriture — une année aussi", () => {
    assert.notEqual(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète un logiciel pour 150 000 euros en 2027." }, demande), null);
    // L'avis écrit « 150.000 », la fiche « 150 000 » : c'est le même nombre.
    assert.notEqual(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète un logiciel pour 150 000 euros." }, "Montant : 150.000 €"), null);
    assert.notEqual(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète un logiciel pour 150 000 euros." }, "Montant : 150\u00a0000 €"), null);
    // Une année n'est tolérée que si c'en est une : « 3020 » doit venir de l'avis.
    assert.equal(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète 3020 licences d'un logiciel." }, demande), null);
  });

  test("⚠️  un nombre que l'avis n'écrit pas : la fiche entière est refusée", () => {
    assert.equal(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète un logiciel pour 240 000 euros." }, demande), null);
    assert.equal(fonderLaFiche({ ...fiche, titre: "Logiciel de caisse à 99 000 €" }, demande), null);
    assert.equal(fonderLaFiche({ ...fiche, pourQui: "Pour un éditeur de plus de 5 000 salariés" }, demande), null);
    // « 50 000 » n'est pas dans « 150 000 », même s'il en est un morceau.
    assert.equal(fonderLaFiche({ ...fiche, enClair: "L'agglomération achète un logiciel pour 50 000 euros." }, demande), null);
  });
});

/* ───────────────────────────── « Votre métier ? » ───────────────────────────── */

const METIER: MetierDeLEntreprise = { phrase: "Menuiserie : fabrication et pose de fenêtres. Pas de gros œuvre.", metiers: ["Menuiserie", "Bois"] };
const marche = (n: number, suite: Partial<MarcheAJuger> = {}): MarcheAJuger => ({ titre: `Marché ${n}`, enClair: `La commune achète la chose ${n}.`, pourQui: `Pour un métier ${n}`, motsCles: ["Menuiserie"], ...suite });

describe("ce qui part au modèle pour juger : le métier, puis les fiches", () => {
  test("la phrase du Dirigeant, les métiers cochés, les marchés numérotés", () => {
    assert.equal(
      demandeDePertinence(METIER, [marche(1), marche(2, { pourQui: "", motsCles: [] })]),
      [
        "Son métier, dit par lui : Menuiserie : fabrication et pose de fenêtres. Pas de gros œuvre.",
        "Les métiers qu'il a cochés pour son tri : Menuiserie, Bois",
        "",
        "--- Marchés ---",
        "1. Marché 1",
        "   La commune achète la chose 1.",
        "   Pour un métier 1",
        "   Mots-clés : Menuiserie",
        "2. Marché 2",
        "   La commune achète la chose 2.",
      ].join("\n"),
    );
  });

  test("douze métiers cochés au plus, six mots-clés par marché", () => {
    const demande = demandeDePertinence({ phrase: "", metiers: Array.from({ length: 15 }, (_, i) => `Métier ${i + 1}`) }, [marche(1, { motsCles: Array.from({ length: 9 }, (_, i) => `mot${i + 1}`) })]);
    assert.match(demande, /^Les métiers qu'il a cochés pour son tri : Métier 1, .+, Métier 12\n/);
    assert.ok(!demande.includes("Métier 13"));
    assert.match(demande, /^ {3}Mots-clés : mot1, mot2, mot3, mot4, mot5, mot6$/m);
  });

  test("les blancs en trop d'une fiche ne partent pas", () => {
    assert.match(demandeDePertinence({ phrase: "  Menuiserie  et\n bois ", metiers: [] }, [marche(1, { titre: " Fenêtres   de l'école ", enClair: "La commune\n fait poser  des fenêtres." })]), /^Son métier, dit par lui : Menuiserie et bois\n\n--- Marchés ---\n1\. Fenêtres de l'école\n {3}La commune fait poser des fenêtres\.\n/);
  });

  test("sans phrase : les métiers cochés seuls ; sans rien : pas de quoi juger", () => {
    assert.match(demandeDePertinence({ phrase: "  ", metiers: ["Menuiserie"] }, [marche(1)]), /^Les métiers qu'il a cochés pour son tri : Menuiserie\n\n--- Marchés ---/);
    assert.equal(metierConnu({ phrase: "", metiers: ["Menuiserie"] }), true);
    assert.equal(metierConnu({ phrase: "Menuisier", metiers: [] }), true);
    assert.equal(metierConnu({ phrase: "   ", metiers: [] }), false);
  });

  test("la phrase du métier : une ligne, quatre cents caractères, aucun caractère de contrôle", () => {
    assert.equal(LONGUEUR_DU_METIER, 400);
    assert.equal(LONGUEUR_DU_METIER_AFFICHEE, LONGUEUR_DU_METIER);
    assert.equal(metierEnClairPropre("  Agence web\n et  logiciels\tde gestion \u0007 "), "Agence web et logiciels de gestion");
    assert.equal(metierEnClairPropre("x".repeat(900)).length, 400);
    assert.equal(metierEnClairPropre(42), "");
    assert.equal(metierEnClairPropre(null), "");
  });

  test("la consigne ne juge que le métier, et dit les trois réponses", () => {
    for (const mot of ['"oui"', '"peut-etre"', '"non"', "UNIQUEMENT si le travail demandé est son métier", "Ni le montant, ni le lieu", "TOUS les marchés"]) assert.ok(CONSIGNE_DE_LA_PERTINENCE.includes(mot), mot);
    assert.equal(MARCHES_PAR_JUGEMENT, 8);
    // « Pas votre métier », pas « Pas pour vous » : c'est tout ce que l'assistant juge.
    assert.deepEqual(LIBELLES_DE_L_AVIS, { oui: "Votre métier", "peut-etre": "À regarder", non: "Pas votre métier" });
  });
});

describe("lire les avis que le modèle rend", () => {
  test("rangés par numéro, quel que soit l'ordre de la réponse", () => {
    const rendus = lirePertinences({ avis: [{ n: 2, avis: "non", raison: "Charpente, hors de votre métier." }, { n: 1, avis: "oui", raison: "Fenêtres, votre métier" }] }, 3);
    assert.deepEqual(rendus, [{ avis: "oui", raison: "Fenêtres, votre métier" }, { avis: "non", raison: "Charpente, hors de votre métier" }, null]);
  });

  test("« peut-être » avec son accent, en capitales, un numéro en chaîne : compris", () => {
    assert.deepEqual(lirePertinences({ avis: [{ n: "1", avis: " Peut-être ", raison: "" }] }, 1), [{ avis: "peut-etre", raison: "" }]);
    assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "OUI" }] }, 1), [{ avis: "oui", raison: "" }]);
  });

  test("⚠️  dans le doute, pas d'avis : mot inconnu, numéro hors liste, doublon", () => {
    assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "plutôt oui" }, { n: 0, avis: "oui" }, { n: 4, avis: "oui" }, { n: 1.5, avis: "oui" }, null, "oui"] }, 3), [null, null, null]);
    // Deux réponses pour un même marché : on ne sait pas laquelle croire — même si elles disent pareil.
    assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "oui" }, { n: 1, avis: "non" }, { n: 2, avis: "non" }] }, 2), [null, { avis: "non", raison: "" }]);
    assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "oui" }, { n: 1, avis: "oui" }] }, 1), [null]);
  });

  test("une réponse qui n'en est pas une : aucun avis, autant de cases que de marchés", () => {
    for (const brut of [null, "oui", {}, { avis: "oui" }, { avis: {} }]) assert.deepEqual(lirePertinences(brut, 2), [null, null]);
    assert.deepEqual(lirePertinences({ avis: [] }, 0), []);
  });

  test("une raison qui porterait une personne est vidée ; l'avis, lui, reste", () => {
    assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "oui", raison: "Demander à Mme Dupont, votre métier" }] }, 1), [{ avis: "oui", raison: "" }]);
    assert.equal(lirePertinences({ avis: [{ n: 1, avis: "oui", raison: `**Fenêtres** ${"très ".repeat(80)}` }] }, 1)[0]!.raison.length <= 161, true);
  });

  test("⚠️  une raison qui SUPPOSE est retirée — l'avis reste : le vrai modèle inventait ce que le marché « pourrait » demander", () => {
    // Relevées le 13/10/2026 dans un vrai espace, avec la phrase d'un vrai métier.
    for (const raison of [
      "Gestion licences Office 365, développement logiciel possible pour outils métiers",
      "Télétransmission sécurisée, peut inclure développement logiciel partiel",
      "Conseils informatiques, développement logiciel possible pour outils internes",
      "Maintenance, association éventuelle avec un infogérant",
      "Site internet, pourrait concerner votre métier",
      "Formations, potentiellement votre métier",
      "Hébergement, peut-être votre métier",
    ]) {
      assert.equal(raisonQuiSuppose(raison), true, raison);
      assert.deepEqual(lirePertinences({ avis: [{ n: 1, avis: "peut-etre", raison }] }, 1), [{ avis: "peut-etre", raison: "" }], raison);
    }
    // Ce qui dit ce qui est écrit reste.
    for (const raison of [
      "Site internet de votre métier, hébergement non",
      "Maintenance parc informatique, hors développement logiciel sur mesure",
      "Fenêtres, votre métier",
      "Impossibilité de sous-traiter, hors de votre métier",
      "Compossible avec votre métier",
    ]) {
      assert.equal(raisonQuiSuppose(raison), false, raison);
    }
  });

  test("la consigne interdit de supposer, et dit quoi écrire pour un « à regarder »", () => {
    assert.match(CONSIGNE_DE_LA_PERTINENCE, /Pour "peut-etre", la raison nomme la partie qui est son métier et celle qui ne l'est pas/);
    assert.match(CONSIGNE_DE_LA_PERTINENCE, /Tu ne dis JAMAIS ce qu'un marché « pourrait » contenir/);
  });

  test("l'ordre que l'avis donne à la liste : son métier d'abord, ce qui ne l'est pas à la fin, le reste au milieu", () => {
    assert.deepEqual([rangDeLAvis({ avis: "oui", raison: "" }), rangDeLAvis({ avis: "peut-etre", raison: "" }), rangDeLAvis(null), rangDeLAvis(undefined), rangDeLAvis({ avis: "non", raison: "" })], [0, 1, 1, 1, 2]);
  });
});

describe("l'empreinte du métier : il change, on rejuge", () => {
  test("la même pour le même métier — aux blancs, à la casse et à l'ordre des cases près", () => {
    const e = empreinteDuMetier(METIER);
    assert.match(e, /^[0-9a-f]{8}$/);
    assert.equal(empreinteDuMetier({ phrase: "  MENUISERIE :  fabrication et pose de fenêtres. Pas de gros œuvre. ", metiers: ["bois", "Menuiserie"] }), e);
  });

  test("⚠️  sa recette ne change pas par mégarde : la changer fait rejuger TOUS les marchés de TOUTES les entreprises", () => {
    // Ces deux valeurs ne bougent que si l'on change, exprès, la consigne de pertinence (son numéro entre dans l'empreinte) ou la recette.
    // Changées le 13/10/2026 avec la consigne (version 2 : une raison ne suppose plus) : tout a été rejugé, c'était voulu.
    assert.equal(VERSION_DE_PERTINENCE, 2);
    assert.equal(empreinteDuMetier(METIER), "e5c728d9");
    assert.equal(empreinteDuMetier({ phrase: "", metiers: [] }), "77539c55");
  });

  test("une autre dès que la phrase ou les cases changent", () => {
    const e = empreinteDuMetier(METIER);
    assert.notEqual(empreinteDuMetier({ ...METIER, phrase: "Menuiserie : fabrication et pose de fenêtres." }), e);
    assert.notEqual(empreinteDuMetier({ ...METIER, metiers: ["Menuiserie"] }), e);
    assert.notEqual(empreinteDuMetier({ phrase: "", metiers: [] }), e);
    // La phrase et les cases ne se confondent pas : « a | b » n'est pas « a b | ».
    assert.notEqual(empreinteDuMetier({ phrase: "bois", metiers: [] }), empreinteDuMetier({ phrase: "", metiers: ["bois"] }));
  });
});

/* ───────────────────────────── La passe ───────────────────────────── */

const FAITS: FaitsDuMarche = { montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false };
const ficheDe = (id: string): FicheDeMarche => ({ titre: `Titre de ${id}`, enClair: `La commune achète ce que dit ${id}.`, pourQui: "Pour un menuisier", faits: FAITS });
class Refus extends Error {
  readonly transitoire: boolean;
  constructor(transitoire: boolean) {
    super("refus");
    this.transitoire = transitoire;
  }
}

interface Reglage {
  fiches?: Record<string, FicheConnue>;
  pertinences?: Record<string, AvisConnu>;
  /** Avis que le BOAMP ne rend plus. */
  introuvables?: string[];
  boampMuet?: string[];
  /** Le modèle rend une réponse qu'on ne peut pas garder. */
  refuses?: string[];
  /** Le modèle est saturé : c'est passager. */
  satures?: string[];
  /** Un défaut du code : une erreur qui ne dit rien d'elle. */
  casses?: string[];
  /** La base refuse les TEXTES de ces fiches (son second verrou) ; les faits seuls passent. */
  baseRefuse?: string[];
  /** La base ne répond pas pour ces avis, quoi qu'on lui écrive. */
  baseMuette?: string[];
  /** La base ne garde aucun avis « votre métier ? ». */
  avisNonGardes?: boolean;
  /** La base ne rend pas les avis déjà gardés. */
  avisIllisibles?: boolean;
  juge?: (n: number) => (Pertinence | null)[] | Error;
}

/** Un atelier de papier : il note chaque geste et rend ce qu'on lui a dit de rendre. Sa « base » compte les essais comme la vraie. */
function atelierDePapier(reglage: Reglage = {}) {
  const fiches = new Map(Object.entries(reglage.fiches ?? {}));
  const pertinences = new Map(Object.entries(reglage.pertinences ?? {}));
  const journal: string[] = [];
  let enCours = 0;
  let pic = 0;
  const atelier: AtelierDeLAssistant = {
    lireLAvis: async (id) => {
      journal.push(`lire ${id}`);
      if (reglage.boampMuet?.includes(id)) throw new Error("BOAMP muet");
      return reglage.introuvables?.includes(id) ? null : { annonce: annonce(id), corps: { MAPA: { initial: { duree: { nbMois: "12" } } } } };
    },
    fichesGardees: async () => new Map(fiches),
    ecrireLaFiche: async ({ annonce: a }) => {
      enCours += 1;
      pic = Math.max(pic, enCours);
      await new Promise((resolve) => setTimeout(resolve, 2));
      enCours -= 1;
      journal.push(`écrire ${a.id}`);
      if (reglage.refuses?.includes(a.id)) throw new Refus(false);
      if (reglage.satures?.includes(a.id)) throw new Refus(true);
      if (reglage.casses?.includes(a.id)) throw new TypeError("un défaut du code");
      return ficheDe(a.id);
    },
    garderLaFiche: async (id, fiche, version, echeance) => {
      if (reglage.baseMuette?.includes(id)) throw new Error("la base ne répond pas");
      if (fiche.titre && reglage.baseRefuse?.includes(id)) throw new Error("marches_fiches_sans_personne");
      journal.push(`garder ${id} v${version} ${fiche.titre ? "écrite" : "vide"} ${echeance}`);
      fiches.set(id, { fiche, version, essais: (fiches.get(id)?.version === version ? fiches.get(id)!.essais : 0) + 1 });
    },
    pertinencesGardees: async () => {
      if (reglage.avisIllisibles) throw new Error("la base ne répond pas");
      return new Map(pertinences);
    },
    juger: async (_metier, marches) => {
      journal.push(`juger ${marches.map((m) => m.titre.replace("Titre de ", "")).join(",")}`);
      const rendu = reglage.juge ? reglage.juge(marches.length) : marches.map(() => ({ avis: "oui" as const, raison: "votre métier" }));
      if (rendu instanceof Error) throw rendu;
      return rendu;
    },
    garderLesPertinences: async (empreinte, avis) => {
      if (reglage.avisNonGardes) throw new Error("la base ne répond pas");
      journal.push(`avis ${empreinte === empreinteDuMetier(METIER) ? "du métier" : empreinte} : ${avis.map((a) => `${a.annonce}=${a.pertinence?.avis ?? "aucun"}`).join(",")}`);
      for (const a of avis) {
        const avant = pertinences.get(a.annonce);
        const encoreSansAvis = Boolean(avant && avant.empreinte === empreinte && !avant.pertinence && !a.pertinence);
        pertinences.set(a.annonce, { pertinence: a.pertinence, empreinte, essais: encoreSansAvis ? avant!.essais + 1 : 1 });
      }
    },
  };
  return { atelier, journal, fiches, pertinences, pic: () => pic };
}

const ecrite = (id: string, suite: Partial<FicheConnue> = {}): FicheConnue => ({ fiche: ficheDe(id), version: VERSION_DE_FICHE, essais: 1, ...suite });
const vide = (essais: number, version = VERSION_DE_FICHE): FicheConnue => ({ fiche: { titre: "", enClair: "", pourQui: "", faits: FAITS }, version, essais });
const E = empreinteDuMetier(METIER);
const rendu = (avis: Pertinence["avis"], suite: Partial<AvisConnu> = {}): AvisConnu => ({ pertinence: { avis, raison: "" }, empreinte: E, essais: 1, ...suite });
const sansAvis = (essais: number, empreinte = E): AvisConnu => ({ pertinence: null, empreinte, essais });
const RIEN = { ecrites: 0, refusees: 0, enAttente: 0, juges: 0, sansAvis: 0, erreurs: 0 };
const OUI = { avis: "oui" as const, raison: "" };

describe("quelle fiche est à écrire, quel marché est à juger", () => {
  test("à écrire : jamais écrite, écrite par une ancienne consigne, ou refusée une seule fois", () => {
    assert.equal(aEcrire(undefined), true);
    assert.equal(aEcrire(ecrite("26-1", { version: VERSION_DE_FICHE + 1 })), true);
    assert.equal(aEcrire(vide(1)), true);
  });

  test("⚠️  pas une fiche écrite, ni une fiche refusée deux fois : on ne redemande pas sans fin", () => {
    assert.equal(ESSAIS_MAX, 2);
    assert.equal(aEcrire(ecrite("26-1")), false);
    assert.equal(aEcrire(vide(2)), false);
    assert.equal(aEcrire(vide(5)), false);
    // Refusée deux fois par une ANCIENNE consigne : la nouvelle a droit à ses essais.
    assert.equal(aEcrire(vide(2, VERSION_DE_FICHE + 1)), true);
  });

  test("à juger : jamais demandé, demandé pour un autre métier, ou resté sans avis une seule fois", () => {
    assert.equal(aJuger(undefined, E), true);
    assert.equal(aJuger(rendu("oui", { empreinte: "00000000" }), E), true);
    assert.equal(aJuger(sansAvis(1), E), true);
  });

  test("⚠️  pas un marché déjà jugé pour ce métier, ni un marché resté deux fois sans avis", () => {
    for (const avis of ["oui", "peut-etre", "non"] as const) assert.equal(aJuger(rendu(avis), E), false, avis);
    assert.equal(aJuger(sansAvis(2), E), false);
    assert.equal(aJuger(sansAvis(7), E), false);
    // Un avis rendu compte, quel que soit le nombre d'essais qu'il a fallu.
    assert.equal(aJuger(rendu("non", { essais: 2 }), E), false);
    // Resté deux fois sans avis pour un AUTRE métier : le nouveau a droit à ses essais.
    assert.equal(aJuger(sansAvis(2, "00000000"), E), true);
  });
});

describe("la passe de l'assistant pour une entreprise", () => {
  const A = ["26-1", "26-2", "26-3"].map((id) => annonce(id));
  const passe = (p: ReturnType<typeof atelierDePapier>, suite: { annonces?: readonly Annonce[]; metier?: MetierDeLEntreprise; budget?: number } = {}) =>
    preparerPourLEspace({ annonces: suite.annonces ?? A, metier: suite.metier ?? METIER, budget: suite.budget ?? 10, atelier: p.atelier });

  test("elle écrit les fiches qui manquent, les garde avec la date limite de l'avis, puis juge", async () => {
    const p = atelierDePapier();
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 3, juges: 3 });
    assert.deepEqual(p.journal.filter((l) => l.startsWith("garder")).sort(), [`garder 26-1 v${VERSION_DE_FICHE} écrite 2026-11-06`, `garder 26-2 v${VERSION_DE_FICHE} écrite 2026-11-06`, `garder 26-3 v${VERSION_DE_FICHE} écrite 2026-11-06`]);
    assert.deepEqual(p.journal.slice(-2), ["juger 26-1,26-2,26-3", "avis du métier : 26-1=oui,26-2=oui,26-3=oui"]);
  });

  test("une fiche déjà écrite n'est pas redemandée ; un avis déjà rendu pour ce métier non plus", async () => {
    const p = atelierDePapier({ fiches: { "26-1": ecrite("26-1"), "26-2": ecrite("26-2") }, pertinences: { "26-1": rendu("non") } });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 1, juges: 2 });
    assert.deepEqual(p.journal, ["lire 26-3", "écrire 26-3", `garder 26-3 v${VERSION_DE_FICHE} écrite 2026-11-06`, "juger 26-2,26-3", "avis du métier : 26-2=oui,26-3=oui"]);
    assert.equal(p.pertinences.get("26-1")?.pertinence?.avis, "non", "l'avis déjà rendu n'est pas réécrit");
  });

  test("tout est écrit et jugé : la passe ne demande RIEN au modèle", async () => {
    const p = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), pertinences: Object.fromEntries(A.map((a) => [a.id, rendu("oui")])) });
    assert.deepEqual(await passe(p), RIEN);
    assert.deepEqual(p.journal, []);
  });

  test("⚠️  le budget est tenu : ce qui dépasse attend la passe suivante", async () => {
    const p = atelierDePapier();
    const bilan = await passe(p, { budget: 2 });
    assert.deepEqual([bilan.ecrites, bilan.enAttente], [2, 1]);
    assert.equal(p.journal.filter((l) => l.startsWith("écrire")).length, 2);
    // Seules les fiches écrites sont jugées.
    assert.match(p.journal.find((l) => l.startsWith("juger"))!, /^juger 26-1,26-2$/);
  });

  test("un budget nul, négatif ou à virgule : rien n'est demandé, tout attend", async () => {
    for (const budget of [0, -1, -3, 0.9, Number.NaN]) {
      const p = atelierDePapier();
      const bilan = await passe(p, { budget });
      assert.deepEqual([bilan.ecrites, bilan.enAttente, bilan.juges], [0, 3, 0], String(budget));
      assert.deepEqual(p.journal, []);
    }
  });

  test("une réponse REFUSÉE compte un essai : les faits lus par le code sont gardés, sans texte — et pas d'avis sans fiche", async () => {
    const p = atelierDePapier({ refuses: ["26-2"] });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 2, refusees: 1, juges: 2 });
    assert.ok(p.journal.includes(`garder 26-2 v${VERSION_DE_FICHE} vide 2026-11-06`));
    assert.deepEqual(p.fiches.get("26-2")?.fiche, { titre: "", enClair: "", pourQui: "", faits: { ...FAITS, duree: "12 mois" } });
    assert.match(p.journal.find((l) => l.startsWith("juger"))!, /^juger 26-1,26-3$/);
  });

  test("⚠️  une fiche restée sans texte n'est jamais jugée : il n'y a rien à juger — ni celle d'avant, ni celle de cette passe", async () => {
    // « 26-2 » a été refusée deux fois lors de passes précédentes ; « 26-3 » l'est dans celle-ci.
    const p = atelierDePapier({ fiches: { "26-1": ecrite("26-1"), "26-2": vide(2) }, refuses: ["26-3"] });
    assert.deepEqual(await passe(p), { ...RIEN, refusees: 1, juges: 1 });
    assert.deepEqual(p.journal.filter((l) => l.startsWith("juger")), ["juger 26-1"]);
    assert.deepEqual([...p.pertinences.keys()], ["26-1"]);
  });

  test("refusée deux fois, elle n'est plus demandée", async () => {
    const p = atelierDePapier({ refuses: ["26-2"] });
    await passe(p);
    await passe(p);
    assert.equal(p.fiches.get("26-2")?.essais, 2);
    const avant = p.journal.length;
    assert.deepEqual(await passe(p), RIEN);
    assert.deepEqual(p.journal.slice(avant), [], "la troisième passe ne demande plus rien");
    assert.equal(p.journal.filter((l) => l === "écrire 26-2").length, 2);
  });

  test("un modèle SATURÉ ne compte pas pour un essai : rien n'est gardé, tout sera redemandé", async () => {
    const p = atelierDePapier({ satures: ["26-1"] });
    const bilan = await passe(p);
    assert.deepEqual([bilan.ecrites, bilan.refusees, bilan.erreurs], [2, 0, 1]);
    assert.equal(p.fiches.has("26-1"), false);
    assert.ok(!p.journal.some((l) => l.startsWith("garder 26-1")));
    // Passe après passe, tant que le modèle est saturé : toujours redemandée, jamais comptée.
    await passe(p);
    await passe(p);
    assert.equal(p.journal.filter((l) => l === "écrire 26-1").length, 3);
    assert.equal(p.fiches.has("26-1"), false);
  });

  test("⚠️  une erreur qui ne dit rien d'elle (un défaut du code) compte un essai : elle se reproduirait à l'identique", async () => {
    const p = atelierDePapier({ casses: ["26-2"] });
    const bilan = await passe(p);
    assert.deepEqual([bilan.ecrites, bilan.refusees, bilan.erreurs], [2, 1, 0]);
    assert.equal(p.fiches.get("26-2")?.fiche.titre, "");
    await passe(p);
    const avant = p.journal.length;
    await passe(p);
    assert.deepEqual(p.journal.slice(avant), []);
    assert.equal(p.journal.filter((l) => l === "écrire 26-2").length, 2);
  });

  test("⚠️  la base refuse la fiche écrite (son second verrou) : les faits seuls sont gardés et l'essai est compté — pas de redemande sans fin", async () => {
    const p = atelierDePapier({ baseRefuse: ["26-2"] });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 2, refusees: 1, juges: 2 });
    assert.ok(p.journal.includes(`garder 26-2 v${VERSION_DE_FICHE} vide 2026-11-06`));
    assert.deepEqual(p.fiches.get("26-2"), { fiche: { titre: "", enClair: "", pourQui: "", faits: { ...FAITS, duree: "12 mois" } }, version: VERSION_DE_FICHE, essais: 1 });
    // Une fiche que la base n'a pas gardée n'est pas jugée.
    assert.match(p.journal.find((l) => l.startsWith("juger"))!, /^juger 26-1,26-3$/);
    await passe(p);
    const avant = p.journal.length;
    assert.deepEqual(await passe(p), RIEN);
    assert.deepEqual(p.journal.slice(avant), []);
    assert.equal(p.journal.filter((l) => l === "écrire 26-2").length, 2);
  });

  test("la base ne répond pas : rien n'est gardé, c'est une erreur, et tout sera redemandé", async () => {
    const p = atelierDePapier({ baseMuette: ["26-2"] });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 2, juges: 2, erreurs: 1 });
    assert.equal(p.fiches.has("26-2"), false);
    // Refusée par le modèle ET base muette : pas d'essai compté non plus.
    const q = atelierDePapier({ baseMuette: ["26-2"], refuses: ["26-2"] });
    assert.deepEqual(await passe(q), { ...RIEN, ecrites: 2, juges: 2, erreurs: 1 });
    assert.equal(q.fiches.has("26-2"), false);
  });

  test("le BOAMP muet sur un avis, un avis retiré : les autres sont écrits quand même", async () => {
    const p = atelierDePapier({ boampMuet: ["26-1"], introuvables: ["26-2"] });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 1, juges: 1, erreurs: 1 });
    assert.ok(p.journal.includes(`garder 26-3 v${VERSION_DE_FICHE} écrite 2026-11-06`));
    assert.ok(!p.journal.some((l) => l === "écrire 26-1" || l === "écrire 26-2"), "rien n'est demandé au modèle pour un avis qu'on n'a pas pu lire");
  });

  test("trois fiches à la fois, jamais plus", async () => {
    assert.equal(FICHES_A_LA_FOIS, 3);
    const p = atelierDePapier();
    await passe(p, { annonces: Array.from({ length: 8 }, (_, i) => annonce(`26-${i + 1}`)), metier: { phrase: "", metiers: [] } });
    assert.equal(p.pic(), 3);
  });

  test("un même avis donné deux fois (dans la liste ET suivi) n'est traité qu'une fois", async () => {
    const p = atelierDePapier();
    const bilan = await passe(p, { annonces: [...A, A[0], A[2]] });
    assert.equal(bilan.ecrites, 3);
    assert.equal(p.journal.filter((l) => l === "écrire 26-1").length, 1);
    assert.deepEqual(p.journal.at(-1), "avis du métier : 26-1=oui,26-2=oui,26-3=oui");
  });

  test("⚠️  pas de métier connu, pas d'avis : les fiches sont écrites, rien n'est jugé", async () => {
    const p = atelierDePapier();
    const bilan = await passe(p, { metier: { phrase: " ", metiers: [] } });
    assert.deepEqual([bilan.ecrites, bilan.juges], [3, 0]);
    assert.ok(!p.journal.some((l) => l.startsWith("juger")));
  });

  test("⚠️  le métier a changé : les avis d'avant sont rejugés", async () => {
    const p = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), pertinences: Object.fromEntries(A.map((a) => [a.id, rendu("oui", { empreinte: "00000000" })])), juge: (n) => Array.from({ length: n }, () => ({ avis: "non" as const, raison: "autre métier" })) });
    assert.equal((await passe(p)).juges, 3);
    assert.deepEqual([...p.pertinences.values()].map((v) => `${v.pertinence?.avis} ${v.empreinte === E}`), ["non true", "non true", "non true"]);
  });

  test("on juge la fiche, jamais l'avis : le titre, la phrase, le métier concerné et les mots-clés du BOAMP", async () => {
    let recu: readonly MarcheAJuger[] = [];
    const p = atelierDePapier({ fiches: { "26-1": ecrite("26-1") } });
    const juger = p.atelier.juger;
    p.atelier.juger = async (m, marches) => {
      recu = marches;
      return juger(m, marches);
    };
    await passe(p, { annonces: [A[0]], budget: 0 });
    assert.deepEqual(recu, [{ titre: "Titre de 26-1", enClair: "La commune achète ce que dit 26-1.", pourQui: "Pour un menuisier", motsCles: ["Logiciel"] }]);
  });

  const vingt = Array.from({ length: 20 }, (_, i) => annonce(`26-${i + 1}`));
  const vingtFiches = () => Object.fromEntries(vingt.map((a) => [a.id, ecrite(a.id)]));

  test("huit marchés par demande ; un marché que le modèle n'a pas jugé est gardé SANS avis", async () => {
    const p = atelierDePapier({ fiches: vingtFiches(), juge: (n) => Array.from({ length: n }, (_, k) => (k === 0 ? null : { avis: "peut-etre" as const, raison: "" })) });
    const bilan = await passe(p, { annonces: vingt, budget: 0 });
    assert.deepEqual(p.journal.filter((l) => l.startsWith("juger")).map((l) => l.split(",").length), [8, 8, 4]);
    assert.deepEqual(bilan, { ...RIEN, juges: 17, sansAvis: 3 });
    assert.deepEqual(p.pertinences.get("26-1"), sansAvis(1));
    assert.deepEqual(p.pertinences.get("26-9"), sansAvis(1));
    assert.equal(p.pertinences.get("26-2")?.pertinence?.avis, "peut-etre");
  });

  test("⚠️  resté sans avis, un marché est redemandé UNE fois — pas à chaque passe, pour toujours", async () => {
    const p = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), juge: (n) => (n === 3 ? [OUI, null, OUI] : [null]) });
    assert.deepEqual(await passe(p), { ...RIEN, juges: 2, sansAvis: 1 });
    // La deuxième passe ne redemande que lui.
    assert.deepEqual(await passe(p), { ...RIEN, sansAvis: 1 });
    assert.deepEqual(p.journal.filter((l) => l.startsWith("juger")), ["juger 26-1,26-2,26-3", "juger 26-2"]);
    assert.deepEqual(p.pertinences.get("26-2"), sansAvis(2));
    // La troisième ne demande plus rien.
    const avant = p.journal.length;
    assert.deepEqual(await passe(p), RIEN);
    assert.deepEqual(p.journal.slice(avant), []);
  });

  test("un avis enfin rendu au second essai est gardé, et le compte repart", async () => {
    const p = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), juge: (n) => (n === 3 ? [OUI, null, OUI] : [{ avis: "non" as const, raison: "" }]) });
    await passe(p);
    assert.deepEqual(await passe(p), { ...RIEN, juges: 1 });
    assert.deepEqual(p.pertinences.get("26-2"), rendu("non"));
  });

  test("le métier change : un marché resté deux fois sans avis est redemandé pour le nouveau métier", async () => {
    const p = atelierDePapier({ fiches: { "26-1": ecrite("26-1") }, pertinences: { "26-1": sansAvis(2, "00000000") } });
    assert.deepEqual(await passe(p, { annonces: [A[0]] }), { ...RIEN, juges: 1 });
    assert.deepEqual(p.pertinences.get("26-1"), { pertinence: { avis: "oui", raison: "votre métier" }, empreinte: E, essais: 1 });
  });

  test("un paquet que le modèle SATURÉ n'a pas jugé n'empêche pas les suivants, et ne compte pas pour un essai", async () => {
    let appels = 0;
    const p = atelierDePapier({ fiches: vingtFiches(), juge: (n) => ((appels += 1) === 1 ? new Refus(true) : Array.from({ length: n }, () => OUI)) });
    assert.deepEqual(await passe(p, { annonces: vingt, budget: 0 }), { ...RIEN, juges: 12, erreurs: 1 });
    assert.equal(p.pertinences.has("26-1"), false, "rien n'est gardé : le paquet repartira tel quel");
    assert.equal(p.pertinences.size, 12);
  });

  test("⚠️  une demande REFUSÉE — elle le serait à l'identique : le paquet entier compte un essai, et les suivants sont tentés", async () => {
    for (const refus of [new Refus(false), new TypeError("un défaut du code")]) {
      let appels = 0;
      const p = atelierDePapier({ fiches: vingtFiches(), juge: (n) => ((appels += 1) === 1 ? refus : Array.from({ length: n }, () => OUI)) });
      assert.deepEqual(await passe(p, { annonces: vingt, budget: 0 }), { ...RIEN, juges: 12, sansAvis: 8 }, refus.name);
      assert.deepEqual(p.pertinences.get("26-1"), sansAvis(1));
      assert.deepEqual(p.pertinences.get("26-8"), sansAvis(1));
      assert.equal(p.pertinences.get("26-9")?.pertinence?.avis, "oui");
    }
  });

  test("le modèle rend moins d'avis que de marchés, ou davantage : chacun le sien, le surplus est ignoré", async () => {
    const court = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), juge: () => [OUI] });
    assert.deepEqual(await passe(court), { ...RIEN, juges: 1, sansAvis: 2 });
    const long = atelierDePapier({ fiches: Object.fromEntries(A.map((a) => [a.id, ecrite(a.id)])), juge: () => [OUI, OUI, OUI, OUI, OUI] });
    assert.deepEqual(await passe(long), { ...RIEN, juges: 3 });
    assert.equal(long.pertinences.size, 3);
  });

  test("la base ne garde pas les avis : c'est une erreur, et rien n'est compté comme jugé", async () => {
    const p = atelierDePapier({ fiches: vingtFiches(), avisNonGardes: true });
    assert.deepEqual(await passe(p, { annonces: vingt, budget: 0 }), { ...RIEN, erreurs: 3 });
    assert.equal(p.pertinences.size, 0);
  });

  test("la base ne rend pas les avis déjà gardés : les fiches sont écrites, rien n'est jugé à l'aveugle, et la passe ne tombe pas", async () => {
    const p = atelierDePapier({ avisIllisibles: true });
    assert.deepEqual(await passe(p), { ...RIEN, ecrites: 3, erreurs: 1 });
    assert.ok(!p.journal.some((l) => l.startsWith("juger")), "juger sans savoir ce qui l'est déjà redemanderait tout");
  });

  test("aucun marché : aucun geste", async () => {
    const p = atelierDePapier();
    assert.deepEqual(await passe(p, { annonces: [] }), RIEN);
    assert.deepEqual(p.journal, []);
  });
});

describe("ce que l'assistant a déjà écrit, pour la liste — sans rien demander au modèle", () => {
  const avis = (a: Pertinence["avis"], empreinte = E): AvisConnu => ({ pertinence: { avis: a, raison: "pourquoi" }, empreinte, essais: 1 });

  test("la fiche et l'avis de chaque marché, et ce qui reste à écrire", () => {
    const { parAvis, manquants } = ceQuiEstDit(["26-1", "26-2", "26-3"], new Map([["26-1", ecrite("26-1")], ["26-2", ecrite("26-2")]]), new Map([["26-1", avis("oui")]]), METIER);
    assert.deepEqual(parAvis.get("26-1"), { fiche: ficheDe("26-1"), pertinence: { avis: "oui", raison: "pourquoi" } });
    assert.deepEqual(parAvis.get("26-2"), { fiche: ficheDe("26-2"), pertinence: null });
    assert.deepEqual(parAvis.get("26-3"), { fiche: null, pertinence: null });
    // 26-2 attend son avis, 26-3 sa fiche.
    assert.equal(manquants, 2);
  });

  test("⚠️  une fiche d'une ancienne consigne ne se montre pas : elle sera réécrite", () => {
    const { parAvis, manquants } = ceQuiEstDit(["26-1"], new Map([["26-1", ecrite("26-1", { version: VERSION_DE_FICHE + 1 })]]), new Map([["26-1", avis("oui")]]), METIER);
    assert.deepEqual(parAvis.get("26-1"), { fiche: null, pertinence: null });
    assert.equal(manquants, 1);
  });

  test("⚠️  un avis rendu pour un autre métier ne se montre pas", () => {
    const { parAvis, manquants } = ceQuiEstDit(["26-1"], new Map([["26-1", ecrite("26-1")]]), new Map([["26-1", avis("oui", "00000000")]]), METIER);
    assert.equal(parAvis.get("26-1")?.pertinence, null);
    assert.equal(manquants, 1);
  });

  test("une fiche refusée deux fois se montre avec ses faits, sans texte, et n'est plus « manquante »", () => {
    const { parAvis, manquants } = ceQuiEstDit(["26-1", "26-2"], new Map([["26-1", vide(2)], ["26-2", vide(1)]]), new Map([["26-1", avis("oui")]]), METIER);
    assert.equal(parAvis.get("26-1")?.fiche?.titre, "");
    // Un avis sans fiche lisible ne se montre pas : il jugeait un texte qu'on n'a plus.
    assert.equal(parAvis.get("26-1")?.pertinence, null);
    assert.equal(manquants, 1, "seule la fiche refusée une fois est encore à écrire");
  });

  test("⚠️  un marché resté sans avis : une fois, l'écran l'attend encore ; deux fois, il n'attend plus rien — et ne montre pas d'avis", () => {
    const fiches = new Map([["26-1", ecrite("26-1")], ["26-2", ecrite("26-2")]]);
    const { parAvis, manquants } = ceQuiEstDit(["26-1", "26-2"], fiches, new Map([["26-1", sansAvis(1)], ["26-2", sansAvis(2)]]), METIER);
    assert.deepEqual([parAvis.get("26-1")?.pertinence, parAvis.get("26-2")?.pertinence], [null, null]);
    assert.equal(manquants, 1);
    // Resté deux fois sans avis pour un AUTRE métier : de nouveau attendu.
    assert.equal(ceQuiEstDit(["26-2"], fiches, new Map([["26-2", sansAvis(2, "00000000")]]), METIER).manquants, 1);
  });

  test("sans métier connu, rien n'est « à juger » : tout écrit, rien ne manque", () => {
    assert.equal(ceQuiEstDit(["26-1"], new Map([["26-1", ecrite("26-1")]]), new Map(), { phrase: "", metiers: [] }).manquants, 0);
    assert.equal(ceQuiEstDit(["26-1"], new Map([["26-1", ecrite("26-1")]]), new Map(), METIER).manquants, 1);
  });

  test("un marché donné deux fois n'est compté qu'une", () => {
    assert.equal(ceQuiEstDit(["26-1", "26-1"], new Map(), new Map(), METIER).manquants, 1);
  });
});

/* ───────────────────────────── Les deux appels au modèle ───────────────────────────── */

// Un avis national inventé dont le contact est une PERSONNE, redite — avec son adresse et son téléphone — dans la
// description : ce que 3 avis réels sur 300 font.
const CORPS_AVEC_CONTACT = {
  FNSimple: {
    organisme: { nomOfficiel: "Commune d'Essai", codeIdentificationNational: "21140000000019", ville: "Port-Inventé", cp: "14000" },
    initial: {
      communication: { identifiantInterne: "2026-SERV-22", nomContact: "Mme Camille Durand", adresseMailContact: "camille.durand@mairie-essai.example", telContact: "02 61 91 00 22" },
      procedure: { criteresAttrib: "Prix 60 %, valeur technique 40 %" },
      natureMarche: {
        intitule: "Entretien des espaces verts",
        description: "Tonte, taille et désherbage de 17 parcs communaux. Renseignements auprès de Mme Camille Durand (camille.durand@mairie-essai.example, 02 61 91 00 22).",
        natureMarche: { services: "" },
        dureeMois: "48",
      },
    },
  },
};

describe("les deux appels au modèle, contre un faux fournisseur — rien ne sort de la machine", () => {
  type Envoi = { model: string; temperature: number; response_format?: { type: string }; messages: { role: string; content: string }[] };
  const fetchDOrigine = globalThis.fetch;
  const cleDOrigine = process.env.MISTRAL_API_KEY;
  const ESPACE = "00000000-0000-4000-8000-000000000001";
  const AVIS = { annonce: annonce("26-100", "Entretien des espaces verts"), corps: CORPS_AVEC_CONTACT, tenantId: ESPACE };
  const BONNE = { titre: "Entretien des parcs de la commune", enClair: "La commune fait tondre, tailler et désherber ses 17 parcs.", pourQui: "Pour un paysagiste." };

  let envois: Envoi[];
  let repondre: (envoi: Envoi) => Response;
  /** Ce que le fournisseur rend : le contenu de la réponse du modèle (200), ou un refus (tout autre statut). */
  const reponse = (contenu: unknown, statut = 200): Response =>
    new Response(
      JSON.stringify(statut === 200 ? { choices: [{ message: { content: typeof contenu === "string" ? contenu : JSON.stringify(contenu) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } } : { message: "refus du fournisseur" }),
      { status: statut, headers: { "content-type": "application/json" } },
    );

  beforeEach(() => {
    envois = [];
    repondre = () => reponse(BONNE);
    // Une clé qui n'ouvre rien : le point de sortie refuse de partir sans clé, et aucun appel ne part vraiment.
    process.env.MISTRAL_API_KEY = "cle-d-essai-qui-n-ouvre-rien";
    globalThis.fetch = (async (adresse: string | URL | Request, init?: RequestInit) => {
      // Le seul appel permis : le point de sortie vers le modèle.
      assert.equal(String(adresse), "https://api.mistral.ai/v1/chat/completions");
      const envoi = JSON.parse(String(init?.body)) as Envoi;
      envois.push(envoi);
      return repondre(envoi);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
    if (cleDOrigine === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = cleDOrigine;
  });

  const refusee = (motif: RegExp) => (err: unknown) => err instanceof FicheImpossible && err.transitoire === false && motif.test(err.message);
  const passagere = (err: unknown) => err instanceof FicheImpossible && err.transitoire === true;

  test("ce qui part : la consigne, puis ce que le code a lu — sans le nom du contact ; l'adresse et le téléphone masqués", async () => {
    await ecrireLaFiche(AVIS);
    assert.equal(envois.length, 1);
    const [envoi] = envois;
    assert.equal(envoi.temperature, 0);
    assert.deepEqual(envoi.response_format, { type: "json_object" });
    assert.deepEqual(envoi.messages.map((m) => m.role), ["system", "user"]);
    assert.equal(envoi.messages[0].content, CONSIGNE_DE_LA_FICHE);
    const parti = envoi.messages[1].content;
    assert.match(parti, /^Objet : Entretien des espaces verts\nAcheteur : Commune d'Essai\nType de marché : Services\n/);
    assert.match(parti, /Renseignements auprès de le contact de l'acheteur \(__PII_EMAIL_1__, __PII_PHONE_2__\)\.$/);
    for (const interdit of ["Camille", "Durand", "@", "02 61 91", "mairie-essai.example"]) assert.ok(!parti.includes(interdit), interdit);
  });

  test("la fiche rendue : les mots du modèle relus, les faits lus par le CODE", async () => {
    assert.deepEqual(await ecrireLaFiche(AVIS), {
      titre: "Entretien des parcs de la commune",
      enClair: "La commune fait tondre, tailler et désherber ses 17 parcs.",
      pourQui: "Pour un paysagiste",
      faits: { montant: "", duree: "48 mois", lots: 0, jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" }, visite: false },
    });
  });

  test("le modèle peut enrober sa réponse : le JSON en est extrait", async () => {
    repondre = () => reponse(`Voici la fiche :\n\`\`\`json\n${JSON.stringify(BONNE)}\n\`\`\``);
    assert.equal((await ecrireLaFiche(AVIS)).titre, "Entretien des parcs de la commune");
  });

  test("⚠️  REFUSÉE — cela compte un essai : illisible, une personne, un chiffre que l'avis n'écrit pas", async () => {
    for (const [contenu, motif] of [
      ["je ne sais pas", /pas une fiche lisible/],
      [{ titre: "Entretien des parcs", enClair: "" }, /pas une fiche lisible/],
      [{ ...BONNE, enClair: "La commune fait entretenir ses parcs ; voir Mme Durand pour le dossier." }, /pas une fiche lisible/],
      [{ ...BONNE, enClair: "La commune fait entretenir ses parcs, tarif @ la tonte." }, /pas une fiche lisible/],
      [{ ...BONNE, enClair: "La commune fait entretenir ses 17 parcs pour 240 000 euros." }, /chiffre que l'avis n'écrit pas/],
    ] as const) {
      repondre = () => reponse(contenu);
      await assert.rejects(() => ecrireLaFiche(AVIS), refusee(motif), JSON.stringify(contenu));
    }
  });

  test("⚠️  le jeton de masquage revenu n'est PAS rétabli en adresse : la réponse est refusée telle qu'elle revient", async () => {
    repondre = () => reponse({ ...BONNE, enClair: "La commune fait entretenir ses parcs, écrire à __PII_EMAIL_1__ pour le dossier." });
    await assert.rejects(() => ecrireLaFiche(AVIS), refusee(/pas une fiche lisible/));
    // Dans le métier concerné, il le vide — et la fiche gardée ne porte ni le jeton ni l'adresse.
    repondre = () => reponse({ ...BONNE, pourQui: "Pour un paysagiste, voir __PII_EMAIL_1__" });
    const fiche = await ecrireLaFiche(AVIS);
    assert.equal(fiche.pourQui, "");
    assert.ok(!JSON.stringify(fiche).includes("camille") && !JSON.stringify(fiche).includes("__PII_"));
  });

  test("⚠️  PASSAGER — rien n'est compté : le fournisseur saturé, en panne, la clé refusée, un corps illisible, le réseau, la clé absente", async () => {
    for (const statut of [429, 500, 503, 401, 403]) {
      repondre = () => reponse(null, statut);
      await assert.rejects(() => ecrireLaFiche(AVIS), passagere, `HTTP ${statut}`);
    }
    repondre = () => new Response("<html>passerelle en panne</html>", { status: 200 });
    await assert.rejects(() => ecrireLaFiche(AVIS), passagere, "corps illisible");
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await assert.rejects(() => ecrireLaFiche(AVIS), passagere, "réseau");
    delete process.env.MISTRAL_API_KEY;
    await assert.rejects(() => ecrireLaFiche(AVIS), passagere, "clé absente");
  });

  test("« votre métier ? » : la consigne, le métier puis les fiches numérotées ; les avis reviennent dans l'ordre des marchés", async () => {
    repondre = () => reponse({ avis: [{ n: 2, avis: "non", raison: "Charpente, hors de votre métier" }, { n: 1, avis: "oui", raison: "Fenêtres, votre métier" }] });
    const trois = [marche(1), marche(2), marche(3)];
    assert.deepEqual(await jugerLesMarches({ metier: METIER, marches: trois, tenantId: ESPACE }), [{ avis: "oui", raison: "Fenêtres, votre métier" }, { avis: "non", raison: "Charpente, hors de votre métier" }, null]);
    assert.equal(envois.length, 1);
    assert.equal(envois[0].temperature, 0);
    assert.deepEqual(envois[0].response_format, { type: "json_object" });
    assert.deepEqual(envois[0].messages, [{ role: "system", content: CONSIGNE_DE_LA_PERTINENCE }, { role: "user", content: demandeDePertinence(METIER, trois) }]);
  });

  test("huit marchés au plus par demande : le surplus n'est pas envoyé et reste sans avis ; aucun marché, aucun appel", async () => {
    repondre = () => reponse({ avis: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, avis: "oui", raison: "" })) });
    const rendus = await jugerLesMarches({ metier: METIER, marches: Array.from({ length: 10 }, (_, i) => marche(i + 1)), tenantId: ESPACE });
    assert.deepEqual(rendus.map((r) => r?.avis ?? null), ["oui", "oui", "oui", "oui", "oui", "oui", "oui", "oui", null, null]);
    assert.ok(envois[0].messages[1].content.includes("8. Marché 8") && !envois[0].messages[1].content.includes("9. Marché 9"));
    envois = [];
    assert.deepEqual(await jugerLesMarches({ metier: METIER, marches: [], tenantId: ESPACE }), []);
    assert.equal(envois.length, 0);
  });

  test("une réponse illisible : aucun avis, sans erreur — la passe les gardera « sans avis » ; le fournisseur saturé : passager", async () => {
    repondre = () => reponse("désolé, je ne peux pas");
    assert.deepEqual(await jugerLesMarches({ metier: METIER, marches: [marche(1), marche(2)], tenantId: ESPACE }), [null, null]);
    repondre = () => reponse(null, 503);
    await assert.rejects(() => jugerLesMarches({ metier: METIER, marches: [marche(1)], tenantId: ESPACE }), passagere);
  });

  test("⚠️  une garde borne chaque appel : un appel qui ne finit pas ne tient pas le verrou des passes", async () => {
    const debut = Date.now();
    await assert.rejects(() => avecGarde(new Promise(() => {}), 30), passagere);
    assert.ok(Date.now() - debut < 2_000);
    // Un appel qui finit rend sa valeur, ou son erreur — telle quelle.
    assert.equal(await avecGarde(Promise.resolve("fini"), 60_000), "fini");
    await assert.rejects(() => avecGarde(Promise.reject(new Error("panne")), 60_000), /^Error: panne$/);
    const ia = sansCommentaires(source("src/lib/marches/fiche-ia.ts"));
    assert.match(ia, /const GARDE_MS = DELAI_MS \+ 20_000;/);
    assert.match(ia, /await avecGarde\(\s+callLlm\(\{[\s\S]+?\}\),\s+GARDE_MS,\s+\);/);
    assert.match(ia, /\.finally\(\(\) => clearTimeout\(minuterie\)\)/);
  });
});

/* ───────────────────────────── Le branchement ───────────────────────────── */

describe("le branchement de l'assistant", () => {
  const ia = sansCommentaires(source("src/lib/marches/fiche-ia.ts"));
  const service = sansCommentaires(source("src/lib/marches/assistant/service.ts"));
  const depot = sansCommentaires(source("src/lib/marches/fiches-depot.ts"));
  const liste = sansCommentaires(source("src/app/api/crm/marches/route.ts"));
  const dossier = sansCommentaires(source("src/app/api/crm/marches/avis/[id]/route.ts"));

  test("⚠️  la réponse du modèle n'est PAS démasquée : une adresse masquée ne revient pas dans une fiche gardée", () => {
    assert.doesNotMatch(ia, /unmask/);
    dansLOrdre(ia, "rendu = resultat.maskedContent;", "return extraireJson(rendu);");
    assert.match(sansCommentaires(source("src/lib/marches/fiche.ts")), /const TRACE_DE_PERSONNE = \/__PII_\|@\|/);
  });

  test("⚠️  le code refuse au moins tout ce que la base refuse : sinon la même fiche serait redemandée sans fin", () => {
    // Le second verrou de la base (migration 079) : une arobase, un jeton de masquage. Ce que le code lit de ces textes est vide ou nul.
    for (const interdit of ["@", "__PII_"]) {
      assert.equal(porteUnePersonne(`un texte ${interdit} quelconque`), true, interdit);
      assert.equal(lireFiche({ titre: `Entretien ${interdit} des parcs`, enClair: "La commune fait entretenir ses dix-sept parcs." }), null, interdit);
      assert.equal(lireFiche({ titre: "Entretien des parcs", enClair: `La commune fait entretenir ${interdit} ses parcs.` }), null, interdit);
      assert.equal(lireFiche({ titre: "Entretien des parcs", enClair: "La commune fait entretenir ses dix-sept parcs.", pourQui: `Pour ${interdit} un paysagiste` })?.pourQui, "", interdit);
      assert.equal(lirePertinences({ avis: [{ n: 1, avis: "oui", raison: `votre métier ${interdit}` }] }, 1)[0]?.raison, "", interdit);
    }
    assert.match(source("migrations/079_marches_assistant.up.sql"), /!~ '@\|__PII_'\)/);
  });

  test("le même niveau de modèle que le résumé, une sortie en JSON, aucune personne à qui l'imputer", () => {
    assert.match(ia, /const NIVEAU = "moyen" as const;/);
    assert.match(sansCommentaires(source("src/lib/marches/resume.ts")), /const NIVEAU = "moyen" as const;/);
    assert.match(ia, /niveau: NIVEAU,/);
    assert.match(ia, /json: true,/);
    assert.match(ia, /temperature: 0,/);
    assert.match(ia, /userId: null,/);
    assert.match(ia, /tenantId: params\.tenantId,/);
  });

  test("le contact de l'avis ne part pas ; la fiche est relue PUIS confrontée à ce qui est parti", () => {
    dansLOrdre(ia, "const dossier = lireDossier(params.corps);", "const demande = sansLeContact(demandeDeLaFiche(params.annonce, dossier), dossier.contact);", "const lue = lireFiche(", "const fondee = fonderLaFiche(lue, demande);", "return { ...fondee, faits: faitsDuDossier(dossier) };");
    assert.match(ia, /if \(!lue\) throw new FicheImpossible\([^)]+, false\);/);
    assert.match(ia, /if \(!fondee\) throw new FicheImpossible\([^)]+, false\);/);
  });

  test("⚠️  seule une demande que le bouclier arrête compte un essai ; tout le reste de l'appel est passager", () => {
    dansLOrdre(ia, "if (err instanceof FicheImpossible) throw err;", "if (err instanceof PiiLeakBlockedError) throw new FicheImpossible(", "throw new FicheImpossible(\"l'assistant n'a pas répondu\", true);", "return extraireJson(rendu);");
    assert.match(ia, /if \(err instanceof PiiLeakBlockedError\) throw new FicheImpossible\([^)]+, false\);/);
    // Aucune erreur brute ne sort de l'appel : la passe la prendrait pour un refus, et une panne du fournisseur coûterait un essai à chaque marché.
    assert.doesNotMatch(ia, /throw err;\s+\}\s+return extraireJson/);
  });

  test("aucun crédit n'est débité : l'assistant écrit d'avance, à nos frais", () => {
    for (const code of [ia, service, depot, liste, dossier, sansCommentaires(source("src/app/api/internal/marches/assistant/route.ts")), sansCommentaires(source("src/app/api/crm/marches/metier/route.ts"))]) assert.doesNotMatch(code, /debitCredits|consumeCredits|CREDITS_/);
  });

  test("⚠️  les routes LISENT ce qui est écrit ; elles ne demandent rien au modèle avant de répondre", () => {
    for (const route of [liste, dossier]) {
      assert.doesNotMatch(route, /ecrireLaFiche|jugerLesMarches|callLlm|preparerLEspace\(/);
      assert.match(route, /after\(\(\) => preparerSiBesoin\(tenantId, profil, aPreparer\)\.catch\(/);
    }
    dansLOrdre(liste, "const dit = await lireLAssistant(tenantId, profil, annonces.map((a) => a.id));", "if (dit && dit.manquants > 0 && profilExploitable(profil)) {", "after(() => preparerSiBesoin(");
    dansLOrdre(dossier, "const dit = await lireLAssistant(tenantId, profil, [id]);", "if (dit && dit.manquants > 0) {", "after(() => preparerSiBesoin(");
    assert.match(liste, /assistant: dit \? \{ manquants: dit\.manquants, metier: dit\.metier \} : null,/);
    assert.match(liste, /\.\.\.\(dit \? \{ fiche: dit\.parAvis\.get\(a\.id\)\?\.fiche \?\? null, pertinence: dit\.parAvis\.get\(a\.id\)\?\.pertinence \?\? null \} : \{\}\)/);
    assert.match(dossier, /assistant: dit \? \{ fiche: dit\.parAvis\.get\(id\)\?\.fiche \?\? null, pertinence: dit\.parAvis\.get\(id\)\?\.pertinence \?\? null, enPreparation: dit\.manquants > 0 \} : null,/);
  });

  test("fermé là où le tableau de bord l'est : ni lecture, ni passe, ni route du métier", () => {
    dansLOrdre(service, "export async function lireLAssistant(", "if (!tableauOuvertA(tenantId)) return null;", "await Promise.all([lireLesFiches(ids)");
    assert.match(service, /if \(!tableauOuvertA\(tenantId\) \|\| annonces\.length === 0\) return null;/);
    assert.match(service, /const espaces = \(await espacesActifs\(\)\)\.filter\(tableauOuvertA\);/);
    const metier = sansCommentaires(source("src/app/api/crm/marches/metier/route.ts"));
    dansLOrdre(metier, "await gardeDesMarches({ dirigeant: true })", "if (!tableauOuvertA(tenantId)) return NextResponse.json({ error: \"introuvable\" }, { status: 404 });", "await request.json()", "ecrireLeMetier(tenantId,");
  });

  test("une base qui ne répond pas ne fait pas tomber la liste : elle s'affiche sans l'assistant", () => {
    assert.match(service, /\} catch \(err\) \{\s+console\.error\(`\[marches-assistant\] entreprise \$\{tenantId\} — ce que l'assistant a écrit est illisible`[^\n]+\n\s+return null;/);
  });

  test("⚠️  la dépense est bornée : par passe, et par jour pour tout le parc", () => {
    assert.equal(FICHES_PAR_PASSE, 40);
    assert.match(service, /const reste = Math\.max\(0, plafond - \(await fichesDemandeesAujourdHui\(\)\)\);/);
    assert.match(service, /budget: Math\.min\(FICHES_PAR_PASSE, reste\)/);
    assert.match(depot, /SELECT count\(\*\) AS n FROM marches_fiches WHERE ecrite_le >= date_trunc\('day', now\(\)\)/);
  });

  test("le plafond du jour : trois cents sans réglage, borné à cinq mille, jamais négatif — et zéro se règle", () => {
    assert.deepEqual(["", "   ", "0", "50", " 120 ", "5000", "99999", "-3", "abc", "12.5", "1e3"].map((brut) => plafondDuJour(brut)), [300, 300, 0, 50, 120, 5_000, 5_000, 300, 300, 300, 1_000]);
    const avant = process.env.MARCHES_FICHES_PAR_JOUR;
    try {
      delete process.env.MARCHES_FICHES_PAR_JOUR;
      assert.equal(plafondDuJour(), 300);
      process.env.MARCHES_FICHES_PAR_JOUR = "25";
      assert.equal(plafondDuJour(), 25);
    } finally {
      if (avant === undefined) delete process.env.MARCHES_FICHES_PAR_JOUR;
      else process.env.MARCHES_FICHES_PAR_JOUR = avant;
    }
  });

  test("⚠️  le plafond à ZÉRO arrête l'assistant — ni fiche, ni avis, et l'écran n'attend plus rien ; atteint, il se dit", () => {
    dansLOrdre(service, "if (!tableauOuvertA(tenantId) || annonces.length === 0) return null;", "const plafond = plafondDuJour();", "if (plafond === 0) return null;", "await fichesDemandeesAujourdHui()", "await preparerPourLEspace({");
    assert.match(service, /return \{ \.\.\.dit, manquants: plafondDuJour\(\) === 0 \? 0 : dit\.manquants, metier: metier\.phrase \};/);
    assert.match(service, /return \{ \.\.\.bilan, plafondAtteint: bilan\.enAttente > 0 && reste < FICHES_PAR_PASSE \};/);
    assert.match(service, /total\.plafondAtteint \|\|= b\.plafondAtteint;/);
    const ordonnanceur = source("../ops/scheduler.sh");
    assert.match(ordonnanceur, /if grep -q '"plafondAtteint":true' \/tmp\/marches-assistant\.out; then\n\s+alert "marches-assistant-plafond" \\\n[^\n]+MARCHES_FICHES_PAR_JOUR[^\n]+\n\s+else\n\s+resolve "marches-assistant-plafond"\n\s+fi/);
  });

  test("là où le tableau de bord est fermé, rien ne part — ni lecture de la base, ni BOAMP, ni modèle", async () => {
    const fetchDOrigine = globalThis.fetch;
    const reglages = { publics: process.env.MARCHES_PUBLICS_ESPACES, tableau: process.env.MARCHES_TABLEAU_ESPACES };
    const ESPACE = "00000000-0000-4000-8000-000000000001";
    const profil = { descripteurs: [222], departements: [], types: [], siege: null };
    let appels = 0;
    try {
      // Aucune base n'est réglée dans ces essais : la moindre lecture lèverait, le moindre appel serait compté.
      globalThis.fetch = (async () => {
        appels += 1;
        throw new Error("aucun appel n'est attendu");
      }) as typeof fetch;
      for (const [publics, tableau] of [["*", ""], ["", "*"], ["*", "00000000-0000-4000-8000-00000000000f"], ["", ""]]) {
        process.env.MARCHES_PUBLICS_ESPACES = publics;
        process.env.MARCHES_TABLEAU_ESPACES = tableau;
        assert.equal(await lireLAssistant(ESPACE, profil, ["26-1"]), null, `${publics} / ${tableau}`);
        assert.equal(await preparerLEspace(ESPACE, profil, [annonce("26-1")]), null);
        assert.equal(await preparerSiBesoin(ESPACE, profil, [annonce("26-1")], Date.now() + 3_600_000), null);
      }
      // Ouvert, mais sans marché : rien non plus.
      process.env.MARCHES_PUBLICS_ESPACES = "*";
      process.env.MARCHES_TABLEAU_ESPACES = "*";
      assert.equal(await preparerLEspace(ESPACE, profil, []), null);
      assert.equal(appels, 0);
    } finally {
      globalThis.fetch = fetchDOrigine;
      for (const [nom, valeur] of [["MARCHES_PUBLICS_ESPACES", reglages.publics], ["MARCHES_TABLEAU_ESPACES", reglages.tableau]] as const) {
        if (valeur === undefined) delete process.env[nom];
        else process.env[nom] = valeur;
      }
    }
    assert.equal(typeof lancerLAssistant, "function");
  });

  test("une seule passe à la fois par entreprise ; l'écran ne la relance pas à chaque page", () => {
    dansLOrdre(service, "const deja = enCours.get(tenantId);", "if (deja) return deja;", "enCours.set(tenantId, passe);");
    assert.match(service, /enCours\.delete\(tenantId\);/);
    assert.match(service, /const REPIT_MS = 45_000;/);
    assert.match(service, /if \(maintenant - \(finies\.get\(tenantId\) \?\? 0\) < REPIT_MS && !enCours\.has\(tenantId\)\) return null;/);
  });

  test("une seule passe de fond à la fois ; trente jours sans visite, et plus personne n'attend ces fiches ; seuls les marchés SUIVIS s'ajoutent à la liste", () => {
    dansLOrdre(service, "export function lancerLAssistant(", "if (passeGlobale) return null;", "passeGlobale = (async (): Promise<BilanGlobal> => {", "dernier = total;", "passeGlobale = null;");
    assert.match(service, /const JOURS_D_ACTIVITE = 30;/);
    assert.match(service, /FROM marches_vus WHERE vu_le > now\(\) - interval '\$\{JOURS_D_ACTIVITE\} days'\s+UNION\s+SELECT DISTINCT tenant_id FROM marches_suivis WHERE etat = 'suivie'/);
    assert.match(service, /\.filter\(\(\[, s\]\) => s\.etat === "suivie"\)/);
    assert.match(service, /finally \{\s+finies\.set\(tenantId, Date\.now\(\)\);\s+\}/);
  });

  test("la phrase du métier : au Dirigeant seul, refusée au-delà de huit cents caractères avant même d'être nettoyée", () => {
    const metier = sansCommentaires(source("src/app/api/crm/marches/metier/route.ts"));
    assert.match(metier, /if \(!corps \|\| typeof corps !== "object" \|\| typeof corps\.metier !== "string"\) return NextResponse\.json\(\{ error: "demande_invalide" \}, \{ status: 400 \}\);/);
    assert.match(metier, /if \(corps\.metier\.length > LONGUEUR_DU_METIER \* 2\) return NextResponse\.json\(\{ error: "trop_long",/);
    assert.match(metier, /return NextResponse\.json\(\{ metier: await ecrireLeMetier\(tenantId, metierEnClairPropre\(corps\.metier\)\) \}\);/);
    assert.deepEqual(metier.match(/export async function (\w+)/g), ["export async function PUT"]);
  });

  test("le métier que l'assistant lit : la phrase du Dirigeant, et les métiers du tri en clair — pas leurs codes", () => {
    assert.match(service, /return \{ phrase: await lireLeMetier\(tenantId\), metiers: profil\.descripteurs\.filter\(descripteurConnu\)\.map\(libelleDuDescripteur\) \};/);
    assert.equal(libelleDuDescripteur(222), "Menuiserie");
    // Un code que le référentiel ne connaît pas a un nom de repli (« Descripteur 999999 ») : il ne part pas au modèle comme un métier.
    assert.deepEqual([222, 999_999].filter(descripteurConnu).map(libelleDuDescripteur), ["Menuiserie"]);
    assert.equal(libelleDuDescripteur(999_999), "Descripteur 999999");
  });

  test("l'ordonnanceur ne traite que les tris RÉGLÉS : un tri déduit lit ERPNext avec la session d'une personne", () => {
    assert.match(service, /const profil = await lireProfil\(tenantId\);\s+if \(!profil \|\| !profilExploitable\(profil\)\) continue;/);
    assert.doesNotMatch(service, /profilDeduitPour|lireEntreprise|frappe-server/);
  });

  test("les fiches sont à tous, les avis et le métier à chaque entreprise", () => {
    const corps = (nom: string) => depot.slice(depot.indexOf(`export async function ${nom}(`), depot.indexOf("\nexport ", depot.indexOf(`export async function ${nom}(`) + 10));
    for (const f of ["lireLesFiches", "garderLaFiche", "fichesDemandeesAujourdHui"]) {
      assert.match(corps(f), /withoutTenant\(/, f);
      assert.doesNotMatch(corps(f), /withTenant\(/, f);
    }
    for (const f of ["lireLesPertinences", "garderLesPertinences", "lireLeMetier", "ecrireLeMetier"]) {
      assert.match(corps(f), /withTenant\(tenantId, /, f);
      assert.doesNotMatch(corps(f), /withoutTenant\(/, f);
    }
    // Rien n'est supprimé d'ici, sauf le métier qu'un Dirigeant efface.
    assert.deepEqual(depot.match(/DELETE FROM \w+/g), ["DELETE FROM marches_metiers"]);
  });

  test("un essai de plus pour la même consigne, le compte repart pour une nouvelle", () => {
    assert.match(depot, /essais = CASE WHEN marches_fiches\.version = EXCLUDED\.version THEN LEAST\(marches_fiches\.essais \+ 1, 9\) ELSE 1 END,/);
    assert.match(depot, /version = EXCLUDED\.version, ecrite_le = now\(\)/);
  });

  test("⚠️  un marché resté sans avis est gardé comme tel : un essai de plus pour le même métier, le compte repart pour un autre ou dès qu'un avis est rendu", () => {
    assert.match(depot, /const SANS_AVIS = "aucun";/);
    assert.match(depot, /essais = CASE WHEN marches_pertinences\.empreinte = EXCLUDED\.empreinte AND marches_pertinences\.avis = '\$\{SANS_AVIS\}' AND EXCLUDED\.avis = '\$\{SANS_AVIS\}'\s+THEN LEAST\(marches_pertinences\.essais \+ 1, 9\) ELSE 1 END,/);
    assert.match(depot, /\[tenantId, a\.annonce, a\.pertinence\?\.avis \?\? SANS_AVIS, a\.pertinence\?\.raison \?\? "", empreinte\]/);
    assert.match(depot, /pertinence: estUnAvis\(r\.avis\) \? \{ avis: r\.avis, raison: r\.raison \} : null, empreinte: r\.empreinte, essais: Number\(r\.essais\)/);
    // « aucun » n'est pas un avis que l'écran sait montrer.
    assert.ok(!(Object.keys(LIBELLES_DE_L_AVIS) as string[]).includes("aucun"));
  });
});

describe("la route interne et l'ordonnanceur", () => {
  const route = sansCommentaires(source("src/app/api/internal/marches/assistant/route.ts"));
  const ordonnanceur = source("../ops/scheduler.sh");

  test("le jeton d'abord ; elle lance, répond, et travaille après", () => {
    dansLOrdre(route, "enforceInternalToken(request)", "isAdminDbConfigured()", "dernierBilanDeLAssistant()", "lancerLAssistant()", "after(async () => {", "return NextResponse.json({ declenche: true, derniere });");
    assert.match(route, /if \(!passe\) return NextResponse\.json\(\{ declenche: false, occupe: true, derniere \}\);/);
  });

  test("⚠️  elle ne rend que des comptes : ni marché, ni métier, ni entreprise", () => {
    assert.deepEqual([...route.matchAll(/NextResponse\.json\(\{([^}]*)\}/g)].map((m) => m[1].trim()), ['error: "admin_db_not_configured"', "declenche: false, occupe: true, derniere", "declenche: true, derniere"]);
  });

  test("toutes les quinze minutes, armé dès le départ ; une version d'avant l'assistant n'est pas une panne", () => {
    assert.match(ordonnanceur, /^MARCHES_ASSISTANT_INTERVAL="\$\{MARCHES_ASSISTANT_INTERVAL_SECONDS:-900\}"$/m);
    assert.match(ordonnanceur, /^elapsed_marches_assistant=\$MARCHES_ASSISTANT_INTERVAL$/m);
    assert.match(ordonnanceur, /"\$LAUNCHER_URL\/api\/internal\/marches\/assistant"/);
    assert.match(ordonnanceur, /if \[ "\$elapsed_marches_assistant" -ge "\$MARCHES_ASSISTANT_INTERVAL" \]; then\n\s+run_marches_assistant \|\| true\n\s+elapsed_marches_assistant=0/);
    const geste = ordonnanceur.slice(ordonnanceur.indexOf("run_marches_assistant() {"), ordonnanceur.indexOf("\n}\n", ordonnanceur.indexOf("run_marches_assistant() {")));
    assert.match(geste, /^\s+404\) : ;;$/m);
    assert.match(geste, /-H "X-Internal-Token: \$INTERNAL_TASK_TOKEN"/);
  });
});

describe("la base de l'assistant (migration 079)", () => {
  const sql = source("migrations/079_marches_assistant.up.sql");
  const table = (nom: string) => sql.slice(sql.indexOf(`CREATE TABLE IF NOT EXISTS ${nom} (`), sql.indexOf("\n);", sql.indexOf(`CREATE TABLE IF NOT EXISTS ${nom} (`)));

  test("les fiches : par avis, sans entreprise ; les avis et le métier : cloisonnés et forcés", () => {
    assert.doesNotMatch(table("marches_fiches"), /tenant_id/);
    assert.match(table("marches_fiches"), /annonce\s+varchar\(12\) PRIMARY KEY CHECK \(annonce ~ '\^\[0-9\]\{2\}-\[0-9\]\{1,7\}\$'\)/);
    for (const t of ["marches_pertinences", "marches_metiers"]) {
      assert.match(table(t), /tenant_id\s+uuid (?:NOT NULL|PRIMARY KEY) REFERENCES tenants\(id\) ON DELETE CASCADE/, t);
      assert.match(sql, new RegExp(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;\\nALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`), t);
      assert.match(sql, new RegExp(`CREATE POLICY tenant_isolation ON ${t}\\n  USING \\(tenant_id = app_current_tenant\\(\\)\\)\\n  WITH CHECK \\(tenant_id = app_current_tenant\\(\\)\\);`), t);
    }
    assert.doesNotMatch(sql, /ALTER TABLE marches_fiches ENABLE ROW LEVEL SECURITY/);
  });

  test("⚠️  le second verrou : ce qui a la forme d'une adresse, ou d'un jeton qui en masquait une, n'entre pas", () => {
    assert.match(table("marches_fiches"), /CONSTRAINT marches_fiches_sans_personne\s+CHECK \(\(titre \|\| ' ' \|\| en_clair \|\| ' ' \|\| pour_qui\) !~ '@\|__PII_'\)/);
    assert.match(table("marches_pertinences"), /CONSTRAINT marches_pertinences_sans_personne CHECK \(raison !~ '@\|__PII_'\)/);
  });

  test("les bornes de la base tiennent celles du code", () => {
    assert.match(table("marches_fiches"), /titre\s+varchar\(120\) NOT NULL DEFAULT ''/);
    assert.match(table("marches_fiches"), /en_clair\s+varchar\(340\) NOT NULL DEFAULT ''/);
    assert.match(table("marches_fiches"), /pour_qui\s+varchar\(170\) NOT NULL DEFAULT ''/);
    assert.match(table("marches_fiches"), /essais\s+smallint NOT NULL DEFAULT 1 CHECK \(essais BETWEEN 1 AND 9\)/);
    assert.match(table("marches_pertinences"), /avis\s+varchar\(9\) NOT NULL CHECK \(avis IN \('oui', 'peut-etre', 'non', 'aucun'\)\)/);
    assert.match(table("marches_pertinences"), /essais\s+smallint NOT NULL DEFAULT 1 CHECK \(essais BETWEEN 1 AND 9\)/);
    assert.match(table("marches_pertinences"), /raison\s+varchar\(170\) NOT NULL DEFAULT ''/);
    assert.match(table("marches_pertinences"), /empreinte\s+varchar\(8\) NOT NULL CHECK \(empreinte ~ '\^\[0-9a-f\]\{8\}\$'\)/);
    assert.match(table("marches_metiers"), new RegExp(`phrase\\s+varchar\\(${LONGUEUR_DU_METIER}\\) NOT NULL CHECK \\(btrim\\(phrase\\) <> ''\\)`));
    // Ce que `lireFiche` garde tient dans ces colonnes, points de suspension compris.
    const longue = lireFiche({ titre: `Logiciel ${"de gestion ".repeat(30)}`, enClair: `La commune achète ${"un logiciel de gestion ".repeat(40)}`, pourQui: `Pour ${"un éditeur ".repeat(40)}` })!;
    assert.ok(longue.titre.length <= 120 && longue.enClair.length <= 340 && longue.pourQui.length <= 170);
    assert.ok(lirePertinences({ avis: [{ n: 1, avis: "oui", raison: "mot ".repeat(200) }] }, 1)[0]!.raison.length <= 170);
  });

  test("⚠️  les faits que le code écrit tiennent TOUJOURS dans la borne de la base — même tout en caractères de trois octets", () => {
    assert.match(table("marches_fiches"), /CHECK \(jsonb_typeof\(faits\) = 'object' AND pg_column_size\(faits\) <= 2000\)/);
    const pire = lireFaits({ montant: "€".repeat(500), duree: "€".repeat(500), lots: 999, jugement: { valeur: "€".repeat(500), precision: "€".repeat(500) }, visite: true });
    assert.deepEqual([pire.montant.length, pire.duree.length, pire.jugement.valeur.length, pire.jugement.precision.length], [120, 80, 40, 160]);
    // Mille deux cents octets de texte, plus les clés : loin sous deux mille, et la mise en forme de la base n'y ajoute que des en-têtes.
    assert.ok(Buffer.byteLength(JSON.stringify(pire)) < 1_500, String(Buffer.byteLength(JSON.stringify(pire))));
    // Ce que le code lit d'un vrai dossier est borné aux mêmes longueurs.
    const corps = sansCommentaires(source("src/lib/marches/fiche.ts"));
    assert.match(corps, /montant: dossier\.montant\.slice\(0, 120\),\s+duree: dossier\.duree\.slice\(0, 80\),/);
    assert.match(corps, /jugement: \{ valeur: jugement\.valeur\.slice\(0, 40\), precision: jugement\.precision\.slice\(0, 160\) \},/);
  });

  test("l'application ne supprime pas une fiche ; l'exploitant compte sans lire le métier ni les raisons", () => {
    assert.match(sql, /^GRANT SELECT, INSERT, UPDATE ON marches_fiches TO nodeos_app;$/m);
    assert.match(sql, /^GRANT SELECT, INSERT, UPDATE, DELETE ON marches_pertinences TO nodeos_app;$/m);
    assert.match(sql, /^GRANT SELECT, INSERT, UPDATE, DELETE ON marches_metiers TO nodeos_app;$/m);
    assert.match(sql, /^REVOKE ALL ON marches_pertinences FROM nodeos_admin;\nGRANT SELECT \(tenant_id, avis, juge_le\) ON marches_pertinences TO nodeos_admin;$/m);
    assert.match(sql, /^REVOKE ALL ON marches_metiers FROM nodeos_admin;\nGRANT SELECT \(tenant_id, modifie_le\) ON marches_metiers TO nodeos_admin;$/m);
  });

  test("le retour retire les trois tables, et rien d'autre", () => {
    assert.deepEqual(source("migrations/079_marches_assistant.down.sql").match(/^DROP TABLE IF EXISTS \w+;$/gm), ["DROP TABLE IF EXISTS marches_metiers;", "DROP TABLE IF EXISTS marches_pertinences;", "DROP TABLE IF EXISTS marches_fiches;"]);
  });

  test("quatre mois après la date limite, la fiche part — et les avis qui n'en ont plus avec elle, dans cet ordre", () => {
    const purge = source("../ops/purger-donnees-perimees.sh");
    assert.match(purge, /^FICHES_MOIS="\$\{FICHES_MOIS:-4\}"$/m);
    dansLOrdre(purge, `"marches_fiches:COALESCE(echeance, CAST(ecrite_le AS date)) < current_date - interval '$FICHES_MOIS months':`, `"marches_pertinences:NOT EXISTS (SELECT 1 FROM marches_fiches f WHERE f.annonce = marches_pertinences.annonce):`);
    // La boucle de purge découpe chaque entrée sur les deux-points : une condition n'en porte pas (pas de « :: »).
    for (const entree of purge.match(/"marches_(?:fiches|pertinences):[^"]+"/g) ?? []) assert.equal(entree.split(":").length, 3, entree);
  });

  test("la notice dit l'assistant : ce qui part, ce qui est gardé, ce que cela coûte, comment l'arrêter", () => {
    const notice = source("../ops/MARCHES-PUBLICS.md");
    assert.match(notice, /^## L'assistant : chaque marché expliqué, et jugé pour vous$/m);
    for (const titre of ["Ce que l'écran montre", "Qui écrit quoi", "Ce qui part au modèle", "Ce qu'on retire de sa réponse", "Quand c'est écrit", "Rien n'est redemandé sans fin", "Ce que cela coûte", "Ce qui est gardé", "Régler, arrêter, surveiller", "Le banc", "Avant d'ouvrir à d'autres espaces"]) {
      assert.match(notice, new RegExp(`^### ${titre}$`, "m"), titre);
    }
    assert.match(notice, /`MARCHES_FICHES_PAR_JOUR=0` \*\*arrête l'assistant\*\*/);
    assert.match(notice, /\| `marches_fiches` \| par \*\*avis\*\*, pour tous les espaces/);
    // Ce qui n'a pas été vu est dit, lui aussi.
    assert.match(notice, /^- \*\*L'assistant — jamais vu\*\* :/m);
    assert.match(source("../README.md"), /\*\*L'assistant des marchés\*\* \(même réglage que le tableau de bord\)/);
    assert.match(source("../README.md"), /`MARCHES_FICHES_PAR_JOUR`/);
  });

  test("le plafond du jour est transmis au conteneur, et documenté", () => {
    assert.match(source("../docker-compose.prod.yml"), /^\s+MARCHES_FICHES_PAR_JOUR: \$\{MARCHES_FICHES_PAR_JOUR:-\}$/m);
    assert.match(source("../docker-compose.yml"), /^\s+MARCHES_FICHES_PAR_JOUR: \$\{MARCHES_FICHES_PAR_JOUR:-\}$/m);
    assert.match(source("../.env.example"), /^MARCHES_FICHES_PAR_JOUR=$/m);
  });
});

describe("le lieu d'une carte : où l'avis est publié, pas l'adresse de l'acheteur", () => {
  test("un avis publié dans sa seule zone : ses départements, deux au plus", () => {
    assert.equal(lieuDeLaCarte(["Calvados"], 1), "Calvados");
    assert.equal(lieuDeLaCarte(["Calvados", "Manche"], 2), "Calvados, Manche");
    assert.equal(lieuDeLaCarte(["Calvados", "Manche", "Orne"], 3), "Calvados, Manche…");
    assert.equal(lieuDeLaCarte([], 0), "");
    assert.equal(lieuDeLaCarte([], 7), "");
  });

  test("⚠️  un avis publié AUSSI ailleurs le dit : « Université de Strasbourg · Seine-Maritime » se lisait comme un marché en Normandie", () => {
    assert.equal(lieuDeLaCarte(["Seine-Maritime"], 7), "7 départements, dont Seine-Maritime");
    assert.equal(lieuDeLaCarte(["Eure"], 9), "9 départements, dont Eure");
    assert.equal(lieuDeLaCarte(["Calvados", "Manche", "Orne"], 12), "12 départements, dont Calvados, Manche…");
  });

  test("les deux cartes et les deux pages du marché passent par la même règle", () => {
    for (const ecran of ["carte-expliquee.tsx", "annonce-carte.tsx"]) {
      assert.match(source(`src/components/crm/marches/${ecran}`), /const lieu = lieuDeLaCarte\(annonce\.lieux, annonce\.departements\.length\);/, ecran);
    }
    for (const ecran of ["dossier-du-marche.tsx", "tableau-de-bord.tsx"]) {
      assert.match(source(`src/components/crm/marches/${ecran}`), /const lieu = d\.lieu \|\| lieuDeLaCarte\(a\.lieux, a\.departements\.length\);/, ecran);
    }
  });

  test("la page du marché montre l'intitulé ENTIER de l'avis, pas l'objet coupé de la liste", () => {
    const page = source("src/components/crm/marches/tableau-de-bord.tsx");
    assert.match(page, /\{`L'avis dit : \$\{objetEntier\(a\.objet, d\.intitule\)\}`\}/);
    assert.doesNotMatch(page, /L'avis dit : \$\{a\.objet\}/);
  });
});
