import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { chemin, champ, enMots, estCochee, nombreEnClair, tous } from "@/lib/marches/arbre";
import { lireAnnonce } from "@/lib/marches/annonce";
import { DOSSIER_VIDE, lireDossier, montantEnTuile, sansCodeDeZone } from "@/lib/marches/dossier";
import { etapesDeReponse, type Etape } from "@/lib/marches/etapes";
import { JUSTIFICATIONS, formulaireDe, intituleDe, phraseDeCase, phraseDeCode, phraseDIndicateur } from "@/lib/marches/formulaires";
import { reserveDuSuivi, suivreLeMarche } from "@/lib/marches/gestes";
import { creerLAffaire, type Ecritures } from "@/lib/marches/suivre";
import { texteDuCorps } from "@/lib/marches/texte-annonce";

/**
 * Le dossier d'un marché public (12/10/2026) : ce que l'avis dit, rangé, et les
 * étapes de la réponse.
 *
 * Les FORMES sont celles relevées sur 300 avis réels (trois formulaires) et
 * leurs libellés ceux de boamp.fr ; les acheteurs, les personnes, leurs
 * coordonnées et les marchés sont inventés (adresses en `.example`, téléphones
 * dans la plage que l'Arcep réserve à la fiction).
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");

const v = (texte: string, attributs: Record<string, string> = {}) => ({ ...attributs, "#text": texte });
const code = (liste: string, texte: string) => v(texte, { "@listName": liste });
const poids = (nombre: string) => ({ "ext:UBLExtension": { "ext:ExtensionContent": { "efext:EformsExtension": { "efac:AwardCriterionParameter": { "efbc:ParameterCode": code("number-weight", "per-exa"), "efbc:ParameterNumeric": nombre } } } } });
const critere = (type: string, nom: string, description: string, pourcent: string) => ({ "cbc:AwardingCriterionTypeCode": code("award-criterion-type", type), "cbc:Name": v(nom), "cbc:Description": v(description), "ext:UBLExtensions": poids(pourcent) });

const organisation = (id: string, nom: string, suite: Record<string, unknown> = {}) => ({
  "efac:Company": { "cac:PartyIdentification": { "cbc:ID": id }, "cac:PartyName": { "cbc:Name": v(nom) }, ...suite },
});

const lot = (numero: number, nom: string, suite: { euros?: string; mois?: string; prix?: string; interne?: string } = {}) => ({
  "cbc:ID": v(`LOT-000${numero}`, { "@schemeName": "Lot" }),
  "cac:TenderingTerms": {
    "cbc:VariantConstraintCode": code("permission", "not-allowed"),
    "cac:CallForTendersDocumentReference": { "cac:Attachment": { "cac:ExternalReference": { "cbc:URI": "https://marches.example/consultation/14" } } },
    "cac:TenderRecipientParty": { "cbc:EndpointID": "https://marches.example/depot/14" },
    "cac:TenderValidityPeriod": { "cbc:DurationMeasure": v("120", { "@unitCode": "DAY" }) },
    "cac:AwardingTerms": { "cac:AwardingCriterion": { "cac:SubordinateAwardingCriterion": [critere("price", "Prix", "Sur la décomposition du prix global.", suite.prix ?? "60"), critere("quality", "Valeur technique", "Valeur technique", String(100 - Number(suite.prix ?? "60")))] } },
    "efac:SelectionCriteria": [{ "cbc:Description": v("Attestation d'assurance décennale") }, { "cbc:Description": v("Liste des travaux des cinq dernières années") }],
  },
  "cac:TenderingProcess": {
    "cbc:SubmissionMethodCode": code("esubmission", "required"),
    "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "2026-11-19+01:00", "cbc:EndTime": "12:00:00+02:00" },
    "cac:OpenTenderEvent": { "cbc:OccurrenceDate": "2026-11-19+01:00", "cbc:OccurrenceTime": "14:00:00+02:00" },
    "cac:ContractingSystem": { "cbc:ContractingSystemTypeCode": code("framework-agreement", "none") },
  },
  "cac:ProcurementProject": {
    "cbc:ID": suite.interne ?? String(numero),
    "cbc:Name": v(nom),
    "cbc:Description": v(nom),
    "cbc:SMESuitableIndicator": "true",
    ...(suite.euros ? { "cac:RequestedTenderTotal": { "cbc:EstimatedOverallContractAmount": v(suite.euros, { "@currencyID": "EUR" }) } } : {}),
    "cac:RealizedLocation": { "cac:Address": { "cbc:StreetName": "2 place de la Mairie", "cbc:CityName": "Bourg-Témoin", "cbc:PostalZone": "61000", "cbc:CountrySubentityCode": code("nuts", "FRD13") } },
    "cac:PlannedPeriod": { "cbc:StartDate": "2027-02-01+01:00", "cbc:DurationMeasure": v(suite.mois ?? "5", { "@unitCode": "MONTH" }) },
    "cac:ContractExtension": { "cbc:MaximumNumberNumeric": "2", "cac:Renewal": { "cac:Period": { "cbc:Description": v("Reconductible deux fois par période d'un an.") } } },
  },
});

const europeen = (lots: unknown) => ({
  EFORMS: {
    ContractNotice: {
      "ext:UBLExtensions": {
        "efac:Organizations": {
          "efac:Organization": [
            // La plateforme de l'acheteur vient en PREMIER dans les avis réels : ce n'est pas elle, l'acheteur.
            organisation("ORG-0002", "Plateforme Exemple", { "cac:Contact": { "cbc:Name": "Support de la plateforme", "cbc:ElectronicMail": "support@plateforme.example" } }),
            organisation("ORG-0001", "Commune de Bourg-Témoin", {
              "cbc:WebsiteURI": "https://bourg-temoin.example",
              "cac:PostalAddress": { "cbc:StreetName": "2 place de la Mairie", "cbc:CityName": "Bourg-Témoin", "cbc:PostalZone": "61000" },
              "cac:PartyLegalEntity": { "cbc:CompanyID": "21610000000017" },
              "cac:Contact": { "cbc:Name": "Camille Exemple", "cbc:JobTitle": "Service des marchés", "cbc:ElectronicMail": "marches@bourg-temoin.example", "cbc:Telephone": "02 61 91 00 14" },
            }),
          ],
        },
      },
      "cbc:IssueDate": "2026-10-05+02:00",
      "cac:ContractingParty": { "cbc:BuyerProfileURI": "https://marches.example", "cac:Party": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" } } },
      "cac:TenderingTerms": { "cac:LotDistribution": { "cbc:MaximumLotsSubmittedNumeric": "3", "cbc:MaximumLotsAwardedNumeric": "1" } },
      "cac:ProcurementProject": { "cbc:ID": "2026-TRVX-014", "cbc:Name": v("Réhabilitation de l'ancienne mairie"), "cbc:Description": v("Reprise de la charpente, des menuiseries et des peintures."), "cbc:Note": v("Chantier en site occupé.") },
      "cac:ProcurementProjectLot": lots,
    },
  },
});

const NATIONAL = {
  FNSimple: {
    organisme: { nomOfficiel: "Commune des Deux Marées", typeIdentificationNational: { siret: "" }, codeIdentificationNational: "21140000000019", ville: "Port-Inventé", cp: "14000" },
    initial: {
      communication: { urlDocConsul: "https://marches.example/consultation/22", identifiantInterne: "2026-SERV-22", nomContact: "Service de la commande publique", adresseMailContact: "marches@deux-marees.example", telContact: "02 61 91 00 22", urlProfilAch: "https://marches.example" },
      procedure: {
        procedureAdapteeO: "",
        capaciteExercice: "Inscription au registre du commerce",
        capaciteEcoFin: "Chiffre d'affaires des trois derniers exercices",
        capaciteTech: "Références de moins de trois ans",
        dateReceptionOffres: "2026-11-06T12:00:00",
        presOffres: { interdite: "" },
        attributionSansNegociation: { oui: { "@ns2:type": "ns4:boolean", "#text": "true" } },
        variantes: { non: "" },
        nbCandidatReduit: { non: "" },
        criteresAttrib: "Prix 60 %, valeur technique 40 %",
      },
      natureMarche: {
        intitule: "Entretien des espaces verts",
        description: "Tonte, taille et désherbage des espaces verts communaux.",
        natureMarche: { services: "" },
        lieuExecution: "Port-Inventé",
        dureeMois: "36",
        valeurEstimee: { "@devise": "EUR", fourchette: { valeurBasse: "40000", valeurHaute: "120000" } },
        tranches: { non: "" },
        lotsMarche: { oui: "" },
      },
      lots: { lot: [{ description: "Lot 1 Tonte des stades", estimationValeur: { "@devise": "EUR", valeur: "21580" }, lieuExecutionLivraison: "Stade municipal" }, { description: "Lot 2 Taille des haies", lieuExecutionLivraison: "Centre-bourg" }] },
      informComplementaire: { oui: { visiteDetail: "Visite des sites le mardi, sur rendez-vous." }, autresInformComplementaire: "Marché reconductible deux fois." },
    },
  },
};

const ADAPTE = {
  MAPA: {
    organisme: {
      acheteurPublic: "Commune de Saint-Exemple-sur-Mer",
      adr: { voie: { num: "1", typevoie: "rue", nomvoie: "de l'Église" }, cp: "14000", ville: "SAINT-EXEMPLE-SUR-MER" },
      coord: { tel: "02 61 91 00 21", mel: "mairie@saint-exemple.example", url: "https://saint-exemple.example" },
      correspondantPRM: { civilite: "M.", pren: "Dominique", nom: "Exemple", fonc: "Secrétaire de mairie" },
      urlProfilAcheteur: "https://marches.example",
    },
    initial: {
      natureMarche: { travaux: "" },
      description: { objet: "Remplacement des menuiseries de l'école", lieuExecutionLivraison: { voie: { nomvoie: "12 rue des Écoles" }, cp: "14000", ville: "Saint-Exemple-sur-Mer" } },
      caracteristiques: { principales: "Dépose de 24 fenêtres et pose de menuiseries bois en double vitrage.", variantes: { non: "" } },
      duree: { nbMois: "2", dateDebutTravaux: "2026-12-21" },
      conditions: { euro: "", langueFR: "", formeJuridique: "Groupement solidaire" },
      justifications: { DC1: "", DC2: "", listeTravaux: "", justificationAutre: ["Qualification Qualibat 3511 ou équivalent"], attestationObligationsFiscales: "" },
      criteres: { criterePondere: [{ criterePCT: "60", critere: "Prix" }, { criterePCT: "40", critere: "Valeur technique" }] },
      procedure: { procedureAdaptee: "" },
      delais: { receptionOffres: "2026-11-06T12:00:00", validite: { nbJours: "120" } },
      renseignements: { idMarche: "2026-ECOLE-03", rensgComplt: "Les offres sont remises sur le profil d'acheteur." },
      lots: { tousLots: "", lot: [{ numLot: "1", description: "Fenêtres" }, { numLot: "2", description: "Portes" }] },
      marcheUnique: "",
    },
  },
};

describe("lire l'arbre d'un avis", () => {
  test("un champ se trouve quel que soit son préfixe ; un chemin prend le premier d'une liste", () => {
    const arbre = { "cac:A": [{ "cbc:B": v("un") }, { "cbc:B": v("deux") }], C: { "@attribut": "x", D: "trois" } };
    assert.deepEqual(champ(arbre, "C"), { "@attribut": "x", D: "trois" });
    assert.deepEqual(chemin(arbre, "A", "B"), v("un"));
    assert.equal(chemin(arbre, "A", "Z"), undefined);
    assert.equal(champ("pas un arbre", "A"), undefined);
    // Un attribut n'est pas un champ.
    assert.equal(champ(arbre.C, "attribut"), undefined);
  });

  test("« tous » déplie les listes, et ne redescend pas dans ce qu'il a trouvé", () => {
    const arbre = { x: { lot: [{ n: 1, lot: { n: 99 } }, { n: 2 }] }, y: { lot: { n: 3 } } };
    assert.deepEqual(tous(arbre, "lot").map((l) => (l as { n: number }).n), [1, 2, 3]);
    assert.deepEqual(tous(null, "lot"), []);
  });

  test("⚠️  une case cochée : les quatre écritures relevées pour la même case — et rien d'autre", () => {
    for (const cochee of ["", "  ", null, undefined, {}, { "@xsi:type": "xs:string" }, { "@ns2:type": "ns4:boolean", "#text": "true" }]) assert.equal(estCochee(cochee), true, JSON.stringify(cochee));
    for (const pleine of ["texte", 0, ["x"], { "#text": "false" }, { "#text": "du texte" }, { visiteDetail: "Le mardi." }]) assert.equal(estCochee(pleine), false, JSON.stringify(pleine));
  });

  test("une clé de formulaire se lit en mots ; un sigle reste un sigle", () => {
    assert.deepEqual(["attestationObligationsFiscales", "DC1", "certificatISO9001", "techAchat"].map(enMots), ["attestation obligations fiscales", "DC1", "certificat ISO9001", "tech achat"]);
  });

  test("un montant s'écrit avec ses milliers", () => {
    assert.deepEqual(["2400000", "30833", "950", "12500.5", "1 200 000", "soixante"].map(nombreEnClair), ["2 400 000", "30 833", "950", "12 500,50", "1 200 000", "soixante"]);
  });

  test("le formulaire se reconnaît à la racine du corps", () => {
    assert.deepEqual([{ EFORMS: {} }, { FNSimple: {} }, { MAPA: {} }, { autre: {} }, null, "texte", []].map(formulaireDe), ["EFORMS", "FNSimple", "MAPA", "inconnu", "inconnu", "inconnu", "inconnu"]);
  });
});

describe("les mots des formulaires officiels", () => {
  test("une justification dit QUAND la produire", () => {
    assert.equal(phraseDeCase("MAPA", "justifications", "DC1"), "À produire avec la candidature : Formulaire DC1 — lettre de candidature, habilitation du mandataire");
    assert.equal(phraseDeCase("MAPA", "justifications", "articlesD8222"), "À produire si vous êtes retenu : Pièces des articles D. 8222-5, D. 8222-7 et D. 8222-8 du code du travail");
    assert.equal(JUSTIFICATIONS.DC3.libelle, "Formulaire ATTRI1 — acte d'engagement");
  });

  test("une case jamais vue sur une page officielle n'a pas de phrase ; une case muette se tait", () => {
    assert.equal(phraseDeCase("MAPA", "justifications", "caseInconnue"), null);
    assert.equal(phraseDeCase("FNSimple", "techAchat", "autres"), "");
    assert.equal(phraseDeCase("MAPA", "initial", "marcheUnique"), "");
    assert.equal(phraseDeCase("EFORMS", "variantes", "non"), null);
    assert.equal(phraseDeCase("inconnu", "variantes", "non"), null);
  });

  test("⚠️  le même champ ne veut pas dire la même chose selon son parent : la durée du marché, ou la validité de l'offre", () => {
    assert.deepEqual([intituleDe("MAPA", "nbJours"), intituleDe("MAPA", "nbJours", "duree"), intituleDe("MAPA", "nbJours", "validite"), intituleDe("MAPA", "nbMois", "validite")], ["Durée en jours", "Durée en jours", "Délai de validité des offres (en jours)", "Délai de validité des offres (en mois)"]);
    assert.deepEqual([intituleDe("FNSimple", "nbJours", "validite"), intituleDe("EFORMS", "nbJours", "validite"), intituleDe("MAPA", "champInconnu", "validite")], [null, null, null]);
    // Relevé sur un avis réel : « Durée en mois : 9 » puis « Durée en jours : 150 » — la seconde était la validité de l'offre.
    const texte = texteDuCorps({ MAPA: { initial: { duree: { nbMois: "9" }, delais: { validite: { nbJours: "150" } }, renseignements: "", organisme: { classificationOrganisme: "1" } } } });
    assert.deepEqual(texte.split("\n"), ["Durée en mois : 9", "Délai de validité des offres (en jours) : 150"]);
  });

  test("un code européen ne se traduit que s'il a été vu, sous l'étiquette où il a été vu", () => {
    assert.equal(phraseDeCode("SubmissionMethodCode", "esubmission", "required"), "Présentation par voie électronique : requise");
    assert.equal(phraseDeCode("SubmissionMethodCode", "esubmission", "not-allowed"), null);
    assert.equal(phraseDeCode("VariantConstraintCode", "permission", "not-allowed"), "Variantes : non autorisées");
    assert.equal(phraseDeCode("MultipleTendersCode", "permission", "not-allowed"), null);
    assert.equal(phraseDIndicateur("SMESuitableIndicator", "false"), "Le marché convient aussi aux petites et moyennes entreprises (PME) : non");
    assert.equal(phraseDIndicateur("SMESuitableIndicator", "peut-être"), null);
  });
});

describe("le dossier d'un avis européen", () => {
  const dossier = lireDossier(europeen([lot(1, "Charpente et couverture", { euros: "185000", mois: "5", prix: "50" }), lot(2, "Menuiseries extérieures", { euros: "96000", mois: "4", prix: "40" }), lot(3, "Peinture", { mois: "4", prix: "50" })]));

  test("⚠️  l'acheteur est l'organisation que l'avis désigne, pas la première de la liste", () => {
    assert.deepEqual(dossier.acheteur, { nom: "Commune de Bourg-Témoin", siret: "21610000000017", adresse: "2 place de la Mairie, 61000 Bourg-Témoin", site: "https://bourg-temoin.example" });
    assert.deepEqual(dossier.contact, { nom: "Camille Exemple", fonction: "Service des marchés", courriel: "marches@bourg-temoin.example", telephone: "02 61 91 00 14" });
  });

  test("⚠️  la date limite est celle que l'avis écrit : « 12:00:00+02:00 » en novembre, c'est midi", () => {
    assert.deepEqual(dossier.echeance, { jour: "2026-11-19", heure: "12:00" });
    assert.deepEqual(dossier.dates, [{ libelle: "Ouverture des offres", quand: "19/11/2026 à 14:00" }, { libelle: "Début prévu", quand: "01/02/2027" }, { libelle: "Envoi de l'avis", quand: "05/10/2026" }]);
  });

  test("les lots : le titre, le montant et la durée de chacun", () => {
    assert.deepEqual(dossier.lots.map((l) => [l.titre, l.montant, l.duree]), [
      ["Lot 1 : Charpente et couverture", "185 000 € estimés", "5 mois"],
      ["Lot 2 : Menuiseries extérieures", "96 000 € estimés", "4 mois"],
      ["Lot 3 : Peinture", "", "4 mois"],
    ]);
    // Ce qui vaut pour tous les lots n'est pas répété sur chacun.
    assert.ok(dossier.lots.every((l) => l.lieu === ""));
    assert.equal(dossier.lieu, "2 place de la Mairie, 61000 Bourg-Témoin");
    // Ni montant ni durée d'ensemble quand ils diffèrent d'un lot à l'autre : rien n'est additionné, rien n'est choisi.
    assert.deepEqual([dossier.montant, dossier.duree], ["", ""]);
  });

  test("ce qui vaut pour tous les lots est dit une fois : la durée monte au marché", () => {
    const d = lireDossier(europeen([lot(1, "A", { mois: "12" }), lot(2, "B", { mois: "12" }), lot(3, "C", { mois: "12" })]));
    assert.equal(d.duree, "12 mois");
    assert.deepEqual(d.lots.map((l) => l.duree), ["", "", ""]);
  });

  test("⚠️  une estimation n'est pas un plafond : l'avis écrit l'une, l'autre ou les deux — pour le marché comme pour un lot", () => {
    const estimation = (euros: string) => ({ "cbc:EstimatedOverallContractAmount": v(euros, { "@currencyID": "EUR" }) });
    // Le plafond d'un accord-cadre est rangé dans une extension, sous le même parent.
    const plafond = (euros: string) => ({ "ext:UBLExtensions": { "ext:UBLExtension": { "ext:ExtensionContent": { "efext:EformsExtension": { "efbc:FrameworkMaximumAmount": v(euros, { "@currencyID": "EUR" }) } } } } });
    const duMarche = (total: Record<string, unknown>) => {
      const corps = structuredClone(europeen([lot(1, "A"), lot(2, "B")])) as { EFORMS: { ContractNotice: { "cac:ProcurementProject": Record<string, unknown> } } };
      corps.EFORMS.ContractNotice["cac:ProcurementProject"]["cac:RequestedTenderTotal"] = total;
      return lireDossier(corps).montant;
    };
    assert.equal(duMarche(estimation("2800000")), "2 800 000 € estimés");
    assert.equal(duMarche(plafond("4000000")), "4 000 000 € au plus");
    assert.equal(duMarche({ ...estimation("2800000"), ...plafond("4000000") }), "2 800 000 € estimés, 4 000 000 € au plus");
    // Le même nombre aux deux endroits : c'est le plafond qu'on dit, lui engage.
    assert.equal(duMarche({ ...estimation("4000000"), ...plafond("4000000") }), "4 000 000 € au plus");

    const cadre = structuredClone(lot(1, "Fournitures de bureau")) as { "cac:ProcurementProject": Record<string, unknown> };
    cadre["cac:ProcurementProject"]["cac:RequestedTenderTotal"] = plafond("90000");
    const d = lireDossier(europeen([cadre, lot(2, "Papier", { euros: "30000" })]));
    assert.deepEqual(d.lots.map((l) => l.montant), ["90 000 € au plus", "30 000 € estimés"]);
    // Le plafond d'UN lot n'est pas le montant du marché.
    assert.equal(d.montant, "");
  });

  test("dans une tuile, le nombre en grand et sa précision en petit ; une fourchette reste entière", () => {
    assert.deepEqual(montantEnTuile("2 800 000 € estimés, 4 000 000 € au plus"), { valeur: "2 800 000 €", precision: "estimés · 4 000 000 € au plus" });
    assert.deepEqual(montantEnTuile("12 500,50 € estimés"), { valeur: "12 500,50 €", precision: "estimés" });
    assert.deepEqual(montantEnTuile("90 000 CHF au plus"), { valeur: "90 000 CHF", precision: "au plus" });
    assert.deepEqual(montantEnTuile("entre 40 000 € et 120 000 €"), { valeur: "entre 40 000 € et 120 000 €", precision: "" });
    assert.deepEqual(montantEnTuile(""), { valeur: "", precision: "" });
  });

  test("⚠️  des critères qui changent d'un lot à l'autre restent sur leur lot, avec leur poids", () => {
    assert.deepEqual(dossier.criteres, []);
    assert.deepEqual(dossier.lots[0].criteres, [
      { nom: "Prix", poids: "50 %", detail: "Sur la décomposition du prix global.", type: "prix" },
      { nom: "Valeur technique", poids: "50 %", detail: "", type: "qualité" },
    ]);
    assert.deepEqual(dossier.lots[1].criteres.map((c) => c.poids), ["40 %", "60 %"]);
    // Les mêmes partout : ils montent au marché, et les lots n'en portent plus.
    const memes = lireDossier(europeen([lot(1, "A"), lot(2, "B")]));
    assert.deepEqual(memes.criteres.map((c) => `${c.nom} ${c.poids}`), ["Prix 60 %", "Valeur technique 40 %"]);
    assert.ok(memes.lots.every((l) => l.criteres.length === 0));
  });

  test("les pièces, les règles et les adresses", () => {
    assert.deepEqual(dossier.pieces, [{ libelle: "Attestation d'assurance décennale", quand: "candidature" }, { libelle: "Liste des travaux des cinq dernières années", quand: "candidature" }]);
    assert.deepEqual(dossier.conditions, [
      "Présentation par voie électronique : requise",
      "Variantes : non autorisées",
      "Validité de l'offre : 120 jours",
      "Le marché convient aussi aux petites et moyennes entreprises (PME)",
      "Offre possible sur 3 lots au plus",
      "1 lot au plus attribué à une même entreprise",
    ]);
    assert.deepEqual(dossier.liens, { documents: "https://marches.example/consultation/14", depot: "https://marches.example/depot/14", profil: "https://marches.example" });
    assert.equal(dossier.reference, "2026-TRVX-014");
    assert.deepEqual(dossier.aSavoir, ["Chantier en site occupé.", "Renouvellement : 2 fois au plus. Reconductible deux fois par période d'un an."]);
  });

  test("un seul lot : le marché n'est pas alloti, et tout ce que le lot porte vaut pour le marché", () => {
    const seul = lireDossier(europeen(lot(1, "Entretien des espaces verts", { euros: "74000", mois: "12" })));
    assert.deepEqual([seul.lots, seul.montant, seul.duree], [[], "74 000 € estimés", "12 mois"]);
    assert.equal(seul.criteres.length, 2);
    // Sans lots, les règles sur le nombre de lots n'ont pas de sens.
    assert.ok(!seul.conditions.some((c) => /lot/.test(c)), seul.conditions.join(" | "));
  });

  test("⚠️  le numéro d'un lot est celui de l'ACHETEUR ; un titre interminable tient en une ligne", () => {
    const d = lireDossier(europeen([lot(1, "Lot n°5 - Viandes fraîches"), lot(2, "Volailles", { interne: "7" }), lot(3, `Location de matériel ${"audiovisuel et électrique, ".repeat(12)}`)]));
    assert.deepEqual(d.lots.slice(0, 2).map((l) => l.titre), ["Lot n°5 - Viandes fraîches", "Lot 7 : Volailles"]);
    assert.ok(d.lots[2].titre.length <= 140 && d.lots[2].titre.endsWith("…"), d.lots[2].titre);
    assert.ok(d.lots[2].description.startsWith("Lot 3 : Location de matériel"));
  });

  test("un lien qui n'est pas une adresse web n'est pas un lien", () => {
    const corps = europeen(lot(1, "A")) as { EFORMS: { ContractNotice: Record<string, unknown> } };
    corps.EFORMS.ContractNotice["cac:ContractingParty"] = { "cbc:BuyerProfileURI": "javascript:alert(1)", "cac:Party": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" } } };
    assert.equal(lireDossier(corps).liens.profil, "");
  });
});

describe("le dossier d'un avis national", () => {
  const dossier = lireDossier(NATIONAL);

  test("l'acheteur, son contact, la date limite telle qu'écrite", () => {
    assert.deepEqual(dossier.acheteur, { nom: "Commune des Deux Marées", siret: "21140000000019", adresse: "14000 Port-Inventé", site: "" });
    assert.deepEqual(dossier.contact, { nom: "Service de la commande publique", fonction: "", courriel: "marches@deux-marees.example", telephone: "02 61 91 00 22" });
    assert.deepEqual(dossier.echeance, { jour: "2026-11-06", heure: "12:00" });
    assert.deepEqual([dossier.reference, dossier.duree, dossier.lieu, dossier.montant], ["2026-SERV-22", "36 mois", "Port-Inventé", "entre 40 000 € et 120 000 €"]);
  });

  test("le montant : une estimation, une fourchette, ou la seule borne haute", () => {
    const avec = (valeurEstimee: unknown) => {
      const corps = structuredClone(NATIONAL) as { FNSimple: { initial: { natureMarche: Record<string, unknown> } } };
      corps.FNSimple.initial.natureMarche.valeurEstimee = valeurEstimee;
      return lireDossier(corps).montant;
    };
    assert.equal(avec({ "@devise": "EUR", valeur: "90000" }), "90 000 € estimés");
    assert.equal(avec({ "@devise": "EUR", fourchette: { valeurHaute: "120000" } }), "120 000 € au plus");
    assert.equal(avec({}), "");
  });

  test("un texte libre de trois mille caractères : le début, et l'avis officiel a la suite", () => {
    const corps = structuredClone(NATIONAL) as { FNSimple: { initial: { informComplementaire: Record<string, unknown> } } };
    corps.FNSimple.initial.informComplementaire.autresInformComplementaire = "Le titulaire s'engage. ".repeat(140);
    const [texte] = lireDossier(corps).aSavoir;
    assert.ok(texte.length < 940 && texte.endsWith("… (suite dans l'avis)"), `${texte.length} caractères`);
  });

  test("⚠️  la visite obligatoire est dite, avec son détail", () => {
    assert.equal(dossier.visite, "Visite obligatoire — Visite des sites le mardi, sur rendez-vous.");
    const sans = structuredClone(NATIONAL) as { FNSimple: { initial: Record<string, unknown> } };
    sans.FNSimple.initial.informComplementaire = { non: "" };
    assert.equal(lireDossier(sans).visite, "");
  });

  test("⚠️  les règles : « l'acheteur exige des variantes : Non » — pas « variantes interdites »", () => {
    assert.deepEqual(dossier.conditions, [
      "L'acheteur exige la présentation de variantes : Non",
      "Possibilité d'attribution sans négociation : Oui",
      "Présentation des offres par catalogue électronique : Interdite",
    ]);
  });

  test("les conditions de participation, les critères et les lots", () => {
    assert.deepEqual(dossier.pieces.map((p) => p.libelle), [
      "Aptitude à exercer l'activité professionnelle : Inscription au registre du commerce",
      "Capacité économique et financière : Chiffre d'affaires des trois derniers exercices",
      "Capacités techniques et professionnelles : Références de moins de trois ans",
    ]);
    assert.deepEqual(dossier.criteres, [{ nom: "Prix 60 %, valeur technique 40 %", poids: "", detail: "" }]);
    assert.deepEqual(dossier.lots.map((l) => [l.titre, l.montant, l.lieu]), [["Lot 1 Tonte des stades", "21 580 € estimés", "Stade municipal"], ["Lot 2 Taille des haies", "", "Centre-bourg"]]);
    assert.deepEqual(dossier.liens, { documents: "https://marches.example/consultation/22", depot: "", profil: "https://marches.example" });
    assert.deepEqual(dossier.aSavoir, ["Marché reconductible deux fois."]);
  });
});

describe("le dossier d'un avis adapté", () => {
  const dossier = lireDossier(ADAPTE);

  test("l'acheteur, et le correspondant que l'avis nomme", () => {
    assert.deepEqual(dossier.acheteur, { nom: "Commune de Saint-Exemple-sur-Mer", siret: "", adresse: "1 rue de l'Église, 14000 SAINT-EXEMPLE-SUR-MER", site: "https://saint-exemple.example" });
    assert.deepEqual(dossier.contact, { nom: "M. Dominique Exemple", fonction: "Secrétaire de mairie", courriel: "mairie@saint-exemple.example", telephone: "02 61 91 00 21" });
  });

  test("les pièces disent quand les produire ; ce que l'acheteur a ajouté de sa main y figure", () => {
    assert.deepEqual(dossier.pieces, [
      { libelle: "Formulaire DC1 — lettre de candidature, habilitation du mandataire", quand: "candidature" },
      { libelle: "Formulaire DC2 — déclaration du candidat", quand: "candidature" },
      { libelle: "Liste des travaux des cinq dernières années, avec attestations de bonne exécution", quand: "candidature" },
      { libelle: "Qualification Qualibat 3511 ou équivalent", quand: "candidature" },
      { libelle: "Attestations et certificats fiscaux et sociaux", quand: "attribution" },
    ]);
  });

  test("les critères pondérés, les règles, la durée, le lieu", () => {
    assert.deepEqual(dossier.criteres, [{ nom: "Prix", poids: "60 %", detail: "" }, { nom: "Valeur technique", poids: "40 %", detail: "" }]);
    assert.deepEqual(dossier.conditions, ["Refus des variantes", "Possibilité de présenter une offre pour l'ensemble des lots", "Validité de l'offre : 120 jours"]);
    assert.deepEqual([dossier.duree, dossier.lieu, dossier.reference], ["2 mois", "12 rue des Écoles, 14000 Saint-Exemple-sur-Mer", "2026-ECOLE-03"]);
    assert.deepEqual(dossier.lots.map((l) => l.titre), ["Lot 1 : Fenêtres", "Lot 2 : Portes"]);
    assert.deepEqual(dossier.dates, [{ libelle: "Début prévu", quand: "21/12/2026" }]);
    assert.deepEqual(dossier.aSavoir, ["Les offres sont remises sur le profil d'acheteur.", "Groupement : Groupement solidaire"]);
    assert.deepEqual(dossier.liens, { documents: "", depot: "", profil: "https://marches.example" });
  });

  test("⚠️  des critères renvoyés au cahier des charges : la phrase du formulaire, quelle que soit l'écriture de la case", () => {
    // Les quatre écritures relevées pour une même case cochée : lue par sa seule première forme, le critère disparaissait du dossier.
    for (const ecriture of ["", {}, { "@xsi:type": "xs:string" }, { "@ns2:type": "ns4:boolean", "#text": "true" }]) {
      const renvoi = structuredClone(ADAPTE) as { MAPA: { initial: Record<string, unknown> } };
      renvoi.MAPA.initial.criteres = { critereCDC: ecriture };
      assert.deepEqual(
        lireDossier(renvoi).criteres.map((c) => c.nom),
        ["offre économiquement la plus avantageuse appréciée en fonction des critères énoncés dans le cahier des charges (règlement de la consultation, lettre d'invitation ou document descriptif)"],
        JSON.stringify(ecriture),
      );
    }
  });

  test("une durée écrite en jours reste en jours", () => {
    const enJours = (nbJours: string) => {
      const corps = structuredClone(ADAPTE) as { MAPA: { initial: Record<string, unknown> } };
      corps.MAPA.initial.duree = { nbJours };
      return lireDossier(corps).duree;
    };
    assert.deepEqual([enJours("45"), enJours("1")], ["45 jours", "1 jour"]);
  });
});

describe("le dossier ne casse jamais la page", () => {
  test("un corps vide, illisible ou d'une forme inconnue rend un dossier vide", () => {
    for (const corps of [null, undefined, "texte", [], {}, { EFORMS: null }, { EFORMS: { ContractNotice: "x" } }, { MAPA: 3 }, { FNSimple: [] }, { autre: { a: 1 } }]) {
      const d = lireDossier(corps);
      assert.deepEqual({ ...d, formulaire: "inconnu" }, DOSSIER_VIDE, JSON.stringify(corps));
    }
  });

  test("⚠️  une lecture qui échoue en chemin rend un dossier vide, pas une erreur", () => {
    for (const racine of ["EFORMS", "FNSimple", "MAPA"] as const) {
      // Une forme que le code n'attend pas : ici, un champ qui lève à la lecture.
      const piege = Object.defineProperty({}, "avis", { enumerable: true, get: () => { throw new Error("forme jamais vue"); } });
      assert.deepEqual(lireDossier({ [racine]: piege }), { ...DOSSIER_VIDE, formulaire: racine });
    }
  });

  test("un contact sans rien dedans n'est pas un contact", () => {
    assert.equal(lireDossier({ FNSimple: { initial: { communication: { urlProfilAch: "https://marches.example" } } } }).contact, null);
    assert.equal(lireDossier({ MAPA: { organisme: { coord: { url: "https://mairie.example" } } } }).contact, null);
  });

  test("⚠️  le contact n'existe QUE dans le dossier : le texte envoyé au modèle ne le porte pas", () => {
    for (const corps of [europeen(lot(1, "A")), NATIONAL, ADAPTE]) {
      const texte = texteDuCorps(corps);
      for (const interdit of ["Camille", "Dominique", "Service de la commande publique", "@", "02 61 91", "Secrétaire de mairie"]) assert.ok(!texte.includes(interdit), `« ${interdit} » ne doit pas partir au modèle`);
      assert.ok(lireDossier(corps).contact?.courriel.includes("@"));
    }
  });
});

describe("les étapes de la réponse", () => {
  const annonce = lireAnnonce({ idweb: "26-90004", objet: "Réhabilitation de l'ancienne mairie", nomacheteur: "Commune de Bourg-Témoin", datelimitereponse: "2026-11-19T10:00:00+00:00", famille: "JOUE", url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-90004" })!;
  const dossier = lireDossier(europeen([lot(1, "Charpente", { prix: "50" }), lot(2, "Menuiseries", { prix: "40" })]));
  const etapes = (d = dossier, aujourdHui = "2026-10-12", a = annonce) => etapesDeReponse({ dossier: d, annonce: a, aujourdHui });
  const jours = (liste: Etape[]) => Object.fromEntries(liste.map((e) => [e.cle, e.echeance]));

  test("sept étapes, datées à rebours de la date limite — comme convenu avec le propriétaire", () => {
    assert.deepEqual(jours(etapes()), {
      dossier: "2026-10-13", // demain
      decision: "2026-10-15", // sous trois jours
      questions: "2026-11-07", // J-12
      pieces: "2026-11-13", // J-6
      offre: "2026-11-16", // J-3
      depot: "2026-11-18", // la veille
      resultat: "2026-12-19", // un mois après
    });
    assert.deepEqual(etapes().map((e) => e.priorite), ["Medium", "High", "Medium", "Medium", "Medium", "High", "Low"]);
  });

  test("la visite n'est une étape que si l'avis la rend obligatoire", () => {
    assert.ok(!etapes().some((e) => e.cle === "visite"));
    const avecVisite = etapes(lireDossier(NATIONAL));
    assert.deepEqual(avecVisite.map((e) => e.cle), ["dossier", "decision", "visite", "questions", "pieces", "offre", "depot", "resultat"]);
    assert.ok(avecVisite[2].detail.startsWith("Visite obligatoire — Visite des sites le mardi"));
  });

  test("⚠️  le jour limite écrit dans l'avis l'emporte sur celui de la liste", () => {
    // La liste dit le 19 novembre ; le corps de cet avis national écrit le 6.
    assert.equal(jours(etapes(lireDossier(NATIONAL))).depot, "2026-11-05");
    // Sans date dans le corps, c'est celle de la liste.
    assert.equal(jours(etapes(DOSSIER_VIDE)).depot, "2026-11-18");
  });

  test("le détail de chaque étape vient de l'avis", () => {
    const parCle = Object.fromEntries(etapes().map((e) => [e.cle, e.detail]));
    assert.ok(parCle.dossier.endsWith("Où : https://marches.example/consultation/14"));
    assert.ok(parCle.decision.includes("• Lots : 2") && parCle.decision.includes("• Variantes : non autorisées"));
    assert.ok(parCle.pieces.includes("• Attestation d'assurance décennale") && parCle.pieces.includes("Le règlement de la consultation fait foi."));
    // Des critères différents selon le lot : ceux du premier, et on le dit.
    assert.ok(parCle.offre.includes("(premier lot ; les autres sont dans le dossier)") && parCle.offre.includes("• Prix — 50 %"));
    assert.ok(parCle.depot.includes("Date limite : 19/11/2026 à 12:00 (heure écrite dans l'avis)."));
    assert.ok(parCle.depot.includes("Présentation par voie électronique : requise") && parCle.depot.includes("Où : https://marches.example/depot/14"));
    // Une échéance qui n'est qu'un rappel le dit : la vraie date est au règlement.
    assert.ok(parCle.questions.includes("cette échéance-ci n'est qu'un rappel"));
  });

  test("⚠️  les pièces dues seulement si l'on est retenu sont dites à part de celles de la candidature", () => {
    const detail = etapes(lireDossier(ADAPTE)).find((e) => e.cle === "pieces")!.detail;
    const [candidature, siRetenu] = detail.split("Seulement si vous êtes retenu :");
    assert.ok(candidature.includes("• Formulaire DC1") && candidature.includes("• Qualification Qualibat 3511 ou équivalent"));
    assert.ok(!candidature.includes("Attestations et certificats fiscaux"), "une pièce due après l'attribution n'est pas à réunir pour la candidature");
    assert.ok(siRetenu.includes("• Attestations et certificats fiscaux et sociaux"));
  });

  test("un avis muet renvoie au règlement de la consultation, il n'invente pas de liste", () => {
    const parCle = Object.fromEntries(etapes(DOSSIER_VIDE).map((e) => [e.cle, e.detail]));
    assert.ok(parCle.pieces.startsWith("L'avis renvoie au règlement de la consultation"));
    assert.ok(parCle.offre.startsWith("L'avis n'écrit pas les critères"));
    assert.ok(parCle.dossier.endsWith(`Où : ${annonce.url}`));
    // La liste ne sait pas l'heure d'un avis européen : l'étape le dit.
    assert.ok(parCle.depot.includes("Date limite : 19/11/2026 — l'heure exacte est sur l'avis officiel."));
  });

  test("⚠️  un délai court tasse les rappels : jamais avant aujourd'hui, jamais après la veille, toujours dans l'ordre", () => {
    for (const aujourdHui of ["2026-11-10", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"]) {
      const liste = etapes(dossier, aujourdHui);
      const avant = liste.filter((e) => e.cle !== "resultat");
      const veille = aujourdHui >= "2026-11-18" ? aujourdHui : "2026-11-18";
      for (const e of avant) assert.ok(e.echeance >= aujourdHui && e.echeance <= veille, `${aujourdHui} : ${e.cle} le ${e.echeance}`);
      assert.deepEqual(avant.map((e) => e.echeance), [...avant.map((e) => e.echeance)].sort(), aujourdHui);
      assert.equal(avant.at(-1)?.cle, "depot");
      assert.equal(avant.at(-1)?.echeance, veille);
    }
  });

  test("un marché déjà clos : il ne reste qu'à en attendre l'issue", () => {
    assert.deepEqual(etapes(dossier, "2026-11-20").map((e) => [e.cle, e.echeance]), [["resultat", "2026-12-19"]]);
  });

  test("sans aucune date limite, un plan sur trois semaines", () => {
    const sansDate = { ...annonce, jourLimite: null, heureLimite: null, limite: null };
    const liste = etapes(DOSSIER_VIDE, "2026-10-12", sansDate);
    assert.deepEqual([jours(liste).depot, jours(liste).resultat], ["2026-11-01", "2026-11-11"]);
    assert.ok(liste.find((e) => e.cle === "depot")!.detail.startsWith("L'avis n'écrit pas de date limite"));
  });

  test("le titre d'une relance tient en 140 caractères, et dit de quel acheteur il s'agit", () => {
    assert.equal(etapes()[1].titre, "Décider : on y va ? — Commune de Bourg-Témoin");
    const long = { ...dossier, acheteur: { ...dossier.acheteur, nom: "Syndicat intercommunal ".repeat(12) } };
    for (const e of etapes(long)) assert.ok(e.titre.length <= 140 && e.titre.includes(" — Syndicat intercommunal"), e.titre);
    assert.equal(etapes({ ...dossier, acheteur: { ...dossier.acheteur, nom: "" } }, "2026-10-12", { ...annonce, acheteur: "" })[0].titre, "Récupérer le dossier de consultation");
  });

  test("un jour illisible ne produit aucune étape", () => {
    for (const faux of ["", "demain", "2026-13-45", "12/10/2026"]) assert.deepEqual(etapes(dossier, faux), []);
  });
});

/** Un CRM de papier : il note ce qu'on lui demande d'écrire, et refuse ce qu'on lui dit de refuser. */
function crm(options: { connues?: string[]; refuse?: (doctype: string, doc: Record<string, unknown>, rang: number) => boolean } = {}) {
  const ecrits: { doctype: string; doc: Record<string, unknown> }[] = [];
  const lus: { doctype: string; filtres: Record<string, unknown> }[] = [];
  const demandes: Record<string, number> = {};
  const ecritures: Ecritures = {
    lister: async (doctype, o) => {
      lus.push({ doctype, filtres: o.filtres });
      return (options.connues ?? []).map((name) => ({ name }));
    },
    creer: async (doctype, doc) => {
      // Le rang d'une DEMANDE, pas d'une réussite : une étape refusée ne décale pas les suivantes.
      const rang = (demandes[doctype] = (demandes[doctype] ?? -1) + 1);
      if (options.refuse?.(doctype, doc, rang)) throw new Error(`${doctype} refusé`);
      ecrits.push({ doctype, doc });
      return { name: doctype === "CRM Deal" ? "CRM-DEAL-2026-00042" : doctype === "CRM Organization" ? "Commune de Bourg-Témoin" : `${doctype}-${rang + 1}` };
    },
  };
  return { ecritures, ecrits, lus };
}

