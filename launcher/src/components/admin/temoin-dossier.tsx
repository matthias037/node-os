"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";

import { VueDeLAcheteur, VueDuCarnet, type DonneesDeLAcheteur, type EtatDuCarnet, type PhaseDeLAcheteur } from "@/components/crm/marches/acheteur-du-marche";
import type { EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { VueDuCourrier, type EtatDuCourrier } from "@/components/crm/marches/courrier-du-marche";
import { VueDuDossier, type DonneesDuDossier, type PhaseDuDossier } from "@/components/crm/marches/dossier-du-marche";
import { VueDuParcours } from "@/components/crm/marches/parcours";
import type { PhaseDesGagnantsCourts } from "@/components/crm/marches/tableau-de-bord";
import { Section } from "@/components/erp/section";
import { jourCourt } from "@/lib/marches/affichage";
import { lireAnnonce, urlDeLAvis } from "@/lib/marches/annonce";
import { lireResultat } from "@/lib/marches/attribution";
import { lireDossier } from "@/lib/marches/dossier";
import { etapesDeReponse, type Etape } from "@/lib/marches/etapes";
import type { ProfilMarches } from "@/lib/marches/profil";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import { appliquerLesSuites, type Suite } from "@/lib/marches/suites";
import { avancement, syntheseDeLAcheteur, type Avancement, type RelanceLue } from "@/lib/marches/tableau";
import { noter } from "@/lib/marches/tri";

/**
 * Le dossier d'un marché, sur la planche : l'écran RÉEL (`VueDuDossier`),
 * nourri de deux avis inventés — l'un dans la forme d'un avis européen, l'autre
 * dans celle d'un avis adapté — et de gestes qui n'écrivent nulle part.
 *
 * Tout est fictif : acheteurs, personnes, adresses, montants. La LECTURE, elle,
 * est la vraie : chaque corps passe par `lireDossier` et `etapesDeReponse`.
 */

const MENUISIER: ProfilMarches = { descripteurs: [222, 363, 414, 57], departements: ["14", "27", "50", "61", "76"], types: [], siege: "14" };
const MAINTENANT = new Date("2026-10-12T10:00:00+02:00");
const AUJOURDHUI = "2026-10-12";

const v = (texte: string, attributs: Record<string, string> = {}) => ({ ...attributs, "#text": texte });
const poids = (nombre: string) => ({ "ext:UBLExtension": { "ext:ExtensionContent": { "efext:EformsExtension": { "efac:AwardCriterionParameter": { "efbc:ParameterCode": v("per-exa", { "@listName": "number-weight" }), "efbc:ParameterNumeric": nombre } } } } });
const critere = (type: string, nom: string, description: string, pourcent: string) => ({
  "cbc:AwardingCriterionTypeCode": v(type, { "@listName": "award-criterion-type" }),
  "cbc:Name": v(nom),
  "cbc:Description": v(description),
  "ext:UBLExtensions": poids(pourcent),
});
const lot = (numero: number, nom: string, euros: string, mois: string, prix: string) => ({
  "cbc:ID": v(`LOT-000${numero}`, { "@schemeName": "Lot" }),
  "cac:TenderingTerms": {
    "cbc:VariantConstraintCode": v("not-allowed", { "@listName": "permission" }),
    "cac:CallForTendersDocumentReference": { "cac:Attachment": { "cac:ExternalReference": { "cbc:URI": "https://marches.example/consultation/2026-014" } } },
    "cac:TenderRecipientParty": { "cbc:EndpointID": "https://marches.example/depot/2026-014" },
    "cac:TenderValidityPeriod": { "cbc:DurationMeasure": v("120", { "@unitCode": "DAY" }) },
    "cac:AwardingTerms": {
      "cac:AwardingCriterion": {
        "cac:SubordinateAwardingCriterion": [
          critere("price", "Prix", "Jugé sur la décomposition du prix global et forfaitaire.", prix),
          critere("quality", "Valeur technique", "Mémoire technique : moyens humains et matériels affectés au chantier, méthode, planning détaillé, gestion des déchets.", String(90 - Number(prix))),
          critere("quality", "Insertion professionnelle", "Heures d'insertion proposées au-delà du minimum du cahier des charges.", "10"),
        ],
      },
    },
    "efac:SelectionCriteria": [
      { "cbc:Description": v("Attestation d'assurance décennale en cours de validité") },
      { "cbc:Description": v("Liste des travaux exécutés au cours des cinq dernières années, appuyée d'attestations de bonne exécution") },
      { "cbc:Description": v("Déclaration concernant le chiffre d'affaires des trois derniers exercices") },
    ],
  },
  "cac:TenderingProcess": {
    "cbc:SubmissionMethodCode": v("required", { "@listName": "esubmission" }),
    "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "2026-11-19+01:00", "cbc:EndTime": "12:00:00+02:00" },
    "cac:OpenTenderEvent": { "cbc:OccurrenceDate": "2026-11-19+01:00", "cbc:OccurrenceTime": "14:00:00+02:00" },
  },
  "cac:ProcurementProject": {
    "cbc:ID": String(numero),
    "cbc:Name": v(nom),
    "cbc:SMESuitableIndicator": "true",
    "cac:RequestedTenderTotal": { "cbc:EstimatedOverallContractAmount": v(euros, { "@currencyID": "EUR" }) },
    "cac:RealizedLocation": { "cac:Address": { "cbc:StreetName": "2 place de la Mairie", "cbc:CityName": "Bourg-Témoin", "cbc:PostalZone": "61000" } },
    "cac:PlannedPeriod": { "cbc:StartDate": "2027-02-01+01:00", "cbc:DurationMeasure": v(mois, { "@unitCode": "MONTH" }) },
  },
});

const EUROPEEN = {
  ligne: {
    idweb: "26-90004",
    objet: "Réhabilitation de l'ancienne mairie en maison des associations",
    nomacheteur: "Commune de Bourg-Témoin",
    dateparution: "2026-10-05",
    datelimitereponse: "2026-11-19T10:00:00+00:00",
    code_departement: ["61"],
    descripteur_code: ["144", "222", "270", "308", "264", "105", "63"],
    type_marche: ["TRAVAUX"],
    famille: "JOUE",
    famille_libelle: "Marchés européens",
    etat: "INITIAL",
  },
  corps: {
    EFORMS: {
      ContractNotice: {
        "ext:UBLExtensions": {
          "efac:Organizations": {
            "efac:Organization": {
              "efac:Company": {
                "cbc:WebsiteURI": "https://bourg-temoin.example",
                "cac:PartyIdentification": { "cbc:ID": "ORG-0001" },
                "cac:PartyName": { "cbc:Name": v("Commune de Bourg-Témoin") },
                "cac:PostalAddress": { "cbc:StreetName": "2 place de la Mairie", "cbc:CityName": "Bourg-Témoin", "cbc:PostalZone": "61000" },
                "cac:PartyLegalEntity": { "cbc:CompanyID": "21610000000017" },
                "cac:Contact": { "cbc:Name": "Camille Exemple", "cbc:JobTitle": "Service des marchés", "cbc:ElectronicMail": "marches@bourg-temoin.example", "cbc:Telephone": "02 61 91 00 14" },
              },
            },
          },
        },
        "cbc:IssueDate": "2026-10-05+02:00",
        "cac:ContractingParty": { "cbc:BuyerProfileURI": "https://marches.example", "cac:Party": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" } } },
        "cac:TenderingTerms": { "cac:LotDistribution": { "cbc:MaximumLotsSubmittedNumeric": "3", "cbc:MaximumLotsAwardedNumeric": "2" } },
        "cac:ProcurementProject": {
          "cbc:ID": "2026-TRVX-014",
          "cbc:Name": v("Réhabilitation de l'ancienne mairie en maison des associations"),
          "cbc:Description": v("Travaux de réhabilitation de l'ancienne mairie : reprise de la charpente, remplacement des menuiseries extérieures, cloisons et peintures, pour y installer une maison des associations."),
          "cbc:Note": v("Le chantier se déroule en site occupé au rez-de-chaussée. Une visite est vivement conseillée ; elle se fait sur rendez-vous auprès du service des marchés."),
          "cac:RequestedTenderTotal": { "cbc:EstimatedOverallContractAmount": v("355000", { "@currencyID": "EUR" }) },
        },
        "cac:ProcurementProjectLot": [
          lot(1, "Charpente et couverture", "185000", "5", "50"),
          lot(2, "Menuiseries extérieures bois", "96000", "4", "40"),
          lot(3, "Cloisons, plâtrerie et peinture", "74000", "4", "50"),
        ],
      },
    },
  },
};

const ADAPTE = {
  ligne: {
    idweb: "26-90001",
    objet: "Remplacement des menuiseries extérieures de l'école des Trois Vallons",
    nomacheteur: "Commune de Saint-Exemple-sur-Mer",
    dateparution: "2026-10-09",
    datelimitereponse: "2026-11-06T12:00:00+00:00",
    code_departement: ["14"],
    descripteur_code: ["222"],
    type_marche: ["TRAVAUX"],
    famille: "MAPA",
    famille_libelle: "Marchés <90 k€ (MAPA)",
    etat: "INITIAL",
  },
  corps: {
    MAPA: {
      organisme: {
        acheteurPublic: "Commune de Saint-Exemple-sur-Mer",
        adr: { voie: { nomvoie: "1 rue de l'Église" }, cp: "14000", ville: "SAINT-EXEMPLE-SUR-MER" },
        coord: { tel: "02 61 91 00 21", mel: "mairie@saint-exemple.example", url: "https://saint-exemple.example" },
        correspondantPRM: { civilite: "M.", pren: "Dominique", nom: "Exemple", fonc: "Secrétaire de mairie" },
        urlProfilAcheteur: "https://marches.example",
      },
      initial: {
        natureMarche: { travaux: "" },
        description: { objet: "Remplacement des fenêtres et des portes extérieures de l'école primaire", lieuExecutionLivraison: { voie: { nomvoie: "12 rue des Écoles" }, cp: "14000", ville: "Saint-Exemple-sur-Mer" } },
        caracteristiques: { principales: "Dépose de 24 fenêtres bois en simple vitrage et pose de menuiseries bois en double vitrage ; remplacement de 3 portes. Travaux pendant les vacances scolaires.", variantes: { non: "" } },
        duree: { nbMois: "2", dateDebutTravaux: "2026-12-21" },
        conditions: { euro: "", langueFR: "" },
        justifications: { DC1: "", DC2: "", risquesProfessionels: "", listeTravaux: "", chiffresAffaires: "", justificationAutre: ["Qualification Qualibat 3511 ou équivalent"], attestationObligationsFiscales: "" },
        criteres: { criterePondere: [{ criterePCT: "60", critere: "Prix" }, { criterePCT: "40", critere: "Valeur technique" }] },
        procedure: { procedureAdaptee: "" },
        delais: { receptionOffres: "2026-11-06T12:00:00", validite: { nbJours: "120" } },
        renseignements: { idMarche: "2026-ECOLE-03", rensgComplt: "Les offres sont remises par voie dématérialisée sur le profil d'acheteur. Une visite de l'école est possible le mercredi, sur rendez-vous." },
        marcheUnique: "",
      },
    },
  },
};

// ── La veille : des suites inventées, appliquées par le VRAI code — comme le fait la route du dossier ──
const suite = (s: Pick<Suite, "id" | "genre" | "parution" | "cibles"> & Partial<Suite>): Suite => ({ echeance: null, instant: null, republie: false, url: urlDeLAvis(s.id), ...s });
const RECTIFIE: Suite[] = [suite({ id: "26-91344", genre: "rectificatif", parution: "2026-10-10", cibles: ["26-90004"], echeance: { jour: "2026-12-03", heure: "12:00" }, instant: "2026-12-03T12:00:00.000Z" })];
const RECTIFIE_ILLISIBLE: Suite[] = [suite({ id: "26-91345", genre: "rectificatif", parution: "2026-10-10", cibles: ["26-90004"] })];
const ANNULE: Suite[] = [suite({ id: "26-91502", genre: "annulation", parution: "2026-10-11", cibles: ["26-90004"] })];

function donnees(source: { ligne: unknown; corps: unknown }, suivi: DonneesDuDossier["annonce"]["suivi"] = null, suites: readonly Suite[] | null = null): DonneesDuDossier {
  const origine = lireAnnonce(source.ligne)!;
  const annonce = suites ? appliquerLesSuites(origine, suites) : origine;
  const lu = lireDossier(source.corps);
  // Une date limite rectifiée l'emporte sur celle que le corps de l'avis d'origine écrit encore.
  const dossier = annonce.jourLimite && annonce.jourLimite !== origine.jourLimite ? { ...lu, echeance: { jour: annonce.jourLimite, heure: annonce.heureLimite } } : lu;
  return { annonce: { ...noter(annonce, MENUISIER, MAINTENANT), suivi }, dossier, etapes: etapesDeReponse({ dossier, annonce, aujourdHui: AUJOURDHUI }), dirigeant: true, ...(suites ? { veille: true, suitesLues: true } : {}) };
}

const RESUME: ResumeDAvis = {
  enBref: "La commune réhabilite son ancienne mairie pour en faire une maison des associations. Trois lots : charpente, menuiseries extérieures, cloisons et peinture.",
  lots: ["Lot 1 : Charpente et couverture — 185 000 € estimés, 5 mois", "Lot 2 : Menuiseries extérieures bois — 96 000 € estimés, 4 mois", "Lot 3 : Cloisons, plâtrerie et peinture — 74 000 € estimés, 4 mois"],
  criteres: ["Lot 2 : prix 40 %, valeur technique 50 %, insertion 10 %", "Lots 1 et 3 : prix 50 %, valeur technique 40 %, insertion 10 %"],
  aRemettre: ["Attestation d'assurance décennale", "Liste des travaux des cinq dernières années, avec attestations", "Déclaration de chiffre d'affaires sur trois exercices"],
  dates: ["19 novembre 2026 à 12:00 : remise des offres", "1er février 2027 : début prévu"],
  montant: "",
  duree: "",
  aSurveiller: ["Dépôt en ligne obligatoire", "Variantes non autorisées", "Chantier en site occupé au rez-de-chaussée"],
};

// ── L'acheteur : sa fiche au registre et ses marchés attribués, inventés dans la forme des vrais ─────────────

const org = (id: string, nom: string) => ({ "efac:Company": { "cac:PartyIdentification": { "cbc:ID": id }, "cac:PartyName": { "cbc:Name": v(nom) } } });
const resultatDuLot = (numero: number, issue: string, offre: string | null, recues: string) => ({
  "cbc:TenderResultCode": v(issue, { "@listName": "winner-selection-status" }),
  "efac:TenderLot": { "cbc:ID": v(`LOT-000${numero}`) },
  ...(offre ? { "efac:LotTender": { "cbc:ID": v(offre) } } : {}),
  "efac:ReceivedSubmissionsStatistics": { "efbc:StatisticsCode": v("tenders", { "@listName": "received-submission-type" }), "efbc:StatisticsNumeric": recues },
});
const offreRetenue = (id: string, auteur: string, euros: string) => ({ "cbc:ID": v(id), "cac:LegalMonetaryTotal": { "cbc:PayableAmount": v(euros, { "@currencyID": "EUR" }) }, "efac:TenderingParty": { "cbc:ID": v(auteur) } });
const ECOLE = {
  EFORMS: {
    ContractAwardNotice: {
      "ext:UBLExtensions": {
        "ext:UBLExtension": {
          "ext:ExtensionContent": {
            "efext:EformsExtension": {
              "efac:NoticeResult": {
                "efac:LotResult": [resultatDuLot(1, "selec-w", "TEN-0001", "4"), resultatDuLot(2, "selec-w", "TEN-0002", "2"), resultatDuLot(3, "clos-nw", null, "0"), resultatDuLot(4, "selec-w", "TEN-0003", "6"), resultatDuLot(5, "selec-w", "TEN-0004", "3")],
                "efac:LotTender": [offreRetenue("TEN-0001", "TPA-0001", "212400"), offreRetenue("TEN-0002", "TPA-0002", "88750"), offreRetenue("TEN-0003", "TPA-0003", "64300"), offreRetenue("TEN-0004", "TPA-0002", "31900")],
                "efac:TenderingParty": [
                  { "cbc:ID": v("TPA-0001"), "efac:Tenderer": [{ "cbc:ID": v("ORG-0003"), "efbc:GroupLeadIndicator": "true" }, { "cbc:ID": v("ORG-0004") }] },
                  { "cbc:ID": v("TPA-0002"), "efac:Tenderer": { "cbc:ID": v("ORG-0005") } },
                  { "cbc:ID": v("TPA-0003"), "efac:Tenderer": { "cbc:ID": v("ORG-0006") } },
                ],
              },
              "efac:Organizations": { "efac:Organization": [org("ORG-0003", "Charpentes de l'Orne"), org("ORG-0004", "Couverture Témoin SARL"), org("ORG-0005", "Menuiserie des Deux Marées"), org("ORG-0006", "Peintures du Bocage")] },
            },
          },
        },
      },
      "cac:ProcurementProjectLot": ["Charpente et couverture", "Menuiseries extérieures", "Serrurerie", "Peinture", "Menuiseries intérieures"].map((nom, i) => ({ "cbc:ID": v(`LOT-000${i + 1}`), "cac:ProcurementProject": { "cbc:ID": String(i + 1), "cbc:Name": v(nom) } })),
    },
  },
};
const ligneDeResultat = (id: string, objet: string, date: string, corps: unknown) => lireResultat({ idweb: id, objet, dateparution: date, url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:${id}`, donnees: JSON.stringify(corps) })!;
const ACHETEUR: DonneesDeLAcheteur = {
  acheteur: "Commune de Bourg-Témoin",
  sirenLu: true,
  // Écrite à la main : la planche ne charge pas les nomenclatures du registre (60 Ko), que seul le serveur lit.
  fiche: { siren: "216100000", siret: "21610000000017", nom: "COMMUNE DE BOURG-TEMOIN", forme: "Commune et commune nouvelle", naf: "84.11Z", activite: "Administration publique générale", adresse: "2 PL DE LA MAIRIE 61000 BOURG-TEMOIN", codePostal: "61000", ville: "BOURG-TEMOIN", departement: "61", effectif: "50 à 99 salariés", anneeDeLEffectif: "2024", creation: "1973", cessee: false, etablissements: 7 },
  attributions: {
    total: 14,
    depuis: "2023-10-12",
    resultats: [
      ligneDeResultat("26-80412", "Extension de l'école élémentaire Jules-Exemple", "2026-06-18", ECOLE),
      // Un marché VOISIN des deux avis de la planche (une réhabilitation de mairie, des menuiseries extérieures) : le tableau de bord en tire un prix.
      ligneDeResultat("25-131208", "Réhabilitation de la mairie annexe : remplacement des menuiseries extérieures", "2025-12-11", {
        FNSimple: { attribution: { attributionMarche: "Nombre d'offres reçues : 4\nDate d'attribution : 02/12/25\nMarché n° : 2025-031\nMENUISERIE DES DEUX MARÉES, 4 rue de l'Atelier, 61000 Bourg-Témoin\nMontant Ht  : 58 400,00 Euros" } },
      }),
      ligneDeResultat("26-61007", "Entretien des espaces verts communaux", "2026-03-02", {
        FNSimple: { attribution: { attributionMarche: "Nombre d'offres reçues : 5\nDate d'attribution : 20/02/26\nMarché n° : 2026-003\nJARDINS TÉMOINS, 12 route du Bocage, 61000 Bourg-Témoin\nMontant Ht  : 41 280,00 Euros" } },
      }),
      ligneDeResultat("25-104522", "Fourniture de repas en liaison froide pour le restaurant scolaire", "2025-11-27", {
        FNSimple: { attribution: { attributionMarche: "Le marché est attribué à la société Restauration Témoin, pour un montant annuel estimé à 96 000 euros HT.\nDurée : un an, reconductible trois fois." } },
      }),
    ],
  },
};

/**
 * L'acheteur, imité : une attente, puis sa fiche — ou la panne. `objet` et `parution` : ceux de l'avis affiché, pour la
 * synthèse (le vrai calcul). Sur la planche, tous ses marchés attribués sont réputés du même métier que l'avis.
 */
function useAcheteurImite(panne: boolean, objet: string, parution: string): { etat: PhaseDeLAcheteur; recharger: () => void } {
  const [etat, setEtat] = useState<PhaseDeLAcheteur>({ phase: "chargement" });
  const pret = useCallback(
    (): PhaseDeLAcheteur => ({
      phase: "pret",
      d: { ...ACHETEUR, synthese: ACHETEUR.attributions ? syntheseDeLAcheteur({ objet, acheteur: ACHETEUR.acheteur, parution }, ACHETEUR.attributions, { total: 4, resultats: ACHETEUR.attributions.resultats }) : null },
    }),
    [objet, parution],
  );
  useEffect(() => {
    const minuteur = window.setTimeout(() => setEtat(panne ? { phase: "panne" } : pret()), 600);
    return () => window.clearTimeout(minuteur);
  }, [panne, pret]);
  return { etat, recharger: () => setEtat(pret()) };
}

function AcheteurImite({ panne, objet, parution }: { panne: boolean; objet: string; parution: string }) {
  const { etat, recharger } = useAcheteurImite(panne, objet, parution);
  return <VueDeLAcheteur etat={etat} surRecharger={recharger} />;
}

// Inventés : sur la planche, rien n'est lu au BOAMP.
const GAGNANTS: PhaseDesGagnantsCourts = {
  phase: "pret",
  noms: [
    { nom: "Menuiserie des Deux Marées", marches: 4 },
    { nom: "Charpentes de l'Orne", marches: 3 },
    { nom: "Atelier Bois Témoin", marches: 2 },
    { nom: "Peintures du Bocage", marches: 1 },
  ],
};

// ── L'e-mail de l'assistant, imité : un brouillon inventé, aucun modèle appelé, aucun crédit débité ──
const BROUILLON = {
  objet: "Avis n° 26-90004 — question sur le lot 2",
  corps:
    "Madame, Monsieur,\n\nNous préparons notre offre pour la réhabilitation de l'ancienne mairie en maison des associations (avis n° 26-90004).\n\nUne précision nous serait utile sur le lot 2, Menuiseries extérieures bois : comprend-il la dépose et l'évacuation des menuiseries existantes, ou celles-ci relèvent-elles d'un autre lot ?\n\nNous vous remercions de bien vouloir nous répondre par écrit, afin que nous puissions chiffrer ce poste avant la date limite du 19 novembre 2026.\n\nCordialement,\n\nCamille Exemple\nMenuiserie des Deux Marées",
  aVerifier: [],
};

function CourrierImite() {
  const [etat, setEtat] = useState<EtatDuCourrier>({ phase: "choix" });
  return (
    <VueDuCourrier
      etat={etat}
      messagerie
      destinataire="marches@bourg-temoin.example"
      surGenre={(genre) => setEtat({ phase: "saisie", genre, precision: genre === "question" ? "Le lot 2 comprend-il la dépose des anciennes menuiseries ?" : "" })}
      surPrecision={(precision) => setEtat((e) => (e.phase === "saisie" ? { ...e, precision } : e))}
      surRediger={() => {
        setEtat((e) => (e.phase === "choix" ? e : { ...e, envoi: true }));
        window.setTimeout(() => setEtat((e) => (e.phase === "choix" ? e : { phase: "brouillon", genre: e.genre, precision: e.precision, brouillon: { ...BROUILLON, aVerifier: e.phase === "brouillon" ? ["Une date qui n'est ni dans l'avis ni dans votre texte : 3 novembre."] : [] } })), 900);
      }}
      surBrouillon={(brouillon) => setEtat((e) => (e.phase === "brouillon" ? { ...e, brouillon } : e))}
      surRetour={() => setEtat({ phase: "choix" })}
    />
  );
}

/** Le bouton du carnet, imité : rien n'est écrit chez Frappe. */
function CarnetImite({ suivi }: { suivi: boolean }) {
  const [etat, setEtat] = useState<EtatDuCarnet>({ phase: "repos" });
  return (
    <VueDuCarnet
      etat={etat}
      surAjouter={() => {
        setEtat({ phase: "envoi" });
        window.setTimeout(() => setEtat({ phase: "fait", inscrit: { contact: "Camille Exemple", existait: false, rattache: suivi ? true : null } }), 800);
      }}
    />
  );
}

/** Les relances d'une affaire, imitées : sur la planche, rien n'est lu chez Frappe. */
function RelancesImitees({ etapes, dossier, annonce, surChange }: { etapes: readonly Etape[]; dossier: DonneesDuDossier["dossier"]; annonce: DonneesDuDossier["annonce"]; surChange?: (relances: RelanceLue[]) => void }) {
  const [faites, setFaites] = useState<string[]>(["dossier", "decision"]);
  const relances = useMemo<RelanceLue[]>(() => etapes.map((e) => ({ name: `TASK-${e.cle}`, title: e.titre, status: faites.includes(e.cle) ? "Done" : "Todo", due_date: e.echeance })), [etapes, faites]);
  // Comme le vrai parcours : qui résume les relances ailleurs sur la page le sait à chaque coche.
  useEffect(() => {
    surChange?.(relances);
  }, [relances, surChange]);
  return (
    <VueDuParcours
      etapes={etapes}
      dossier={dossier}
      annonce={annonce}
      relances={relances}
      aujourdHui={AUJOURDHUI}
      surCocher={(p, faite) => setFaites((f) => (faite ? [...f, p.cle] : f.filter((x) => x !== p.cle)))}
      autres={
        <Section title="Relances" description={`${etapes.length - faites.length} à faire.`} flush>
          <ul className="divide-y divide-line">
            {etapes.map((e) => (
              <li key={e.cle} className="flex items-center gap-3 px-5 py-2.5">
                {faites.includes(e.cle) ? <CheckCircle2 className="size-5 text-[var(--color-ok)]" /> : <Circle className="size-5 text-ink-faint" />}
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{e.titre}</span>
                <span className="shrink-0 text-xs text-ink-muted">{jourCourt(e.echeance)}</span>
              </li>
            ))}
          </ul>
        </Section>
      }
    />
  );
}

const CAS = [
  { cle: "europeen", libelle: "Avis européen, trois lots" },
  { cle: "adapte", libelle: "Avis adapté" },
  { cle: "suivi", libelle: "Marché suivi" },
  { cle: "rectifie", libelle: "Date limite rectifiée" },
  { cle: "rectifie-suivi", libelle: "Rectifiée, marché suivi" },
  { cle: "rectifie-illisible", libelle: "Rectificatif sans date lisible" },
  { cle: "annule", libelle: "Avis annulé" },
  { cle: "chargement", libelle: "Chargement" },
  { cle: "panne", libelle: "Le BOAMP ne répond pas" },
  { cle: "introuvable", libelle: "Avis retiré" },
] as const;

export function TemoinDossier() {
  const [cas, setCas] = useState<(typeof CAS)[number]["cle"]>("europeen");
  const [carte, setCarte] = useState<EtatDeCarte>({});
  const [suivi, setSuivi] = useState(false);
  // Les deux mises en page vivent côte à côte tant que le tableau de bord n'est pas ouvert à tous les espaces.
  const [tableau, setTableau] = useState(true);
  const [avancee, setAvancee] = useState<Avancement | null>(null);
  // « Qui gagne » : au repos tant qu'on ne le demande pas, comme sur la vraie page.
  const [gagnants, setGagnants] = useState<PhaseDesGagnantsCourts>({ phase: "repos" });
  const surRelances = useCallback((relances: RelanceLue[]) => setAvancee(avancement(relances, AUJOURDHUI)), []);
  const apres = (ms: number, f: () => void) => window.setTimeout(f, ms);

  const source = cas === "adapte" ? ADAPTE : EUROPEEN;
  const suites = cas === "rectifie" || cas === "rectifie-suivi" ? RECTIFIE : cas === "rectifie-illisible" ? RECTIFIE_ILLISIBLE : cas === "annule" ? ANNULE : null;
  const estSuivi = suivi || cas === "suivi" || cas === "rectifie-suivi";
  // Les mêmes données tant que le cas ne change pas : les relances imitées préviennent la page à chaque changement de leurs étapes.
  const d = useMemo(() => donnees(source, estSuivi ? { etat: "suivie", affaire: "CRM-DEAL-2026-00042" } : null, suites), [source, estSuivi, suites]);
  // Sur le tableau de bord, l'assistant a écrit sa fiche d'avance — sauf pour l'avis adapté, qu'il est en train d'écrire.
  const assistant = !tableau
    ? null
    : cas === "adapte"
      ? { fiche: null, pertinence: null, enPreparation: true }
      : {
          fiche: { titre: "Ancienne mairie transformée en maison des associations", enClair: "La commune de Bourg-Témoin fait réhabiliter son ancienne mairie pour en faire une maison des associations.", pourQui: "Pour des entreprises du bâtiment, corps d'état séparés", faits: { montant: "355 000 € estimés", duree: "", lots: 3, jugement: { valeur: "Selon le lot", precision: "" }, visite: false } },
          pertinence: { avis: "peut-etre" as const, raison: "Un lot de menuiseries extérieures parmi trois" },
          enPreparation: false,
        };
  const etat: PhaseDuDossier = cas === "chargement" ? { phase: "chargement" } : cas === "panne" ? { phase: "panne", sature: false } : cas === "introuvable" ? { phase: "introuvable" } : { phase: "pret", d: { ...d, assistant } };
  const acheteur = useAcheteurImite(cas === "adapte", d.annonce.objet, d.annonce.parution);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5">
        {CAS.map((c) => (
          <button
            key={c.cle}
            type="button"
            onClick={() => {
              setCas(c.cle);
              setCarte({});
              setSuivi(false);
              setGagnants({ phase: "repos" });
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${cas === c.cle ? "bg-ink text-white" : "border border-line bg-surface text-ink-muted hover:text-ink"}`}
          >
            {c.libelle}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" data-temoin="mise-en-page">
        {[
          { cle: true, libelle: "Tableau de bord" },
          { cle: false, libelle: "Page d'avant" },
        ].map((m) => (
          <button
            key={m.libelle}
            type="button"
            onClick={() => setTableau(m.cle)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${tableau === m.cle ? "bg-accent text-white" : "border border-line bg-surface text-ink-muted hover:text-ink"}`}
          >
            {m.libelle}
          </button>
        ))}
      </div>
      <VueDuDossier
        etat={etat}
        carte={carte}
        messagerie
        tableau={
          tableau
            ? {
                acheteur: acheteur.etat,
                gagnants,
                surGagnants: () => {
                  setGagnants({ phase: "chargement" });
                  apres(700, () => setGagnants(cas === "adapte" ? { phase: "indisponible" } : GAGNANTS));
                },
                avancement: estSuivi ? avancee : null,
              }
            : undefined
        }
        relances={<RelancesImitees etapes={d.etapes} dossier={d.dossier} annonce={d.annonce} surChange={surRelances} />}
        acheteur={tableau ? <VueDeLAcheteur etat={acheteur.etat} surRecharger={acheteur.recharger} /> : <AcheteurImite panne={cas === "adapte"} objet={d.annonce.objet} parution={d.annonce.parution} />}
        carnet={<CarnetImite suivi={estSuivi} />}
        courrier={<CourrierImite />}
        surRecharger={() => setCas("europeen")}
        surSuivre={() => {
          setCarte((c) => ({ ...c, occupe: "suivre", refus: undefined }));
          apres(1100, () => {
            setSuivi(true);
            setCarte((c) => ({ ...c, occupe: undefined }));
          });
        }}
        surResumer={() => {
          setCarte((c) => ({ ...c, occupe: "resumer", refus: undefined }));
          apres(1400, () => setCarte((c) => ({ ...c, occupe: undefined, resume: RESUME })));
        }}
        surEcarter={() => setCarte((c) => ({ ...c, ecartee: true }))}
        surRetablir={() => setCarte((c) => ({ ...c, ecartee: false }))}
      />
    </div>
  );
}
