import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { ATTRIBUTION_VIDE, classement, cleDEntreprise, lireAttribution, lireResultat, titulairesDe, type ResultatDeMarche } from "@/lib/marches/attribution";
import { BoampIndisponible, attributionsDe, gagnantsDuProfil, oublierLesAnnonces } from "@/lib/marches/boamp";
import { ContactInutilisable, inscrireAuCarnet, phraseDuCarnet, type Carnet } from "@/lib/marches/carnet";
import { adresseAcceptable, contactDuCarnet, ressembleAUnePersonne, sansLeContact, telephoneAcceptable } from "@/lib/marches/contact";
import { lireDossier } from "@/lib/marches/dossier";
import { adresseDesResultats, clauseDesAttributionsDe, clauseDesGagnants, litteral } from "@/lib/marches/requete";
import { lireFicheDuRegistre, nomDiffusible, sirenDe } from "@/lib/registre/fiche";
import { ACTIVITES, NATURES_JURIDIQUES, TRANCHES_D_EFFECTIF } from "@/lib/registre/nomenclatures";
import { ficheAuRegistre } from "@/lib/registre/registre";

/**
 * À qui l'on a affaire avant de répondre à un marché (12/10/2026) : la fiche de
 * l'acheteur au registre, les marchés qu'il a déjà attribués, et son contact
 * recopié au carnet.
 *
 * Les FORMES sont celles relevées sur les vrais services (40 avis
 * d'attribution, 200 textes nationaux, le registre) ; les acheteurs, les
 * entreprises, les personnes et leurs coordonnées sont inventés.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });

const fetchDOrigine = globalThis.fetch;
let appels: URL[] = [];
let repondre: (url: URL) => Response | Promise<Response> = () => json({ total_count: 0, results: [] });
globalThis.fetch = (async (adresse: string | URL | Request) => {
  const url = new URL(String(adresse));
  appels.push(url);
  return repondre(url);
}) as typeof fetch;
beforeEach(() => {
  appels = [];
  oublierLesAnnonces();
  repondre = () => json({ total_count: 0, results: [] });
});
after(() => {
  globalThis.fetch = fetchDOrigine;
});

// ── Un avis d'attribution européen, dans sa forme réelle ────────────────────

const v = (texte: string, attributs: Record<string, string> = {}) => ({ ...attributs, "#text": texte });
const code = (liste: string, texte: string) => v(texte, { "@listName": liste });
const organisation = (id: string, nom: string) => ({ "efac:Company": { "cac:PartyIdentification": { "cbc:ID": id }, "cac:PartyName": { "cbc:Name": v(nom) } } });
const lotDeLAvis = (numero: number, nom: string) => ({ "cbc:ID": v(`LOT-000${numero}`, { "@schemeName": "Lot" }), "cac:ProcurementProject": { "cbc:ID": String(numero), "cbc:Name": v(nom) } });
const statistique = (genre: string, nombre: string) => ({ "efbc:StatisticsCode": code("received-submission-type", genre), "efbc:StatisticsNumeric": nombre });
const resultatDuLot = (lot: number, issue: string, offres: string[], suite: Record<string, unknown> = {}) => ({
  "cbc:TenderResultCode": code("winner-selection-status", issue),
  "efac:TenderLot": { "cbc:ID": v(`LOT-000${lot}`) },
  ...(offres.length > 0 ? { "efac:LotTender": offres.map((o) => ({ "cbc:ID": v(o) })) } : {}),
  ...suite,
});
const offre = (id: string, auteur: string, euros?: string) => ({
  "cbc:ID": v(id),
  ...(euros ? { "cac:LegalMonetaryTotal": { "cbc:PayableAmount": v(euros, { "@currencyID": "EUR" }) } } : {}),
  "efac:TenderingParty": { "cbc:ID": v(auteur) },
});
const auteur = (id: string, membres: [string, boolean?][]) => ({ "cbc:ID": v(id), "efac:Tenderer": membres.map(([org, mandataire]) => ({ "cbc:ID": v(org), ...(mandataire === undefined ? {} : { "efbc:GroupLeadIndicator": String(mandataire) }) })) });

const europeen = (lots: unknown[], resultats: Record<string, unknown>) => ({
  EFORMS: {
    ContractAwardNotice: {
      "ext:UBLExtensions": {
        "ext:UBLExtension": {
          "ext:ExtensionContent": {
            "efext:EformsExtension": {
              "efac:NoticeResult": resultats,
              "efac:Organizations": {
                "efac:Organization": [organisation("ORG-0001", "Commune de Bourg-Témoin"), organisation("ORG-0003", "Charpentes de l'Orne"), organisation("ORG-0004", "Couverture Témoin SARL"), organisation("ORG-0005", "Menuiserie des Deux Marées")],
              },
            },
          },
        },
      },
      "cac:ProcurementProjectLot": lots,
    },
  },
});

const ATTRIBUE = europeen([lotDeLAvis(1, "Charpente et couverture"), lotDeLAvis(2, "Menuiseries extérieures"), lotDeLAvis(3, "Peinture"), lotDeLAvis(4, "Serrurerie"), lotDeLAvis(5, "Fournitures")], {
  "efac:LotResult": [
    // Le groupement : le mandataire est cité en second dans l'avis, et doit venir en tête.
    resultatDuLot(1, "selec-w", ["TEN-0001"], { "efac:ReceivedSubmissionsStatistics": [statistique("t-esubm", "3"), statistique("tenders", "4")] }),
    resultatDuLot(2, "selec-w", ["TEN-0002"], { "efac:ReceivedSubmissionsStatistics": statistique("t-esubm", "5") }),
    resultatDuLot(3, "clos-nw", [], { "efac:ReceivedSubmissionsStatistics": statistique("tenders", "0") }),
    resultatDuLot(4, "open-nw", []),
    // Un accord-cadre à deux titulaires : deux montants, donc aucun n'est « le » montant — reste le plafond.
    resultatDuLot(5, "selec-w", ["TEN-0003", "TEN-0004"], { "efac:FrameworkAgreementValues": { "cbc:MaximumValueAmount": v("400000", { "@currencyID": "EUR" }) } }),
  ],
  "efac:LotTender": [offre("TEN-0001", "TPA-0001", "184500"), offre("TEN-0002", "TPA-0002", "96000.5"), offre("TEN-0003", "TPA-0002", "120000"), offre("TEN-0004", "TPA-0003", "130000")],
  "efac:TenderingParty": [auteur("TPA-0001", [["ORG-0004", false], ["ORG-0003", true]]), auteur("TPA-0002", [["ORG-0005"]]), auteur("TPA-0003", [["ORG-0003"]])],
});

describe("le résultat d'un marché, lu dans un avis européen", () => {
  const { lots } = lireAttribution(ATTRIBUE);

  test("⚠️  du lot à l'entreprise : l'offre retenue, son auteur, ses membres — le mandataire en tête", () => {
    assert.deepEqual(lots[0], { titre: "Lot 1 : Charpente et couverture", issue: "attribue", titulaires: ["Charpentes de l'Orne", "Couverture Témoin SARL"], montant: "184 500 €", offres: 4, offresEnLigne: false });
  });

  test("⚠️  « offres en ligne » n'est pas « offres reçues » : sans le total, on dit lequel des deux on a", () => {
    assert.deepEqual([lots[1].offres, lots[1].offresEnLigne, lots[1].montant], [5, true, "96 000,50 €"]);
    // Le total l'emporte quand l'avis écrit les deux.
    assert.deepEqual([lots[0].offres, lots[0].offresEnLigne], [4, false]);
  });

  test("un lot sans suite n'a ni titulaire ni prix ; un lot encore ouvert n'est pas un résultat", () => {
    assert.deepEqual(lots[2], { titre: "Lot 3 : Peinture", issue: "sans-suite", titulaires: [], montant: "", offres: 0, offresEnLigne: false });
    assert.deepEqual(lots.map((l) => l.titre), ["Lot 1 : Charpente et couverture", "Lot 2 : Menuiseries extérieures", "Lot 3 : Peinture", "Lot 5 : Fournitures"]);
  });

  test("⚠️  un lot sans suite qui cite une offre n'a toujours ni titulaire ni prix : l'offre n'a pas été retenue", () => {
    const ecarte = lireAttribution(europeen([lotDeLAvis(1, "A"), lotDeLAvis(2, "B")], { "efac:LotResult": [resultatDuLot(1, "clos-nw", ["TEN-0001"]), resultatDuLot(2, "selec-w", ["TEN-0001"])], "efac:LotTender": offre("TEN-0001", "TPA-0001", "50000"), "efac:TenderingParty": auteur("TPA-0001", [["ORG-0005"]]) }));
    assert.deepEqual(ecarte.lots.map((l) => [l.issue, l.titulaires, l.montant]), [["sans-suite", [], ""], ["attribue", ["Menuiserie des Deux Marées"], "50 000 €"]]);
  });

  test("⚠️  plusieurs offres retenues, plusieurs prix : aucun n'est « le » prix du lot — reste le plafond", () => {
    assert.deepEqual(lots[3], { titre: "Lot 5 : Fournitures", issue: "attribue", titulaires: ["Menuiserie des Deux Marées", "Charpentes de l'Orne"], montant: "400 000 € au plus", offres: null, offresEnLigne: false });
    assert.deepEqual(titulairesDe({ lots, texte: "" }), ["Charpentes de l'Orne", "Couverture Témoin SARL", "Menuiserie des Deux Marées"]);
  });

  test("un marché qui n'a qu'un lot : son résultat ne porte pas de titre de lot", () => {
    const seul = lireAttribution(europeen([lotDeLAvis(1, "Entretien")], { "efac:LotResult": resultatDuLot(1, "selec-w", ["TEN-0001"]), "efac:LotTender": offre("TEN-0001", "TPA-0001", "50000"), "efac:TenderingParty": auteur("TPA-0001", [["ORG-0005"]]) }));
    assert.deepEqual(seul.lots, [{ titre: "", issue: "attribue", titulaires: ["Menuiserie des Deux Marées"], montant: "50 000 €", offres: null, offresEnLigne: false }]);
  });

  test("un renvoi qui ne mène nulle part donne un lot sans nom, pas une erreur", () => {
    const casse = lireAttribution(europeen([lotDeLAvis(1, "A"), lotDeLAvis(2, "B")], { "efac:LotResult": [resultatDuLot(1, "selec-w", ["TEN-0009"]), resultatDuLot(2, "selec-w", ["TEN-0001"])], "efac:LotTender": offre("TEN-0001", "TPA-0009") }));
    assert.deepEqual(casse.lots.map((l) => [l.titulaires, l.montant]), [[[], ""], [[], ""]]);
  });
});

describe("le résultat d'un marché, lu dans un avis national", () => {
  const national = (texte: unknown) => lireAttribution({ FNSimple: { attribution: { attributionMarche: texte } } });

  test("⚠️  le gabarit d'une plateforme : un bloc par marché — l'espace insécable des milliers, « Ht » ou « HT »", () => {
    const { lots } = national(
      "Nombre d'offres reçues : 3\nDate d'attribution : 12/09/26\nMarché n° : 2026-014\nCHARPENTES DE L'ORNE, 3 rue des Écoles, 61000 Bourg-Témoin\nMontant Ht  : 184\u00a0500,00 Euros\n" +
        "Date d'attribution : 12/09/26\nMarché n° : 2026-015\nMenuiserie des Deux Marées, 14000 Port-Inventé\nMontant HT : 96 000 €\nRenseignements complémentaires : néant",
    );
    assert.deepEqual(lots, [
      { titre: "Marché n° 2026-014", issue: "attribue", titulaires: ["CHARPENTES DE L'ORNE, 3 rue des Écoles, 61000 Bourg-Témoin"], montant: "184 500 €", offres: 3, offresEnLigne: false },
      { titre: "Marché n° 2026-015", issue: "attribue", titulaires: ["Menuiserie des Deux Marées, 14000 Port-Inventé"], montant: "96 000 €", offres: null, offresEnLigne: false },
    ]);
  });

  test("« Nom du titulaire : … » : les noms, et rien de plus", () => {
    const { lots } = national("Nombre d'offres reçues : 2\nNom du titulaire : Couverture Témoin SARL\nAdresse : 61000 Bourg-Témoin\nAttributaire : Couverture Témoin SARL");
    assert.deepEqual(lots, [{ titre: "", issue: "attribue", titulaires: ["Couverture Témoin SARL"], montant: "", offres: 2, offresEnLigne: false }]);
  });

  test("⚠️  une phrase libre n'est pas découpée : elle est rendue telle quelle, lignes comprises", () => {
    const libre = national("Le marché est attribué à la   société Couverture Témoin\r\n\r\npour un montant de 12 000 euros HT.");
    assert.deepEqual(libre, { lots: [], texte: "Le marché est attribué à la société Couverture Témoin\npour un montant de 12 000 euros HT." });
    const long = national("Lot déclaré sans suite pour motif d'intérêt général. ".repeat(40));
    assert.ok(long.texte.length < 940 && long.texte.endsWith("… (suite dans l'avis)"));
  });

  test("un texte porté par « #text », un texte vide", () => {
    assert.equal(national({ "@xsi:type": "xs:string", "#text": "Infructueux." }).texte, "Infructueux.");
    assert.deepEqual(national("   "), ATTRIBUTION_VIDE);
  });
});

describe("le résultat ne casse jamais la page", () => {
  test("un corps vide, d'une autre forme, ou qui lève à la lecture : un résultat vide", () => {
    const piege = Object.defineProperty({}, "avis", { enumerable: true, get: () => { throw new Error("forme jamais vue"); } });
    for (const corps of [null, "texte", [], {}, { MAPA: {} }, { EFORMS: null }, { EFORMS: { ContractAwardNotice: {} } }, { FNSimple: {} }, { EFORMS: piege }, { FNSimple: piege }]) {
      assert.deepEqual(lireAttribution(corps), ATTRIBUTION_VIDE);
    }
  });
});

describe("une ligne de résultat du BOAMP", () => {
  const ligne = (suite: Record<string, unknown> = {}) => ({ idweb: "26-80001", objet: "  Réfection   de la toiture ", dateparution: "2026-05-09", url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-80001", titulaire: null, donnees: JSON.stringify(ATTRIBUE), ...suite });

  test("le corps d'abord : les lots, leurs titulaires, leurs prix", () => {
    const r = lireResultat(ligne())!;
    assert.deepEqual([r.id, r.objet, r.date, r.url, r.texte], ["26-80001", "Réfection de la toiture", "2026-05-09", "https://www.boamp.fr/pages/avis/?q=idweb:26-80001", ""]);
    assert.deepEqual([r.acheteur, lireResultat(ligne({ nomacheteur: "  Commune de   Bourg-Témoin " }))!.acheteur], ["", "Commune de Bourg-Témoin"]);
    assert.equal(r.lots.length, 4);
    // Le corps nomme quelqu'un : la liste, plus pauvre, ne l'écrase pas.
    const lesDeux = lireResultat(ligne({ titulaire: ["Un nom venu de la liste"] }))!;
    assert.deepEqual([lesDeux.lots.length, lesDeux.lots[0].titulaires], [4, ["Charpentes de l'Orne", "Couverture Témoin SARL"]]);
    // Le corps a des lots mais n'en nomme aucun titulaire (un renvoi cassé, un lot sans suite) : la liste, elle, le sait.
    const muet = lireResultat(ligne({ titulaire: ["Charpentes de l'Orne"], donnees: JSON.stringify(europeen([lotDeLAvis(1, "A"), lotDeLAvis(2, "B")], { "efac:LotResult": [resultatDuLot(1, "selec-w", ["TEN-0009"]), resultatDuLot(2, "clos-nw", [])] })) }))!;
    assert.deepEqual(muet.lots.map((l) => [l.titre, l.titulaires, l.montant]), [["", ["Charpentes de l'Orne"], ""]]);
  });

  test("⚠️  le corps ne nomme personne : ce que la liste en sait, sans rien inventer du prix", () => {
    const sansCorps = lireResultat(ligne({ donnees: "{pas du json", titulaire: ["Couverture Témoin SARL", " Couverture   Témoin SARL", "Charpentes de l'Orne"] }))!;
    assert.deepEqual(sansCorps.lots, [{ titre: "", issue: "attribue", titulaires: ["Couverture Témoin SARL", "Charpentes de l'Orne"], montant: "", offres: null, offresEnLigne: false }]);
    // Un seul titulaire, écrit sans liste.
    assert.deepEqual(lireResultat(ligne({ donnees: null, titulaire: "Charpentes de l'Orne" }))!.lots[0].titulaires, ["Charpentes de l'Orne"]);
    // Ni corps ni liste : pas de lot, et l'écran dira « l'avis ne dit pas à qui ».
    assert.deepEqual(lireResultat(ligne({ donnees: null }))!.lots, []);
  });

  test("le texte libre d'un avis national n'est gardé que s'il n'y a pas de lots à montrer", () => {
    const libre = lireResultat(ligne({ donnees: JSON.stringify({ FNSimple: { attribution: { attributionMarche: "Attribué à la société Témoin." } } }) }))!;
    assert.deepEqual([libre.lots, libre.texte], [[], "Attribué à la société Témoin."]);
    const avecListe = lireResultat(ligne({ titulaire: ["Témoin"], donnees: JSON.stringify({ FNSimple: { attribution: { attributionMarche: "Attribué à la société Témoin." } } }) }))!;
    assert.deepEqual([avecListe.lots.map((l) => l.titulaires), avecListe.texte], [[["Témoin"]], ""]);
  });

  test("une ligne sans numéro d'avis ou sans objet n'est pas un résultat ; un lien d'ailleurs n'est pas suivi", () => {
    for (const fausse of [null, {}, ligne({ idweb: "x" }), ligne({ objet: "  " })]) assert.equal(lireResultat(fausse), null);
    assert.equal(lireResultat(ligne({ url_avis: "https://ailleurs.example/avis" }))!.url, "https://www.boamp.fr/pages/avis/?q=idweb:26-80001");
  });
});

describe("la question posée au BOAMP : les marchés attribués par un acheteur", () => {
  test("⚠️  un nom d'acheteur entre ÉCHAPPÉ dans la requête : il n'en sort pas", () => {
    assert.equal(litteral("Ville de Caen"), '"Ville de Caen"');
    assert.equal(litteral(`SYND. D'ENERGIES "SDEC"`), `"SYND. D'ENERGIES \\"SDEC\\""`);
    assert.equal(litteral("a\\b"), '"a\\\\b"');
    assert.equal(litteral("deux\nlignes\tet\u0000rien"), '"deux lignes et rien"');
    assert.equal(litteral("x".repeat(500)).length, 202);
    // La tentative mesurée sur le portail : laissée telle quelle, elle rendait tout le jeu de données.
    const clause = clauseDesAttributionsDe('x" or "1"="1', "2023-10-12");
    assert.equal(clause, `nature="ATTRIBUTION" and nomacheteur in ("x\\" or \\"1\\"=\\"1", "X\\" OR \\"1\\"=\\"1") and dateparution >= date'2023-10-12'`);
    assert.equal(clause.replace(/\\"/g, "").split('"').length - 1, 6, "hors guillemets échappés : un pour nature, deux écritures du nom — trois paires");
  });

  test("le nom tel qu'écrit, en capitales et en minuscules : le portail compare à la lettre près", () => {
    assert.equal(clauseDesAttributionsDe("  Ville  de Caen ", "2023-10-12"), `nature="ATTRIBUTION" and nomacheteur in ("Ville de Caen", "VILLE DE CAEN", "ville de caen") and dateparution >= date'2023-10-12'`);
    assert.equal(clauseDesAttributionsDe("SDIS 14", "2023-10-12"), `nature="ATTRIBUTION" and nomacheteur in ("SDIS 14", "sdis 14") and dateparution >= date'2023-10-12'`);
  });

  test("sans nom, ou sans date lisible, aucune question n'est posée", () => {
    for (const [nom, depuis] of [["", "2023-10-12"], ["   ", "2023-10-12"], ["Ville de Caen", "hier"], ["Ville de Caen", "2023-10-12' or '1'='1"]]) assert.equal(clauseDesAttributionsDe(nom, depuis), "");
  });

  test("dix résultats au plus, avec leur corps, les plus récents d'abord", () => {
    const url = new URL(adresseDesResultats("x"));
    assert.deepEqual([url.searchParams.get("limit"), url.searchParams.get("select"), url.searchParams.get("order_by"), url.searchParams.get("offset")], ["10", "idweb,objet,nomacheteur,dateparution,titulaire,url_avis,donnees", "dateparution desc, idweb desc", "0"]);
    assert.deepEqual([adresseDesResultats("x", 500), adresseDesResultats("x", 0), adresseDesResultats("x", 7.9)].map((a) => new URL(a).searchParams.get("limit")), ["20", "1", "7"]);
    assert.deepEqual([adresseDesResultats("x", 20, 40), adresseDesResultats("x", 20, -5), adresseDesResultats("x", 20, 20.7)].map((a) => new URL(a).searchParams.get("offset")), ["40", "0", "20"]);
  });

  test("la lecture : trois ans en arrière, ce que le portail dit avoir, et rien de gardé", async () => {
    repondre = () => json({ total_count: 67, results: [{ idweb: "26-80001", objet: "Réfection de la toiture", dateparution: "2026-05-09", titulaire: ["Charpentes de l'Orne"], donnees: null }, { idweb: "pas un avis", objet: "x" }] });
    const lu = await attributionsDe("Ville de Caen", new Date("2026-10-12T10:00:00Z"));
    assert.deepEqual([lu.total, lu.depuis, lu.resultats.map((r) => r.id)], [67, "2023-10-12", ["26-80001"]]);
    assert.equal(appels[0].hostname, "boamp-datadila.opendatasoft.com");
    assert.equal(appels[0].searchParams.get("where"), `nature="ATTRIBUTION" and nomacheteur in ("Ville de Caen", "VILLE DE CAEN", "ville de caen") and dateparution >= date'2023-10-12'`);
    // Le corps d'un résultat peut porter le nom d'un entrepreneur individuel : relu à chaque demande, jamais gardé.
    await attributionsDe("Ville de Caen", new Date("2026-10-12T10:00:00Z"));
    assert.equal(appels.length, 2);
  });

  test("sans nom d'acheteur, le portail n'est pas appelé ; en panne, cela se dit", async () => {
    assert.deepEqual(await attributionsDe("  ", new Date("2026-10-12T10:00:00Z")), { total: 0, resultats: [], depuis: "2023-10-12" });
    assert.equal(appels.length, 0);
    repondre = () => json({}, 429);
    await assert.rejects(() => attributionsDe("Ville de Caen", new Date()), (e: unknown) => e instanceof BoampIndisponible && e.sature);
    repondre = () => json({}, 500);
    await assert.rejects(() => attributionsDe("Ville de Caen", new Date()), BoampIndisponible);
  });
});

describe("qui gagne : les entreprises retenues, comptées", () => {
  const resultat = (id: string, date: string, lots: string[][]): ResultatDeMarche => ({
    id,
    objet: "Marché d'essai",
    acheteur: "Commune d'Essai",
    date,
    url: "",
    texte: "",
    lots: lots.map((titulaires) => ({ titre: "", issue: "attribue" as const, titulaires, montant: "", offres: null, offresEnLigne: false })),
  });

  test("⚠️  la même entreprise sous deux écritures : sans casse, sans accents, sans forme juridique, sans l'adresse qui suit son nom", () => {
    assert.deepEqual(
      ["Charpentes de l'Orne SARL", "SARL CHARPENTES DE L'ORNE", "Charpentes de l’Orne, 3 rue des Écoles, 61000 Bourg-Témoin", "S.A.R.L. charpentes  de l'orne", "Charpentés de l'Orne S.A.S."].map(cleDEntreprise),
      Array(5).fill("CHARPENTES DE L ORNE"),
    );
    // Une forme juridique seule n'est pas un nom ; deux entreprises restent deux.
    assert.deepEqual(["SARL", "", " , 61000 Bourg", "Dupont Frères", "Ets Dupont"].map(cleDEntreprise), ["", "", "", "DUPONT FRERES", "ETS DUPONT"]);
  });

  test("⚠️  une entreprise est comptée UNE fois par résultat, quel que soit le nombre de lots qu'elle y emporte", () => {
    const c = classement([
      resultat("26-1", "2026-03-01", [["Menuiserie des Deux Marées"], ["MENUISERIE DES DEUX MARÉES, 14000 Port-Inventé"], ["Atelier Bois Témoin"]]),
      resultat("26-2", "2026-09-22", [["SARL Menuiserie des Deux Marees"]]),
      resultat("26-3", "2026-05-10", [["Atelier Bois Témoin SAS", "Couverture Témoin SARL"]]),
      resultat("26-4", "2026-06-01", [[]]),
      resultat("26-5", "2026-06-02", []),
    ]);
    assert.deepEqual(c, {
      gagnants: [
        // À égalité de marchés, celle qui a gagné le plus récemment d'abord. Le nom est celui du premier résultat, sans l'adresse.
        { nom: "Menuiserie des Deux Marées", marches: 2, dernier: "2026-09-22" },
        { nom: "Atelier Bois Témoin", marches: 2, dernier: "2026-05-10" },
        { nom: "Couverture Témoin SARL", marches: 1, dernier: "2026-05-10" },
      ],
      nommes: 3,
      muets: 2,
    });
  });

  test("les dix premières, pas davantage ; aucun résultat, aucun classement", () => {
    const beaucoup = classement(Array.from({ length: 14 }, (_, i) => resultat(`26-${i}`, "2026-01-01", [[`Entreprise ${String.fromCharCode(65 + i)}`]])));
    assert.deepEqual([beaucoup.gagnants.length, beaucoup.nommes, beaucoup.gagnants[0].nom], [10, 14, "Entreprise A"]);
    assert.equal(classement(beaucoup.gagnants.map((_, i) => resultat(`26-${i}`, "2026-01-01", [["Une"]])), 3).gagnants[0].marches, 10);
    assert.deepEqual(classement([]), { gagnants: [], nommes: 0, muets: 0 });
    // Le nom affiché est celui que l'avis écrit, sans l'adresse qu'un avis national met à sa suite.
    assert.equal(classement([resultat("26-9", "2026-01-01", [["ATELIER BOIS TÉMOIN, 3 rue des Écoles, 61000 Bourg-Témoin"]])]).gagnants[0].nom, "ATELIER BOIS TÉMOIN");
  });

  test("la question : les résultats des métiers et de la zone du tri — rien d'autre que des codes", () => {
    assert.equal(
      clauseDesGagnants({ descripteurs: [222, 57], departements: ["14", "61"], types: ["TRAVAUX"], siege: "14" }, "2024-10-12"),
      `nature="ATTRIBUTION" and descripteur_code in ("57", "222") and code_departement in ("14", "61") and type_marche in ("TRAVAUX") and dateparution >= date'2024-10-12'`,
    );
    assert.equal(clauseDesGagnants({ descripteurs: [222], departements: [], types: [], siege: null }, "2024-10-12"), `nature="ATTRIBUTION" and descripteur_code in ("222") and dateparution >= date'2024-10-12'`);
    // Sans métier, on ne demande pas tous les résultats de France ; une date illisible n'entre pas dans la requête.
    assert.equal(clauseDesGagnants({ descripteurs: [], departements: ["14"], types: [], siege: "14" }, "2024-10-12"), "");
    assert.equal(clauseDesGagnants({ descripteurs: [222], departements: ["14"], types: [], siege: "14" }, "2024-10-12' or '1'='1"), "");
  });

  test("la lecture : deux ans en arrière, vingt par appel, trois appels au plus, chaque avis une fois", async () => {
    const MENUISIER = { descripteurs: [222], departements: ["14"], types: [], siege: "14" };
    const page = (de: number, combien: number) => Array.from({ length: combien }, (_, i) => ({ idweb: `26-${de + i}`, objet: `Résultat ${de + i}`, nomacheteur: "Commune d'Essai", dateparution: "2026-05-09", titulaire: ["Atelier Bois Témoin"], donnees: null }));
    // Vingt lignes, puis cinq : la seconde page est la dernière. La ligne 26-119 y revient (un résultat paru entre les deux appels a décalé les pages).
    repondre = (url) => (url.searchParams.get("offset") === "0" ? json({ total_count: 25, results: page(100, 20) }) : json({ total_count: 25, results: [...page(119, 1), ...page(120, 4)] }));
    const lu = await gagnantsDuProfil(MENUISIER, new Date("2026-10-12T10:00:00Z"));
    assert.deepEqual([lu.total, lu.depuis, lu.resultats.length, appels.length], [25, "2024-10-12", 24, 2]);
    assert.deepEqual(appels.map((a) => [a.searchParams.get("limit"), a.searchParams.get("offset")]), [["20", "0"], ["20", "20"]]);
    assert.equal(appels[0].searchParams.get("where"), `nature="ATTRIBUTION" and descripteur_code in ("222") and code_departement in ("14") and dateparution >= date'2024-10-12'`);

    // Des pages toujours pleines : on s'arrête à trois, et `total` dit ce qui reste.
    appels = [];
    repondre = (url) => json({ total_count: 950, results: page(Number(url.searchParams.get("offset")) + 1000, 20) });
    const beaucoup = await gagnantsDuProfil(MENUISIER, new Date("2026-10-12T10:00:00Z"));
    assert.deepEqual([beaucoup.total, beaucoup.resultats.length, appels.length], [950, 60, 3]);

    // Sans métier, le portail n'est pas appelé ; en panne, cela se dit.
    appels = [];
    assert.deepEqual(await gagnantsDuProfil({ descripteurs: [], departements: ["14"], types: [], siege: "14" }, new Date("2026-10-12T10:00:00Z")), { total: 0, resultats: [], depuis: "2024-10-12" });
    assert.equal(appels.length, 0);
    repondre = () => json({}, 429);
    await assert.rejects(() => gagnantsDuProfil(MENUISIER, new Date()), BoampIndisponible);
  });

  test("la route et l'écran, lus dans le code", () => {
    const route = source("src/app/api/crm/marches/gagnants/route.ts");
    assert.ok(route.indexOf("await gardeDesMarches(") > 0 && route.indexOf("await gardeDesMarches(") < route.indexOf("gagnantsDuProfil("));
    // Le même profil que la liste : réglé, sinon déduit — et rien sans métier.
    assert.match(route, /const profil = \(await lireProfil\(tenantId\)\) \?\? \(await profilDeduitPour\(tenantId, tenantName\)\)\.profil;/);
    assert.match(route, /if \(!profilExploitable\(profil\)\) return NextResponse\.json\(\{ aRegler: true \}\);/);
    // Le classement compte sur TOUT ce qui a été lu ; l'écran n'en reçoit que les vingt plus récents.
    assert.match(route, /classement\(resultats\)/);
    assert.match(route, /resultats: resultats\.slice\(0, RESULTATS_MONTRES\)/);
    assert.ok(!/callLlm|debitCredits|RateLimit\(|searchParams|request/.test(route), "ni modèle, ni crédits, ni bride, ni texte venu de l'écran");

    const liste = source("src/components/crm/marches/marches-publics.tsx");
    // L'onglet ne lit rien avant d'être ouvert : son contenu n'est monté qu'à ce moment.
    assert.match(liste, /\{quiGagne \? \(\s+gagnants\s+\) : visibles\.length === 0 \? \(/);
    assert.match(liste, /\{gagnants \? \(\s+<button/);
    assert.match(liste, /gagnants=\{<QuiGagne \/>\}/);
  });
});

describe("la fiche d'un acheteur au registre des entreprises", () => {
  // La forme relevée sur la fiche d'une commune le 12/10/2026 ; l'élu est inventé, et ne doit JAMAIS ressortir.
  const COMMUNE = {
    siren: "216100000",
    nom_complet: "COMMUNE DE BOURG-TEMOIN",
    nature_juridique: "7210",
    activite_principale: "84.11Z",
    tranche_effectif_salarie: "12",
    annee_tranche_effectif_salarie: "2024",
    date_creation: "1973-08-03",
    etat_administratif: "A",
    nombre_etablissements: 9,
    nombre_etablissements_ouverts: 7,
    dirigeants: [],
    siege: { siret: "21610000000017", adresse: "2 PL DE LA MAIRIE 61000 BOURG-TEMOIN", code_postal: "61000", libelle_commune: "BOURG-TEMOIN", departement: "61" },
    complements: { collectivite_territoriale: { niveau: "Commune", elus: [{ nom: "ELUEINVENTEE", prenoms: "Camille", annee_de_naissance: "1970", fonction: "Maire" }] } },
  };

  test("l'organisme en clair : sa forme, son activité, son effectif et l'année où il a été relevé", () => {
    assert.deepEqual(lireFicheDuRegistre([COMMUNE], "216100000"), {
      siren: "216100000",
      siret: "21610000000017",
      nom: "COMMUNE DE BOURG-TEMOIN",
      forme: "Commune et commune nouvelle",
      naf: "84.11Z",
      activite: "Administration publique générale",
      adresse: "2 PL DE LA MAIRIE 61000 BOURG-TEMOIN",
      codePostal: "61000",
      ville: "BOURG-TEMOIN",
      departement: "61",
      effectif: "20 à 49 salariés",
      anneeDeLEffectif: "2024",
      creation: "1973",
      cessee: false,
      etablissements: 7,
    });
  });

  test("⚠️  les élus et les dirigeants que le registre rend ne sont jamais lus", () => {
    const rendu = JSON.stringify(lireFicheDuRegistre([{ ...COMMUNE, dirigeants: [{ nom: "DIRIGEANTINVENTE", prenoms: "Dominique", annee_de_naissance: "1965" }] }], "216100000"));
    for (const interdit of ["ELUEINVENTEE", "DIRIGEANTINVENTE", "1970", "1965", "Maire"]) assert.ok(!rendu.includes(interdit), interdit);
    const code = source("src/lib/registre/fiche.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/elus|dirigeants|naissance/.test(code), "ce module ne touche à aucune personne");
  });

  test("le registre cherche aussi par nom : seule la fiche du SIREN demandé compte", () => {
    assert.equal(lireFicheDuRegistre([{ ...COMMUNE, siren: "999999999" }], "216100000"), null);
    assert.equal(lireFicheDuRegistre([{ ...COMMUNE, siren: "999999999" }, COMMUNE], "216100000")?.siren, "216100000");
    for (const [resultats, siren] of [[null, "216100000"], [{}, "216100000"], [["texte", null], "216100000"], [[COMMUNE], "21610000"], [[COMMUNE], ""]] as const) assert.equal(lireFicheDuRegistre(resultats, siren), null);
  });

  test("⚠️  un code sans libellé rend un champ VIDE ; « NN » n'est pas « zéro salarié » ; un nom non diffusible n'est pas un nom", () => {
    const f = lireFicheDuRegistre([{ siren: "216100000", nom_complet: "[NON-DIFFUSIBLE]", nature_juridique: "0001", activite_principale: "99.99X", tranche_effectif_salarie: "NN", annee_tranche_effectif_salarie: "2024", etat_administratif: "C", siege: { adresse: "[NON-DIFFUSIBLE]", siret: "pas un siret" } }], "216100000")!;
    assert.deepEqual([f.nom, f.forme, f.activite, f.naf, f.effectif, f.anneeDeLEffectif, f.adresse, f.siret, f.creation, f.cessee, f.etablissements], ["", "", "", "99.99X", "", "", "", "", "", true, null]);
    assert.deepEqual([nomDiffusible("[NON-DIFFUSIBLE]"), nomDiffusible("  Non diffusible "), nomDiffusible(" MENUISERIE D'ESSAI ")], ["", "", "MENUISERIE D'ESSAI"]);
    // Une tranche inconnue de nos tables ne rend ni libellé ni année.
    assert.deepEqual([lireFicheDuRegistre([{ ...COMMUNE, tranche_effectif_salarie: "77" }], "216100000")!.effectif, lireFicheDuRegistre([{ ...COMMUNE, tranche_effectif_salarie: "77" }], "216100000")!.anneeDeLEffectif], ["", ""]);
  });

  test("le SIREN d'un acheteur se tire d'un SIREN ou d'un SIRET — et de rien d'autre", () => {
    assert.deepEqual(["21610000000017", "216 100 000 00017", "216.100.000", "216100000"].map(sirenDe), ["216100000", "216100000", "216100000", "216100000"]);
    // Le numéro interne d'une plateforme, un code postal, un numéro de TVA, rien.
    assert.deepEqual(["8011", "61000", "FR21216100000", "2161000000001", "", null, undefined].map(sirenDe), ["", "", "", "", "", "", ""]);
  });

  test("les nomenclatures sont celles que le service de l'État publie : leurs comptes, et quelques libellés", () => {
    assert.deepEqual([Object.keys(TRANCHES_D_EFFECTIF).length, Object.keys(NATURES_JURIDIQUES).length, Object.keys(ACTIVITES).length], [16, 260, 732]);
    assert.deepEqual([TRANCHES_D_EFFECTIF["42"], NATURES_JURIDIQUES["7346"], NATURES_JURIDIQUES["5710"], ACTIVITES["43.32A"]], ["1 000 à 1 999 salariés", "Communauté de communes", "SAS, société par actions simplifiée", "Travaux de menuiserie bois et PVC"]);
    // Recopiées sans leurs espaces de fin de ligne.
    for (const table of [TRANCHES_D_EFFECTIF, NATURES_JURIDIQUES, ACTIVITES]) for (const libelle of Object.values(table)) assert.equal(libelle, libelle.trim());
  });

  test("l'appel : neuf chiffres et rien d'autre ; un registre muet n'empêche rien", async () => {
    repondre = () => json({ total_results: 1, results: [COMMUNE] });
    assert.equal((await ficheAuRegistre("216100000"))?.forme, "Commune et commune nouvelle");
    assert.deepEqual([appels[0].hostname, appels[0].searchParams.get("q"), appels[0].searchParams.get("per_page")], ["recherche-entreprises.api.gouv.fr", "216100000", "1"]);
    appels = [];
    for (const faux of ["", "21610000000017", "abc", "216 100 000"]) assert.equal(await ficheAuRegistre(faux), null);
    assert.equal(appels.length, 0);
    repondre = () => json({}, 503);
    assert.equal(await ficheAuRegistre("216100000"), null);
    repondre = () => {
      throw new TypeError("fetch failed");
    };
    assert.equal(await ficheAuRegistre("216100000"), null);
  });

  test("⚠️  le dossier ne prend pas le numéro interne d'une plateforme pour un SIRET", () => {
    const avis = (identifiant: string) => ({
      EFORMS: { ContractNotice: { "ext:UBLExtensions": { "efac:Organizations": { "efac:Organization": { "efac:Company": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" }, "cac:PartyName": { "cbc:Name": v("Commune de Bourg-Témoin") }, "cac:PartyLegalEntity": { "cbc:CompanyID": v(identifiant, { "@schemeName": "eu" }) } } } } }, "cac:ContractingParty": { "cac:Party": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" } } } } },
    });
    // Relevé sur 222 avis européens : 83 rangent là un numéro de quatre ou cinq chiffres.
    assert.deepEqual(["8011", "80110", "216 100 000 00017", "216100000", "99DE9CE9-F999"].map((i) => lireDossier(avis(i)).acheteur.siret), ["", "", "21610000000017", "216100000", ""]);
    assert.equal(lireDossier({ FNSimple: { organisme: { nomOfficiel: "x", codeIdentificationNational: "61000" } } }).acheteur.siret, "");
  });
});

describe("le contact de l'avis, mis en forme pour le carnet", () => {
  const contact = (suite: Partial<{ nom: string; fonction: string; courriel: string; telephone: string }> = {}) => ({ nom: "", fonction: "", courriel: "marches@bourg-temoin.example", telephone: "", ...suite });

  test("une personne, un service, une fonction : ce qu'un avis appelle « contact »", () => {
    for (const personne of ["Camille Exemple", "DUPONT Camille", "Mme Camille Dupont-Martin", "M. Jean-Pierre DE LA FONTAINE", "Dominique d'Exemple"]) assert.equal(ressembleAUnePersonne(personne), true, personne);
    // « La », « Le » ouvrent une fonction (« la Présidente ») — et bien des prénoms et des noms.
    for (const personne of ["Laurent Lefèvre", "Léa Lacroix", "LEROY Laura", "Mme Laure Lesage"]) assert.equal(ressembleAUnePersonne(personne), true, personne);
    // Des MOTS entiers, pas des morceaux : « ville », « marche », « centre », « sa » se cachent dans des noms de famille.
    for (const personne of ["Camille Villeneuve", "MARCHETTI Dominique", "Jean Centreville", "Camille Sagan", "Dominique Lasserre"]) assert.equal(ressembleAUnePersonne(personne), true, personne);
    for (const autre of ["", "Service de la commande publique", "Monsieur le Maire", "Mme la Présidente", "Mairie", "Dupont", "SDIS 14", "marches@bourg-temoin.example", "Direction des achats", "Cellule marchés", "Le service technique de la commune de Bourg", "Pôle Finances", "CCAS de Bourg", "Établissement public", "Société Témoin SA", "Les Services Techniques", "Voir sur la plateforme indiquée", "Camille 2", "Camille Dupont3"]) {
      assert.equal(ressembleAUnePersonne(autre), false, autre);
    }
  });

  test("⚠️  le NOM en capitales se reconnaît, avant ou après le prénom ; sans capitales, le premier mot est le prénom", () => {
    const identite = (nom: string) => {
      const f = contactDuCarnet(contact({ nom }), "Commune de Bourg-Témoin")!;
      return [f.first_name, f.last_name];
    };
    assert.deepEqual(identite("DUPONT Camille"), ["Camille", "DUPONT"]);
    assert.deepEqual(identite("Camille DUPONT"), ["Camille", "DUPONT"]);
    assert.deepEqual(identite("M. Jean-Pierre DE LA FONTAINE"), ["Jean-Pierre", "DE LA FONTAINE"]);
    assert.deepEqual(identite("Mme Camille Dupont"), ["Camille", "Dupont"]);
    assert.deepEqual(identite("CAMILLE DUPONT"), ["CAMILLE", "DUPONT"]);
  });

  test("un service garde son libellé entier ; sans nom, la fiche dit d'où elle vient", () => {
    assert.deepEqual(contactDuCarnet(contact({ nom: "Service de la commande publique", fonction: "Secrétariat" }), "Commune de Bourg-Témoin"), {
      first_name: "Service de la commande publique",
      company_name: "Commune de Bourg-Témoin",
      designation: "Secrétariat",
      email_ids: [{ email_id: "marches@bourg-temoin.example", is_primary: 1 }],
    });
    assert.equal(contactDuCarnet(contact({ nom: "Monsieur le Maire" }), "x")!.first_name, "Monsieur le Maire");
    // Une adresse recopiée dans la case du nom (six avis sur 300) n'est pas un nom.
    assert.deepEqual([contactDuCarnet(contact({ nom: "marches@bourg-temoin.example" }), "")!.first_name, contactDuCarnet(contact(), "")!.first_name], ["Contact marchés publics", "Contact marchés publics"]);
    assert.ok(!("company_name" in contactDuCarnet(contact(), "  ")!));
  });

  test("⚠️  le téléphone que Frappe accepte : vingt caractères, des chiffres et + - . ( ) — mesuré sur un vrai site", () => {
    assert.deepEqual(
      ["02 61 91 00 22", "+33 2 61 91 00 22", "02.61.91.00.22", "02-61-91-00-22", "0261910022 / 0661910022", "02 61 91 00 22 poste 14", "Tél : 02 61 91 00 22", "+33 (0)2 61 91 00 22 puis 2", "voir le règlement", "", "12 34"].map(telephoneAcceptable),
      ["02 61 91 00 22", "+33 2 61 91 00 22", "02.61.91.00.22", "02-61-91-00-22", "0261910022", "02 61 91 00 22", "02 61 91 00 22", "+33 (0)2 61 91 00 22", "", "", ""],
    );
    // Deux numéros accolés : le premier, entier — pas vingt caractères pris au hasard.
    assert.deepEqual(
      ["02 61 91 00 22 02 61 91 00 23", "0261910022 0661910022", "+33 2 61 91 00 22 +33 6 61 91 00 23", "02.61.91.00.22-02.61.91.00.23", "12345 67890 12345 67890 12"].map(telephoneAcceptable),
      // Le dernier n'a aucun repère : coupé à un séparateur, jamais au milieu d'un groupe (« 12345 67890 12345 67 »).
      ["02 61 91 00 22", "0261910022", "+33 2 61 91 00 22", "02.61.91.00.22", "12345 67890 12345"],
    );
    for (const brut of ["02 61 91 00 22 / 02 61 91 00 23 / 02 61 91 00 24", "+33 (0)2 61 91 00 22 ou 23 ou 24 ou 25"]) {
      const rendu = telephoneAcceptable(brut);
      assert.ok(rendu.length <= 20 && /^[0-9 +\-.()]+$/.test(rendu) && rendu.replace(/\D/g, "").length >= 8, `« ${brut} » → « ${rendu} »`);
    }
  });

  test("l'adresse que Frappe accepte : la première bien formée d'un champ qui en porte parfois deux", () => {
    assert.deepEqual(
      ["marches@bourg-temoin.example", " a@x.example ; b@x.example", "mailto:a@x.example", "<a@x.example>", "pas une adresse", "a@b", "a b@x.example", ""].map(adresseAcceptable),
      ["marches@bourg-temoin.example", "a@x.example", "a@x.example", "a@x.example", "", "", "b@x.example", ""],
    );
  });

  test("⚠️  rien d'utilisable pour joindre : pas de fiche ; ce qui ne passe pas est laissé, le reste s'écrit", () => {
    assert.equal(contactDuCarnet({ nom: "Camille Exemple", fonction: "", courriel: "", telephone: "" }, "x"), null);
    assert.equal(contactDuCarnet({ nom: "Camille Exemple", fonction: "", courriel: "pas une adresse", telephone: "voir le règlement" }, "x"), null);
    const f = contactDuCarnet({ nom: "Camille Exemple", fonction: "", courriel: "pas une adresse", telephone: "02 61 91 00 22 poste 14" }, "x")!;
    assert.deepEqual([f.email_ids, f.phone_nos], [undefined, [{ phone: "02 61 91 00 22", is_primary_mobile_no: 1 }]]);
  });

  test("un champ de plus de 140 caractères fait refuser le contact entier chez Frappe : tout est borné", () => {
    const f = contactDuCarnet({ nom: `Service ${"des affaires générales ".repeat(12)}`, fonction: "Responsable ".repeat(20), courriel: "a@x.example", telephone: "" }, "Syndicat intercommunal ".repeat(12))!;
    for (const champ of ["first_name", "company_name", "designation"]) assert.ok(String(f[champ]).length <= 140, champ);
    assert.ok(String(f.first_name).endsWith("…"));
  });

  test("⚠️  le nom d'une PERSONNE désignée comme contact ne part pas au modèle, même redit dans une phrase libre", () => {
    const texte = "Renseignements auprès de Mme Camille DUPONT, ou de camille  dupont au secrétariat.\nNom complet de l'acheteur : Commune de Bourg-Témoin";
    assert.equal(sansLeContact(texte, { nom: "Mme Camille DUPONT" }), "Renseignements auprès de le contact de l'acheteur, ou de le contact de l'acheteur au secrétariat.\nNom complet de l'acheteur : Commune de Bourg-Témoin");
    // Un service ou l'acheteur lui-même ne sont pas retirés : l'avis y perdrait son acheteur.
    for (const nom of ["Commune de Bourg-Témoin", "Service de la commande publique", "", "Dupont"]) assert.equal(sansLeContact(texte, { nom }), texte, nom);
    assert.equal(sansLeContact(texte, null), texte);
    // Un point dans un nom est un point : « J. Dupont » ne retire pas « JxDupont ».
    assert.equal(sansLeContact("Écrire à J. Dupont, pas à J/ Dupont.", { nom: "J. Dupont" }), "Écrire à le contact de l'acheteur, pas à J/ Dupont.");
    // Un nom porteur de caractères spéciaux ne casse pas la recherche.
    assert.equal(sansLeContact("Voir M. Jean (dit J.) Dupont.", { nom: "Jean D'Exemple" }), "Voir M. Jean (dit J.) Dupont.");
    assert.match(source("src/lib/marches/resume.ts"), /const texte = sansLeContact\(prepare\.texte, lireDossier\(params\.corps\)\.contact\);/);
  });
});

describe("ajouter le contact au carnet, et le rattacher à l'affaire", () => {
  const CONTACT = { nom: "DUPONT Camille", fonction: "Service des marchés", courriel: "marches@bourg-temoin.example", telephone: "02 61 91 00 14" };

  /** Un carnet de papier : il note ce qu'on lui demande, et refuse ce qu'on lui dit de refuser. */
  function carnet(options: { connus?: string[]; dejaLies?: string[]; refuse?: "creer" | "rattacher" | "lire" } = {}) {
    const journal: unknown[][] = [];
    const moyens: Carnet = {
      lister: async (doctype, o) => {
        journal.push(["lister", doctype, o.filtres]);
        return (options.connus ?? []).map((name) => ({ name }));
      },
      creer: async (doctype, doc) => {
        journal.push(["creer", doctype, doc]);
        if (options.refuse === "creer") throw new Error("Contact refusé");
        return { name: "Camille DUPONT" };
      },
      lire: async (doctype, nom) => {
        journal.push(["lire", doctype, nom]);
        if (options.refuse === "lire") throw new Error("lecture refusée");
        return { contacts: (options.dejaLies ?? []).map((contact) => ({ contact })) };
      },
      rattacher: async (affaire, contact) => {
        journal.push(["rattacher", affaire, contact]);
        if (options.refuse === "rattacher") throw new Error("rattachement refusé");
      },
    };
    return { moyens, journal };
  }

  test("cherché par son adresse, créé, puis rattaché à l'affaire", async () => {
    const { moyens, journal } = carnet();
    assert.deepEqual(await inscrireAuCarnet(CONTACT, "Commune de Bourg-Témoin", "CRM-DEAL-2026-00042", moyens), { contact: "Camille DUPONT", existait: false, rattache: true });
    assert.deepEqual(journal.map((j) => j.slice(0, 2)), [["lister", "Contact"], ["creer", "Contact"], ["lire", "CRM Deal"], ["rattacher", "CRM-DEAL-2026-00042"]]);
    assert.deepEqual(journal[0][2], { email_id: "marches@bourg-temoin.example" });
    assert.deepEqual(journal[1][2], {
      first_name: "Camille",
      last_name: "DUPONT",
      company_name: "Commune de Bourg-Témoin",
      designation: "Service des marchés",
      email_ids: [{ email_id: "marches@bourg-temoin.example", is_primary: 1 }],
      phone_nos: [{ phone: "02 61 91 00 14", is_primary_mobile_no: 1 }],
    });
    assert.equal(journal[3][2], "Camille DUPONT");
  });

  test("⚠️  déjà au carnet : il n'y est pas inscrit une seconde fois", async () => {
    const { moyens, journal } = carnet({ connus: ["Camille DUPONT-1"] });
    assert.deepEqual(await inscrireAuCarnet(CONTACT, "x", "CRM-DEAL-2026-00042", moyens), { contact: "Camille DUPONT-1", existait: true, rattache: true });
    assert.ok(!journal.some((j) => j[0] === "creer"));
    assert.deepEqual(journal.at(-1), ["rattacher", "CRM-DEAL-2026-00042", "Camille DUPONT-1"]);
  });

  test("⚠️  déjà rattaché : Frappe le rattacherait une SECONDE fois — l'affaire est relue avant", async () => {
    const { moyens, journal } = carnet({ connus: ["Camille DUPONT"], dejaLies: ["Autre Contact", "Camille DUPONT"] });
    assert.deepEqual(await inscrireAuCarnet(CONTACT, "x", "CRM-DEAL-2026-00042", moyens), { contact: "Camille DUPONT", existait: true, rattache: true });
    assert.ok(!journal.some((j) => j[0] === "rattacher"));
  });

  test("sans affaire, le carnet seul ; sans adresse, pas de recherche de doublon", async () => {
    const { moyens, journal } = carnet();
    assert.deepEqual(await inscrireAuCarnet(CONTACT, "x", null, moyens), { contact: "Camille DUPONT", existait: false, rattache: null });
    assert.deepEqual(journal.map((j) => j[0]), ["lister", "creer"]);
    const sansAdresse = carnet({ connus: ["Quelqu'un d'autre"] });
    await inscrireAuCarnet({ ...CONTACT, courriel: "" }, "x", null, sansAdresse.moyens);
    assert.deepEqual(sansAdresse.journal.map((j) => j[0]), ["creer"]);
  });

  test("⚠️  un rattachement refusé ne défait pas la fiche : elle est au carnet, et on le dit", async () => {
    for (const refuse of ["rattacher", "lire"] as const) {
      const { moyens } = carnet({ refuse });
      assert.deepEqual(await inscrireAuCarnet(CONTACT, "x", "CRM-DEAL-2026-00042", moyens), { contact: "Camille DUPONT", existait: false, rattache: false });
    }
    await assert.rejects(() => inscrireAuCarnet(CONTACT, "x", "CRM-DEAL-2026-00042", carnet({ refuse: "creer" }).moyens), /Contact refusé/);
  });

  test("rien pour le joindre : rien n'est écrit, et la raison est dite", async () => {
    const { moyens, journal } = carnet();
    await assert.rejects(() => inscrireAuCarnet({ nom: "Camille Exemple", fonction: "", courriel: "", telephone: "" }, "x", null, moyens), ContactInutilisable);
    assert.deepEqual(journal, []);
  });

  test("ce que l'écran dit après le geste", () => {
    assert.equal(phraseDuCarnet({ contact: "x", existait: false, rattache: null }), "Ajouté à vos interlocuteurs.");
    assert.equal(phraseDuCarnet({ contact: "x", existait: false, rattache: true }), "Ajouté à vos interlocuteurs, et rattaché à l'affaire.");
    assert.equal(phraseDuCarnet({ contact: "x", existait: true, rattache: true }), "Ce contact était déjà dans vos interlocuteurs, et rattaché à l'affaire.");
    assert.equal(phraseDuCarnet({ contact: "x", existait: false, rattache: false }), "Ajouté à vos interlocuteurs — mais il n'a pas pu être rattaché à l'affaire.");
  });
});