describe("« Suivre » : ce qui s'écrit dans le CRM, et dans quel ordre", () => {
  const annonce = lireAnnonce({ idweb: "26-90004", objet: "Réhabilitation <de> l'ancienne mairie", nomacheteur: "Commune de Bourg-Témoin", datelimitereponse: "2026-11-19T10:00:00+00:00", famille: "JOUE" })!;
  const etapes = etapesDeReponse({ dossier: lireDossier(europeen(lot(1, "Charpente"))), annonce, aujourdHui: "2026-10-12" });

  test("l'acheteur au carnet, l'affaire, sa note, puis une relance par étape — rattachée à l'affaire", async () => {
    const { ecritures, ecrits, lus } = crm();
    const cree = await creerLAffaire(annonce, etapes, ecritures);
    assert.deepEqual(cree, { affaire: "CRM-DEAL-2026-00042", noteRefusee: false, etapesCreees: 7, etapesRefusees: 0 });
    assert.deepEqual(lus, [{ doctype: "CRM Organization", filtres: { organization_name: "Commune de Bourg-Témoin" } }]);
    assert.deepEqual(ecrits.map((e) => e.doctype), ["CRM Organization", "CRM Deal", "FCRM Note", ...Array(7).fill("CRM Task")]);
    assert.deepEqual(ecrits[1].doc, { organization: "Commune de Bourg-Témoin", status: "Qualification", next_step: "Répondre à l'appel d'offres avant le 19 nov.", expected_closure_date: "2026-11-19" });
    const relances = ecrits.filter((e) => e.doctype === "CRM Task").map((e) => e.doc);
    assert.deepEqual(relances.map((r) => [r.due_date, r.priority, r.status]), etapes.map((e) => [e.echeance, e.priorite, "Todo"]));
    assert.ok(relances.every((r) => r.reference_doctype === "CRM Deal" && r.reference_docname === "CRM-DEAL-2026-00042" && String(r.title).length <= 140));
    // Le détail d'une étape vient de l'avis : il entre ÉCHAPPÉ dans un champ que Frappe affiche en HTML.
    assert.equal(relances[0].description, "<p>Télécharger le dossier de consultation : règlement, cahiers des charges, bordereau de prix.</p><p>Où : https://marches.example/consultation/14</p>");
    assert.ok(String(ecrits[2].doc.content).includes("&lt;de&gt;"));
  });

  test("un acheteur déjà au carnet n'y est pas inscrit deux fois", async () => {
    const { ecritures, ecrits } = crm({ connues: ["Commune de Bourg-Témoin"] });
    await creerLAffaire(annonce, [], ecritures);
    assert.deepEqual(ecrits.map((e) => e.doctype), ["CRM Deal", "FCRM Note"]);
    assert.equal(ecrits[0].doc.organization, "Commune de Bourg-Témoin");
  });

  test("⚠️  une note ou une étape refusée ne défait pas l'affaire : elle existe, et on compte ce qui manque", async () => {
    const { ecritures, ecrits } = crm({ refuse: (doctype, _doc, rang) => doctype === "FCRM Note" || (doctype === "CRM Task" && (rang === 1 || rang === 4)) });
    const cree = await creerLAffaire(annonce, etapes, ecritures);
    // Deux refus, et les étapes suivantes ont quand même été tentées : l'une ne dépend pas de l'autre.
    assert.deepEqual(cree, { affaire: "CRM-DEAL-2026-00042", noteRefusee: true, etapesCreees: 5, etapesRefusees: 2 });
    assert.equal(ecrits.filter((e) => e.doctype === "CRM Task").length, 5);
    assert.equal(reserveDuSuivi(cree), "L'affaire est créée ; 2 étapes sur 7 n'ont pas pu être ajoutées.");
  });

  test("⚠️  si l'affaire elle-même est refusée, rien d'autre ne s'écrit — et l'erreur remonte", async () => {
    const { ecritures, ecrits } = crm({ refuse: (doctype) => doctype === "CRM Deal" });
    await assert.rejects(() => creerLAffaire(annonce, etapes, ecritures), /CRM Deal refusé/);
    assert.deepEqual(ecrits.map((e) => e.doctype), ["CRM Organization"]);
  });

  test("ce que Frappe borne à 140 caractères l'est avant de partir : le nom de l'acheteur, le titre d'une relance", async () => {
    // Mesuré sur un vrai Frappe : un texte de 150 caractères dans un tel champ fait refuser le document entier.
    const { ecritures, ecrits, lus } = crm();
    await creerLAffaire({ ...annonce, acheteur: "Syndicat intercommunal ".repeat(14) }, [{ ...etapes[0], titre: "T".repeat(300) }], ecritures);
    assert.equal(String(lus[0].filtres.organization_name).length, 140);
    assert.equal(String(ecrits[0].doc.organization_name).length, 140);
    assert.equal(String(ecrits.at(-1)!.doc.title).length, 140);
  });

  test("un avis sans acheteur ni date limite : une affaire quand même, sans échéance", async () => {
    const { ecritures, ecrits } = crm();
    await creerLAffaire(lireAnnonce({ idweb: "26-90005", objet: "Entretien" })!, [], ecritures);
    assert.deepEqual(ecrits[0].doc, { organization_name: "Acheteur public" });
    assert.deepEqual(ecrits[1].doc, { organization: "Commune de Bourg-Témoin", status: "Qualification", next_step: "Répondre à l'appel d'offres" });
  });
});

describe("« Suivre », du clic à la décision enregistrée", () => {
  // Une date limite dans quarante jours, quel que soit le jour où l'essai tourne : le repli date ses étapes d'après l'horloge.
  const dansQuaranteJours = new Date(Date.now() + 40 * 86_400_000).toISOString();
  const annonce = lireAnnonce({ idweb: "26-90004", objet: "Réhabilitation de l'ancienne mairie", nomacheteur: "Commune de Bourg-Témoin", datelimitereponse: dansQuaranteJours, famille: "JOUE" })!;
  const lues = etapesDeReponse({ dossier: lireDossier(NATIONAL), annonce: { ...annonce, jourLimite: "2026-11-06" }, aujourdHui: "2026-10-12" });

  /** Le réseau de papier : il note les appels à NOS routes, et répond ce qu'on lui dit. */
  async function avecLeReseau(repondre: (url: string) => { status: number; corps: unknown }, faire: (appels: { url: string; corps: unknown }[]) => Promise<void>): Promise<void> {
    const appels: { url: string; corps: unknown }[] = [];
    const vrai = globalThis.fetch;
    globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entree);
      appels.push({ url, corps: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      const { status, corps } = repondre(url);
      return new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    try {
      await faire(appels);
    } finally {
      globalThis.fetch = vrai;
    }
  }
  const tout = (url: string) => (url.includes("/avis/") ? { status: 200, corps: { etapes: lues } } : { status: 200, corps: { ok: true } });

  test("l'avis est relu pour ses étapes ; la décision part APRÈS l'affaire, et porte son nom", async () => {
    const { ecritures, ecrits } = crm();
    await avecLeReseau(tout, async (appels) => {
      const cree = await suivreLeMarche(annonce, undefined, ecritures);
      assert.deepEqual(appels.map((a) => a.url), ["/api/crm/marches/avis/26-90004", "/api/crm/marches/suivis"]);
      assert.deepEqual(appels[1].corps, { annonce: "26-90004", etat: "suivie", affaire: "CRM-DEAL-2026-00042", limite: annonce.limite });
      assert.equal(cree.etapesCreees, 8);
      assert.deepEqual(ecrits.filter((e) => e.doctype === "CRM Task").map((e) => e.doc.title), lues.map((e) => e.titre));
    });
  });

  test("les étapes que l'écran montre déjà ne sont pas relues", async () => {
    const { ecritures } = crm();
    await avecLeReseau(tout, async (appels) => {
      await suivreLeMarche(annonce, lues.slice(0, 3), ecritures);
      assert.deepEqual(appels.map((a) => a.url), ["/api/crm/marches/suivis"]);
    });
  });

  test("⚠️  si l'avis ne se relit pas, le marché est suivi quand même — avec ses étapes, datées d'après la liste", async () => {
    // Le BOAMP en panne, une réponse sans étapes, une réponse illisible — et une erreur qui porterait des étapes : on ne s'y fie pas.
    for (const panne of [{ status: 503, corps: { error: "boamp_indisponible" } }, { status: 200, corps: { etapes: [] } }, { status: 200, corps: "pas un objet" }, { status: 500, corps: { etapes: lues } }]) {
      const { ecritures, ecrits } = crm();
      await avecLeReseau((url) => (url.includes("/avis/") ? panne : { status: 200, corps: { ok: true } }), async (appels) => {
        const cree = await suivreLeMarche(annonce, undefined, ecritures);
        // Sans le corps de l'avis, pas de visite : sept étapes, et la dernière avant le résultat est le dépôt, la veille.
        assert.equal(cree.etapesCreees, 7, JSON.stringify(panne));
        assert.equal(ecrits.filter((e) => e.doctype === "CRM Task").at(-2)?.doc.title, "Déposer l'offre sur la plateforme — Commune de Bourg-Témoin");
        assert.equal(appels.at(-1)?.url, "/api/crm/marches/suivis");
      });
    }
  });

  test("⚠️  une affaire que le CRM refuse ne laisse pas derrière elle une annonce « suivie »", async () => {
    const { ecritures } = crm({ refuse: (doctype) => doctype === "CRM Deal" });
    await avecLeReseau(tout, async (appels) => {
      await assert.rejects(() => suivreLeMarche(annonce, lues, ecritures), /CRM Deal refusé/);
      assert.deepEqual(appels, []);
    });
  });

  test("une décision que le serveur refuse se dit : l'écran ne fait pas comme si de rien n'était", async () => {
    const { ecritures } = crm();
    await avecLeReseau((url) => (url.includes("/suivis") ? { status: 503, corps: {} } : tout(url)), async () => {
      await assert.rejects(() => suivreLeMarche(annonce, lues, ecritures), /La décision n'a pas été enregistrée/);
    });
  });
});

describe("ce que « Suivre » dit quand tout n'a pas pu s'écrire", () => {
  const cree = { affaire: "CRM-DEAL-2026-00042", noteRefusee: false, etapesCreees: 7, etapesRefusees: 0 };

  test("tout y est : rien à dire", () => {
    assert.equal(reserveDuSuivi(cree), undefined);
  });

  test("des étapes refusées, la note refusée : l'affaire existe, et on dit ce qui manque", () => {
    assert.equal(reserveDuSuivi({ ...cree, etapesCreees: 0, etapesRefusees: 7 }), "L'affaire est créée, mais ses étapes n'ont pas pu être ajoutées aux relances.");
    assert.equal(reserveDuSuivi({ ...cree, etapesCreees: 6, etapesRefusees: 1 }), "L'affaire est créée ; 1 étape sur 7 n'a pas pu être ajoutée.");
    assert.equal(reserveDuSuivi({ ...cree, etapesCreees: 5, etapesRefusees: 2 }), "L'affaire est créée ; 2 étapes sur 7 n'ont pas pu être ajoutées.");
    assert.equal(reserveDuSuivi({ ...cree, noteRefusee: true }), "L'affaire est créée, mais sa note n'a pas pu être ajoutée.");
  });
});

describe("le dossier, lu dans le code", () => {
  test("la route du dossier passe par la garde, lit l'avis sans le garder, et n'appelle aucun modèle", () => {
    const route = source("src/app/api/crm/marches/avis/[id]/route.ts");
    assert.ok(route.indexOf("await gardeDesMarches(") < route.indexOf("identifiantValide(id)") && route.indexOf("identifiantValide(id)") < route.indexOf("annonceEntiere(id)"));
    assert.ok(!/callLlm|debitCredits|RateLimit\(/.test(route), "le dossier est gratuit, et ne se bride pas : c'est une page qu'on ouvre");
    // Le corps de l'avis ne sert qu'à être lu : seul le dossier rangé part au navigateur.
    assert.equal(route.match(/entiere\.corps/g)?.length, 1);
    assert.match(route, /lireDossier\(entiere\.corps\)/);
    assert.ok(!/from "@\/lib\/db/.test(source("src/lib/marches/dossier.ts")) && !/from "@\/lib\/db/.test(source("src/lib/marches/etapes.ts")));
  });

  test("la page du dossier tient les mêmes portes que la liste", () => {
    const page = source("src/app/crm/marches/[id]/page.tsx");
    assert.match(page, /!marchesOuvertsA\(session\.tenantId\) \|\| !identifiantValide\(id\)\) notFound\(\)/);
    assert.match(page, /pageAutorisee\(refusees, "crm", "affaires"\)\) notFound\(\)/);
  });

  test("⚠️  « Suivre » pose les étapes APRÈS l'affaire, l'une après l'autre, et n'en défait rien si l'une est refusée", () => {
    const suivre = source("src/lib/marches/suivre.ts");
    const [affaire, note, relance] = ['ecritures.creer("CRM Deal"', 'ecritures.creer("FCRM Note"', 'ecritures.creer("CRM Task"'].map((m) => suivre.indexOf(m));
    assert.ok(affaire > 0 && note > affaire && relance > note);
    // Le détail vient de l'avis : il est échappé avant d'entrer dans un champ que Frappe affiche en HTML.
    assert.match(suivre, /description: enHtml\(etape\.detail\)/);
    assert.match(suivre, /reference_doctype: "CRM Deal",\s+reference_docname: affaire\.name/);
    assert.ok(!/supprimerDocument|Promise\.all/.test(suivre));
  });

  test("la liste et le dossier font les mêmes gestes", () => {
    for (const ecran of ["src/components/crm/marches/marches-publics.tsx", "src/components/crm/marches/dossier-du-marche.tsx"]) {
      const code = source(ecran);
      for (const geste of ["suivreLeMarche(", "demanderResume(", "enregistrerDecision("]) assert.ok(code.includes(geste), `${ecran} : ${geste}`);
      assert.ok(!code.includes('fetch("/api/crm/marches/resume"') && !code.includes('fetch("/api/crm/marches/suivis"'), ecran);
    }
  });

  test("la fiche d'une affaire mène au dossier de son marché, et se tait si elle n'en vient pas", () => {
    const fiche = source("src/components/crm/fiche.tsx");
    // Montée seulement là où la fonction est ouverte : ailleurs, chaque fiche d'affaire ferait un appel refusé.
    assert.match(fiche, /\{marches \? <MarcheDeLAffaire affaire=\{nom\} \/> : null\}/);
    assert.match(fiche, /marches = false,/);
    // L'ouverture est lue une fois par la page, pour la fiche d'affaire comme pour « Compléter ».
    const page = source("src/app/crm/[ressource]/[id]/page.tsx");
    assert.match(page, /const ouvert = session \? marchesOuvertsA\(session\.tenantId\) : false;/);
    assert.match(page, /marches=\{ouvert\}/);
    assert.match(fiche, /if \(!marche\) return null;/);
    const route = source("src/app/api/crm/marches/suivis/route.ts");
    assert.equal(route.match(/await gardeDesMarches\(/g)?.length, 2, "lire le marché d'une affaire passe par la même garde qu'en décider");
  });
});

describe("l'intitulé que l'avis se donne, entier — la liste du BOAMP le coupe", () => {
  test("lu dans les trois formes d'avis", () => {
    assert.equal(lireDossier(europeen([lot(1, "A")])).intitule, "Réhabilitation de l'ancienne mairie");
    assert.equal(lireDossier(NATIONAL).intitule, "Entretien des espaces verts");
    assert.equal(lireDossier(ADAPTE).intitule, "Remplacement des menuiseries de l'école");
  });

  test("un avis sans intitulé, ou d'une forme inconnue : vide, jamais une erreur", () => {
    assert.equal(DOSSIER_VIDE.intitule, "");
    assert.equal(lireDossier({ autre: {} }).intitule, "");
    const sans = structuredClone(NATIONAL) as { FNSimple: { initial: { natureMarche: Record<string, unknown> } } };
    delete sans.FNSimple.initial.natureMarche.intitule;
    assert.equal(lireDossier(sans).intitule, "");
  });

  test("un intitulé interminable est borné : il part au modèle et s'affiche sur la page", () => {
    const long = structuredClone(NATIONAL) as { FNSimple: { initial: { natureMarche: Record<string, unknown> } } };
    long.FNSimple.initial.natureMarche.intitule = "Entretien des espaces verts ".repeat(200);
    const lu = lireDossier(long).intitule;
    assert.ok(lu.length <= 1_225 && lu.startsWith("Entretien des espaces verts Entretien") && lu.endsWith("… (suite dans l'avis)"));
  });

  test("l'intitulé n'est pas la description : celle d'un avis national qui ne fait que le redire reste vide", () => {
    const redit = structuredClone(NATIONAL) as { FNSimple: { initial: { natureMarche: Record<string, unknown> } } };
    redit.FNSimple.initial.natureMarche.description = "Entretien des espaces verts";
    const d = lireDossier(redit);
    assert.deepEqual([d.intitule, d.description], ["Entretien des espaces verts", ""]);
  });
});

describe("le lieu d'un avis national, sans le code européen de sa zone", () => {
  test("« FRD22 - Seine-Maritime, Le Havre » : le code s'en va, le nom reste", () => {
    assert.equal(sansCodeDeZone("FRD22 - Seine-Maritime, Le Havre"), "Seine-Maritime, Le Havre");
    assert.equal(sansCodeDeZone("FR101 – Paris"), "Paris");
    assert.equal(sansCodeDeZone("FRK26 : Rhône, Lyon"), "Rhône, Lyon");
    assert.equal(sansCodeDeZone("FRD - Normandie"), "Normandie");
  });

  test("⚠️  ce qui n'est pas ce code reste entier : une ville, un sigle dans la phrase, un code seul", () => {
    for (const lieu of ["Port-Inventé", "Le Havre - quai Colbert", "ZA - Les Hauts", "Site ERDF - Caen", "FRD22", "FRD22 - ", "Fréjus - centre", "CHU - Rouen", "FRET - Gare de triage", "FRD222 - Trop long", ""]) {
      assert.equal(sansCodeDeZone(lieu), lieu, lieu);
    }
  });

  test("le lecteur de l'avis national l'applique", () => {
    const corps = structuredClone(NATIONAL) as { FNSimple: { initial: { natureMarche: Record<string, unknown> } } };
    corps.FNSimple.initial.natureMarche.lieuExecution = "FRD11 - Calvados, Port-Inventé";
    assert.equal(lireDossier(corps).lieu, "Calvados, Port-Inventé");
  });
});