describe("l'acheteur, lu dans le code", () => {
  const route = source("src/app/api/crm/marches/avis/[id]/acheteur/route.ts");

  test("⚠️  le nom et le SIRET viennent de l'AVIS relu au BOAMP, jamais du navigateur", () => {
    assert.ok(route.indexOf("await gardeDesMarches(") < route.indexOf("identifiantValide(id)") && route.indexOf("identifiantValide(id)") < route.indexOf("annonceEntiere(id)"));
    assert.ok(!/searchParams|request\.json|request\.body/.test(route), "la requête ne porte que le numéro de l'avis");
    assert.match(route, /const acheteur = entiere\.annonce\.acheteur \|\| dossier\.acheteur\.nom;/);
    assert.match(route, /const siren = sirenDe\(dossier\.acheteur\.siret\);/);
    // Le corps de l'avis ne sort pas : seul ce qu'on en a lu part au navigateur.
    assert.equal(route.match(/entiere\.corps/g)?.length, 1);
  });

  test("ni modèle, ni crédits, ni base, ni bride : c'est un volet qu'on déplie", () => {
    assert.ok(!/callLlm|debitCredits|RateLimit\(|from "@\/lib\/db/.test(route));
    for (const fichier of ["src/lib/registre/registre.ts", "src/lib/registre/fiche.ts", "src/lib/marches/attribution.ts"]) assert.ok(!/from "@\/lib\/db/.test(source(fichier)), fichier);
  });

  test("les deux sources sont indépendantes : le BOAMP en panne ne prive pas de la fiche du registre", () => {
    assert.match(route, /const ouMuet = <T,>\(lecture: Promise<T>\): Promise<T \| null> =>\s+lecture\.catch\(\(err: unknown\) => \{\s+if \(err instanceof BoampIndisponible\) return null;\s+throw err;/);
    assert.match(route, /ouMuet\(attributionsDe\(acheteur, maintenant\)\),/);
  });

  test("⚠️  les nomenclatures (60 Ko) ne partent pas au navigateur : aucun écran ne les importe", () => {
    const composants = readdirSync(path.join(racine, "src/components"), { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
    assert.ok(composants.length > 100);
    for (const f of composants) {
      const code = source(`src/components/${f}`);
      assert.ok(!/from "@\/lib\/registre\/(nomenclatures|registre)"/.test(code), f);
      // De la fiche, un écran ne prend que le TYPE.
      for (const ligne of code.split("\n").filter((l) => l.includes('from "@/lib/registre/fiche"'))) assert.match(ligne, /^import type /, f);
    }
  });

  test("le volet « L'acheteur » ne lit rien avant d'être ouvert, et ne relit rien une fois vu", () => {
    const vue = source("src/components/crm/marches/dossier-du-marche.tsx");
    // Dans `basculer` même — le tableau de bord a depuis un second chemin vers ce volet (`amener`), qui le marque aussi.
    assert.match(vue, /const basculer = \(cle: CleDeVolet\) => \(\) => \{\n\s+if \(cle === "acheteur"\) setAcheteurVu\(true\);/);
    assert.match(vue, /garde=\{acheteurVu\}/);
    assert.match(vue, /\{ouvert \|\| garde \? \(\s+<div hidden=\{!ouvert\}/);
    // Le bouton du carnet n'existe que si l'avis donne de quoi joindre le contact.
    assert.match(vue, /carnet=\{contact && contactDuCarnet\(contact, nomDeLAcheteur\) \? <ContactAuCarnet/);
  });
});
