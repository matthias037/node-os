import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { metierDe } from "@/config/metiers";
import { CATEGORIES, categoriesProposees } from "@/lib/erp/documents";
import { metierDuNaf } from "@/lib/metier/naf";
import { TUILES_A_CHAMPS_MAISON, lireLesChiffres, type Lecteurs } from "@/lib/metier/chiffres";
import {
  ARTICLES_CARROSSERIE,
  CONTROLES_AVANT_LIVRAISON,
  ETAPES,
  ETAPES_FABRICATION,
  ETAPES_REPARATION,
  chargeUtile,
  chassisEnRetard,
  controlesRestants,
  etapesDe,
  natureDeLEtape,
  numeroDeSerieSuivant,
  titreDuDossier,
  SUR_PARC,
  TAUX_DE_DEPART,
  changerEtape,
  chiffrer,
  correspond,
  dossierVide,
  ecrireDossier,
  ecrireTaux,
  enRetard,
  etapeSuivante,
  etatDuProjet,
  formeDImmatriculation,
  joursSurParc,
  lignesDuDevis,
  lireDossier,
  lireTaux,
  montantPiece,
  nomDuDossier,
  normaliserImmatriculation,
  prochainGeste,
  repartition,
  resumeDuParc,
  GENRES_A_HEURES,
  vinValide,
  type Choc,
  type DossierCarrosserie,
  type Taux,
} from "@/lib/erp/carrosserie";
import { DOCUMENTS_DE_CARROSSERIE, documentsDeLaNature, nomDuDocumentDeCarrosserie, rendreDocumentDeCarrosserie } from "@/lib/erp/carrosserie-documents";
import { METIERS_INDUSTRIELS, aDesDossiers, fabriqueSurChassis } from "@/config/metiers";

const TAUX: Taux = { heures: { t1: 50, t2: 60, t3: 70, peinture: 64, mecanique: 55 }, ingredients: 30, tva: 20, regles: true };

function choc(zone: string, pieces: Choc["pieces"], heures: Partial<Choc["heures"]>): Choc {
  return { id: zone, zone, pieces, heures: { t1: 0, t2: 0, t3: 0, peinture: 0, mecanique: 0, ...heures } };
}

const PARE_CHOCS = { id: "p1", reference: "9816524780", libelle: "Pare-chocs avant", quantite: 1, prix: 320, remise: 10, reemploi: false };
const OPTIQUE = { id: "p2", reference: "", libelle: "Optique droit", quantite: 1, prix: 180, remise: 0, reemploi: true };

function dossier(partiel: Partial<DossierCarrosserie> = {}): DossierCarrosserie {
  return { ...dossierVide("2026-10-10"), ...partiel };
}

// ════════════════════════════════════════════════════════════════════════════

describe("le métier « Carrosserie & réparation auto »", () => {
  test("il vend, achète les pièces et encaisse — sans fabrication ni stock", () => {
    const m = metierDe("carrosserie");
    assert.equal(m.id, "carrosserie");
    assert.equal(m.industrie, undefined);
    assert.ok(m.ecrans?.includes("devis") && m.ecrans.includes("commandes-fournisseur") && m.ecrans.includes("articles"));
    assert.ok(!m.ecrans?.includes("ordres-fabrication") && !m.ecrans?.includes("entrepots"));
    assert.equal(fabriqueSurChassis("carrosserie"), false, "le carrossier auto répare, il ne construit pas");
    assert.deepEqual([...m.tuiles], ["a-encaisser", "en-retard", "vehicules-sur-parc", "attente-accord"]);
    assert.equal(m.mots?.articles?.libelle, "Pièces & main-d'œuvre");
  });

  test("il se propose aux codes 45.20A et 45.20B, et le commerce automobile reste du négoce", () => {
    assert.equal(metierDuNaf("45.20A"), "carrosserie");
    assert.equal(metierDuNaf("4520B"), "carrosserie");
    assert.equal(metierDuNaf("45.11Z"), "negoce");
    assert.equal(metierDuNaf("45.40Z"), "negoce");
  });

  test("ses documents passent en premier sur une fiche : photos, expertise, carte grise", () => {
    const docs = metierDe("carrosserie").documents ?? [];
    for (const c of docs) assert.ok(Object.hasOwn(CATEGORIES, c), c);
    assert.deepEqual(categoriesProposees(docs).slice(0, 3), ["photo-avant", "photo-apres", "rapport-expertise"]);
  });

  test("le panneau Documents d'une fiche lit les documents d'un métier qui ne fabrique pas", () => {
    const panneau = readFileSync(new URL("../src/components/erp/documents.tsx", import.meta.url), "utf8");
    assert.match(panneau, /profil\?\.documents \?\? \(metier \? metierDe\(metier\)\.documents : undefined\)/);
  });

  test("le menu, la barre du téléphone et le tableau de bord mènent aux dossiers — pour les deux carrosseries seulement", () => {
    assert.deepEqual(
      ["carrosserie", "carrosserie-industrielle", "chaudronnerie", "negoce", "tout"].map(aDesDossiers),
      [true, true, false, false, false],
    );
    const barre = readFileSync(new URL("../src/components/erp/sidebar.tsx", import.meta.url), "utf8");
    assert.match(barre, /aDesDossiers\(metier\) \? \(/);
    assert.match(barre, /href=\{DOSSIERS_VEHICULES\.href\}/);
    assert.match(readFileSync(new URL("../src/config/erp-navigation.ts", import.meta.url), "utf8"), /DOSSIERS_VEHICULES: EntreeMenu = \{ href: "\/erp\/carrosserie"/);
    assert.match(barre, /raccourcis\(retires, aDesDossiers\(metier\)\)/);
    const tableau = readFileSync(new URL("../src/components/erp/tableau-bord.tsx", import.meta.url), "utf8");
    assert.match(tableau, /aDesDossiers\(metier\) \? \(/);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("les étapes d'un dossier", () => {
  test("réception → expertise → réparation → prêt → restitué ; sans assurance, l'expertise est sautée", () => {
    assert.deepEqual([...ETAPES_REPARATION], ["reception", "expertise", "reparation", "pret", "restitue"]);
    assert.equal(etapeSuivante("reception", true), "expertise");
    assert.equal(etapeSuivante("reception", false), "reparation");
    assert.equal(etapeSuivante("expertise", false), "reparation");
    assert.equal(etapeSuivante("pret", true), "restitue");
    assert.equal(etapeSuivante("restitue", true), null);
  });

  test("un dossier restitué est un projet terminé ; les autres restent ouverts", () => {
    for (const e of ETAPES) assert.equal(etatDuProjet(e), e === "restitue" || e === "livre" ? "Completed" : "Open");
    assert.deepEqual([...SUR_PARC], ["reception", "expertise", "reparation", "pret", "fabrication", "controle"]);
  });

  test("changer d'étape l'écrit au journal, et la restitution prend la date du jour", () => {
    const d = changerEtape(changerEtape(dossier(), "reparation", "2026-10-12"), "restitue", "2026-10-15");
    assert.deepEqual(
      d.historique.map((h) => `${h.etape}@${h.le}`),
      ["reception@2026-10-10", "reparation@2026-10-12", "restitue@2026-10-15"],
    );
    assert.equal(d.restitution?.le, "2026-10-15");
    // Même étape : rien ne change, rien n'est écrit deux fois.
    assert.equal(changerEtape(d, "restitue", "2026-10-16"), d);
  });

  test("ce qui reste à faire suit le dossier", () => {
    assert.equal(prochainGeste(dossier()), "Chiffrer les dégâts");
    const chiffre = dossier({ chocs: [choc("Avant", [], { t1: 1 })] });
    assert.equal(prochainGeste(chiffre), "Créer le devis");
    assert.equal(prochainGeste({ ...chiffre, devis: "DEV-1" }), "Faire signer l'ordre de réparation");
    const assure = { ...chiffre, devis: "DEV-1", assurance: { ...chiffre.assurance, priseEnCharge: true } };
    assert.equal(prochainGeste(assure), "Faire venir l'expert");
    assert.equal(prochainGeste({ ...assure, etape: "expertise" }), "Noter l'expert et sa date de passage");
    assert.equal(prochainGeste({ ...assure, etape: "expertise", assurance: { ...assure.assurance, expert: "Cabinet X" } }), "Attendre l'accord de l'assureur");
    assert.equal(prochainGeste({ ...assure, etape: "restitue" }), "Facturer");
    assert.equal(prochainGeste({ ...assure, etape: "restitue", facture: "FV-1" }), "Dossier terminé");
  });

  test("jours sur parc, retard, et le compte par étape", () => {
    const d = dossier({ restitutionPrevue: "2026-10-14" });
    assert.equal(joursSurParc(d, "2026-10-17"), 7);
    assert.equal(enRetard(d, "2026-10-14"), false, "promis aujourd'hui : pas encore en retard");
    assert.equal(enRetard(d, "2026-10-15"), true);
    const rendu = changerEtape(d, "restitue", "2026-10-16");
    assert.equal(enRetard(rendu, "2026-10-20"), false);
    assert.equal(joursSurParc(rendu, "2026-10-30"), 6, "compté jusqu'à la restitution");
    const r = resumeDuParc([d, rendu, dossier({ etape: "expertise" })], "2026-10-17");
    assert.equal(r.surParc, 2);
    assert.equal(r.parEtape.restitue, 1);
    assert.equal(r.parEtape.expertise, 1);
    assert.equal(r.enRetard, 1);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("le véhicule", () => {
  test("une plaque SIV s'écrit comme sur le véhicule ; une ancienne ou étrangère est seulement mise en majuscules", () => {
    assert.equal(normaliserImmatriculation("ab123cd"), "AB-123-CD");
    assert.equal(normaliserImmatriculation(" ab 123 cd "), "AB-123-CD");
    assert.equal(normaliserImmatriculation("ab-123-cd"), "AB-123-CD");
    assert.equal(normaliserImmatriculation("1234 ab 75"), "1234 AB 75");
    assert.equal(normaliserImmatriculation("B-AB 1234"), "B-AB 1234");
    assert.equal(normaliserImmatriculation("<script>"), "SCRIPT");
    assert.equal(formeDImmatriculation("AB-123-CD"), "siv");
    assert.equal(formeDImmatriculation("1234 AB 75"), "fni");
    assert.equal(formeDImmatriculation("123 ABC 2A"), "fni");
    assert.equal(formeDImmatriculation("XYZ"), null);
  });

  test("un VIN a 17 caractères, sans I, O ni Q ; vide, il est accepté", () => {
    assert.equal(vinValide(""), true);
    assert.equal(vinValide("VF3ABCDEF12345678"), true);
    assert.equal(vinValide("vf3abcdef12345678"), true);
    assert.equal(vinValide("VF3ABCDEF1234567"), false);
    assert.equal(vinValide("VF3OBCDEF12345678"), false);
  });

  test("le nom du projet est lisible dans le planning, et borné", () => {
    const d = dossierVide("2026-10-17");
    d.vehicule.immatriculation = "AB-123-CD";
    assert.equal(nomDuDossier(d, "Mme Durand"), "AB-123-CD · Mme Durand · 17/10/2026");
    assert.ok(nomDuDossier(d, "x".repeat(500)).length <= 140);
  });

  test("on retrouve un dossier par sa plaque tapée sans tirets, son client, sa marque, son sinistre", () => {
    const d = dossier({ vehicule: { ...dossierVide("").vehicule, immatriculation: "AB-123-CD", marque: "Peugeot" } });
    d.assurance.sinistre = "SIN-778";
    assert.ok(correspond("ab123", d, "Durand"));
    assert.ok(correspond("durand", d, "Durand"));
    assert.ok(correspond("peug", d, "Durand"));
    assert.ok(correspond("778", d, "Durand"));
    assert.ok(!correspond("renault", d, "Durand"));
    assert.ok(correspond("  ", d, "Durand"));
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("le dossier relu depuis Frappe", () => {
  test("un aller-retour rend le même dossier", () => {
    const d = dossier({ chocs: [choc("Avant droit", [PARE_CHOCS, OPTIQUE], { t2: 2.5, peinture: 3 })], devis: "DEV-0001" });
    d.vehicule.immatriculation = "AB-123-CD";
    d.assurance = { ...d.assurance, priseEnCharge: true, franchise: 300, montantAccorde: 1200 };
    assert.deepEqual(lireDossier(ecrireDossier(d)), d);
  });

  test("un JSON abîmé, vide ou hostile rend un dossier sûr, jamais une erreur", () => {
    for (const v of [null, "", "{", "[]", 42, '{"etape":"volee"}']) {
      const d = lireDossier(v, "2026-10-01");
      assert.equal(d.etape, "reception");
      assert.equal(d.recuLe, "2026-10-01");
      assert.deepEqual(d.chocs, []);
    }
    const d = lireDossier(
      JSON.stringify({
        chocs: [{ zone: "Avant", heures: { t1: -4, peinture: "2,5", t3: 1e9 }, pieces: [{ libelle: "x", prix: "abc", quantite: -1, remise: 250 }] }],
        assurance: { franchise: "-10", montantAccorde: "" },
        vehicule: { kilometrage: "NaN", immatriculation: "ab123cd" },
      }),
    );
    assert.deepEqual(d.chocs[0].heures, { t1: 0, t2: 0, t3: 999, peinture: 2.5, mecanique: 0 });
    assert.equal(d.chocs[0].pieces[0].prix, 0);
    assert.equal(d.chocs[0].pieces[0].quantite, 1);
    assert.equal(d.chocs[0].pieces[0].remise, 100);
    assert.equal(d.assurance.franchise, null);
    assert.equal(d.assurance.montantAccorde, null);
    assert.equal(d.vehicule.kilometrage, null);
    assert.equal(d.vehicule.immatriculation, "AB-123-CD");
  });

  test("les tailles sont bornées : un dossier ne grossit pas sans fin", () => {
    const enorme = { chocs: Array.from({ length: 50 }, () => ({ zone: "Avant", pieces: Array.from({ length: 200 }, () => ({ libelle: "p" })) })), historique: Array.from({ length: 300 }, () => ({ etape: "reception", le: "2026-10-01" })) };
    const d = lireDossier(JSON.stringify(enorme));
    assert.equal(d.chocs.length, 20);
    assert.equal(d.chocs[0].pieces.length, 60);
    assert.equal(d.historique.length, 50);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("les taux de l'atelier", () => {
  test("sans réglage : des taux de départ, marqués « à régler »", () => {
    const t = lireTaux(null);
    assert.deepEqual(t, TAUX_DE_DEPART);
    assert.equal(t.regles, false);
    // Une copie : la modifier ne touche pas les taux de départ.
    t.heures.t1 = 1;
    assert.equal(TAUX_DE_DEPART.heures.t1, 55);
  });

  test("enregistrés, ils sont « réglés » et relus tels quels ; un champ abîmé reprend sa valeur de départ", () => {
    const t = lireTaux(ecrireTaux(TAUX));
    assert.deepEqual(t, TAUX);
    const abime = lireTaux(JSON.stringify({ heures: { t1: "x", peinture: 70 }, tva: 300, regles: true }));
    assert.equal(abime.heures.t1, TAUX_DE_DEPART.heures.t1);
    assert.equal(abime.heures.peinture, 70);
    assert.equal(abime.tva, 100);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("le chiffrage par chocs", () => {
  const chocs = [choc("Avant droit", [PARE_CHOCS, OPTIQUE], { t1: 1, t2: 2.5, peinture: 3 }), choc("Côté droit", [], { t3: 1.5, peinture: 2, mecanique: 0.5 })];

  test("pièces remisées, heures au taux de leur nature, ingrédients d'après les heures de peinture", () => {
    assert.equal(montantPiece(PARE_CHOCS), 288);
    const c = chiffrer(chocs, TAUX);
    assert.equal(c.pieces, 468);
    assert.deepEqual(c.mainDOeuvre.t1, { heures: 1, montant: 50 });
    assert.deepEqual(c.mainDOeuvre.t2, { heures: 2.5, montant: 150 });
    assert.deepEqual(c.mainDOeuvre.t3, { heures: 1.5, montant: 105 });
    assert.deepEqual(c.mainDOeuvre.peinture, { heures: 5, montant: 320 });
    assert.deepEqual(c.mainDOeuvre.mecanique, { heures: 0.5, montant: 27.5 });
    assert.deepEqual(c.ingredients, { heures: 5, montant: 150 });
    assert.equal(c.heures, 10.5);
    // 468 + 50 + 150 + 105 + 320 + 27,5 + 150
    assert.equal(c.totalHT, 1270.5);
    assert.equal(c.tva, 254.1);
    assert.equal(c.totalTTC, 1524.6);
  });

  test("un chiffrage vide vaut zéro, sans ingrédients", () => {
    const c = chiffrer([], TAUX);
    assert.equal(c.totalTTC, 0);
    assert.equal(c.ingredients.montant, 0);
  });

  test("les centimes se comptent ligne par ligne, comme chez ERPNext", () => {
    const p = { ...PARE_CHOCS, prix: 19.99, remise: 33, quantite: 3 };
    // 19,99 × 0,67 = 13,3933 → 13,39 ; × 3 = 40,17
    assert.equal(montantPiece(p), 40.17);
  });

  test("les lignes du devis : pièces puis heures, choc par choc, ingrédients en dernier — prix dans `price_list_rate`", () => {
    const lignes = lignesDuDevis(chocs, TAUX);
    assert.deepEqual(
      lignes.map((l) => `${l.item_code}×${l.qty}@${l.price_list_rate}-${l.discount_percentage}%`),
      [
        "PIECE-CARROSSERIE×1@320-10%",
        "PIECE-CARROSSERIE×1@180-0%",
        "MO-TOLERIE-T1×1@50-0%",
        "MO-TOLERIE-T2×2.5@60-0%",
        "MO-PEINTURE×3@64-0%",
        "MO-TOLERIE-T3×1.5@70-0%",
        "MO-PEINTURE×2@64-0%",
        "MO-MECANIQUE×0.5@55-0%",
        "INGREDIENTS-PEINTURE×5@30-0%",
      ],
    );
    assert.equal(lignes[0].item_name, "Pare-chocs avant");
    assert.match(lignes[0].description, /Avant droit · réf\. 9816524780/);
    assert.match(lignes[1].description, /pièce de réemploi/);
    assert.equal(lignes[0].rate, 288);
    assert.ok(lignes.every((l) => l.uom === "Unit"));
    // Les lignes du devis donnent le même total HT que l'écran.
    const ht = lignes.reduce((s, l) => s + Math.round(l.qty * l.rate * 100) / 100, 0);
    assert.equal(Math.round(ht * 100) / 100, chiffrer(chocs, TAUX).totalHT);
  });

  test("une pièce vide ou une heure nulle ne part pas au devis", () => {
    const vide = { ...PARE_CHOCS, id: "v", libelle: "", reference: "", prix: 0 };
    const lignes = lignesDuDevis([choc("Avant", [vide, { ...OPTIQUE, quantite: 0 }], { t1: 0 })], TAUX);
    assert.deepEqual(lignes, []);
  });

  test("les articles du devis ont des codes stables — ils sont créés une fois, puis retrouvés", () => {
    const codes = Object.values(ARTICLES_CARROSSERIE).map((a) => a.code);
    assert.equal(new Set(codes).size, codes.length);
    for (const c of codes) assert.match(c, /^[A-Z0-9-]+$/);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("qui paie quoi", () => {
  const sans = dossierVide("").assurance;
  const avec = { ...sans, priseEnCharge: true, franchise: 300 };

  test("sans assurance, le client règle tout", () => {
    assert.deepEqual(repartition(1500, sans), { assureur: 0, client: 1500, explication: "Sans assurance : le client règle tout." });
  });

  test("avant l'accord : l'assureur paie le devis moins la franchise — et l'écran dit qu'on attend l'expert", () => {
    const r = repartition(1500, avec);
    assert.equal(r.assureur, 1200);
    assert.equal(r.client, 300);
    assert.match(r.explication, /franchise/);
    assert.match(r.explication, /En attente de l'accord/);
  });

  test("l'expert retient moins que le devis : le client paie aussi la différence", () => {
    const r = repartition(1500, { ...avec, montantAccorde: 1350 });
    assert.equal(r.assureur, 1050);
    assert.equal(r.client, 450);
    assert.match(r.explication, /franchise et ce que l'expert n'a pas retenu/);
  });

  test("l'expert retient plus que le devis : l'assureur ne paie jamais plus que la facture", () => {
    const r = repartition(1000, { ...avec, montantAccorde: 5000, franchise: 0 });
    assert.equal(r.assureur, 1000);
    assert.equal(r.client, 0);
    assert.equal(r.explication, "L'assureur règle tout.");
  });

  test("une franchise plus grosse que la réparation : l'assureur ne doit rien", () => {
    const r = repartition(200, { ...avec, montantAccorde: 200 });
    assert.equal(r.assureur, 0);
    assert.equal(r.client, 200);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("les documents à signer", () => {
  const d = dossier({ chocs: [choc("Avant droit", [PARE_CHOCS], { t2: 2, peinture: 1 })] });
  d.vehicule = { ...d.vehicule, immatriculation: "AB-123-CD", marque: "Peugeot", modele: "208", kilometrage: 84250 };
  d.assurance = { ...d.assurance, priseEnCharge: true, assureur: "Mutuelle <Test>", sinistre: "S-42", franchise: 250, cession: true };
  const ctx = { entreprise: "Carrosserie Martin", client: "Mme Durand", reference: "PROJ-0007", aujourdhui: "2026-10-17" };

  test("sept documents, chacun rangé dans sa catégorie : trois pour réparer, quatre pour livrer une fabrication", () => {
    assert.deepEqual(documentsDeLaNature("reparation").map((x) => x.id), ["ordre-reparation", "cession-creance", "pv-restitution"]);
    assert.deepEqual(documentsDeLaNature("fabrication").map((x) => x.id), ["pv-pesee", "certificat-carrossier", "declaration-ce", "pv-livraison"]);
    for (const x of DOCUMENTS_DE_CARROSSERIE) assert.ok(Object.hasOwn(CATEGORIES, x.categorie), x.id);
  });

  test("l'ordre de réparation : le véhicule, les travaux par choc, les totaux, le réemploi, « bon pour accord »", () => {
    const html = rendreDocumentDeCarrosserie("ordre-reparation", d, TAUX, ctx);
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /Ordre de réparation/);
    assert.match(html, /AB-123-CD/);
    assert.match(html, /84 250 km|84 250 km/);
    assert.match(html, /Avant droit/);
    assert.match(html, /Pare-chocs avant/);
    assert.match(html, /économie circulaire/);
    assert.match(html, /bon pour accord/);
    // 288 + 120 + 64 + 30 = 502 HT → 602,40 TTC
    assert.match(html, /602,40/);
  });

  test("tout ce qui vient d'une saisie est échappé", () => {
    for (const x of DOCUMENTS_DE_CARROSSERIE) {
      const html = rendreDocumentDeCarrosserie(x.id, d, TAUX, { ...ctx, client: "<script>alert(1)</script>" });
      assert.doesNotMatch(html, /<script>/, x.id);
    }
    assert.match(rendreDocumentDeCarrosserie("cession-creance", d, TAUX, ctx), /Mutuelle &lt;Test&gt;/);
  });

  test("la cession de créance nomme le sinistre, la franchise et la part de chacun", () => {
    const html = rendreDocumentDeCarrosserie("cession-creance", d, TAUX, ctx);
    assert.match(html, /S-42/);
    assert.match(html, /250,00/);
    assert.match(html, /Part estimée de l&#39;assureur|Part estimée de l'assureur/);
  });

  test("le PV de restitution dit « sans réserve » ou reprend les réserves", () => {
    const rendu = changerEtape(d, "restitue", "2026-10-20");
    assert.match(rendreDocumentDeCarrosserie("pv-restitution", rendu, TAUX, ctx), /sans réserve/);
    const avecReserves = { ...rendu, restitution: { le: "2026-10-20", kilometrage: 84260, heures: null, reserves: "Rayure sur la portière" } };
    const html = rendreDocumentDeCarrosserie("pv-restitution", avecReserves, TAUX, ctx);
    assert.match(html, /Rayure sur la portière/);
    assert.match(html, /sous les réserves ci-dessus/);
  });

  test("le nom du PDF dit le document, la plaque et la date", () => {
    assert.equal(nomDuDocumentDeCarrosserie("pv-restitution", d, "2026-10-17"), "PV de restitution AB-123-CD 17-10-2026.pdf");
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("les chiffres du tableau de bord", () => {
  test("trois tuiles comptent les projets par étape, chacune échoue seule", async () => {
    const vus: Record<string, unknown>[] = [];
    const lecteurs: Lecteurs = {
      lister: async () => [],
      compter: async (doctype, filtres) => {
        vus.push({ doctype, ...filtres });
        const etapes = (filtres.nodeos_etape as [string, string[]])[1];
        if (etapes.includes("pret")) throw new Error("refusé");
        return etapes.length === 1 ? 2 : 7;
      },
    };
    const lus = await lireLesChiffres(["vehicules-sur-parc", "attente-accord", "a-restituer"], lecteurs, "2026-10-17");
    assert.equal(lus["attente-accord"]?.valeur, 2);
    assert.equal(lus["attente-accord"]?.ton, "warn");
    // « Sur parc » compte les quatre étapes — dont « pret » : la lecture refusée le rend illisible.
    assert.equal(lus["vehicules-sur-parc"], null);
    assert.equal(lus["a-restituer"], null);
    assert.ok(vus.every((v) => v.doctype === "Project"));
    assert.deepEqual([...TUILES_A_CHAMPS_MAISON], ["vehicules-sur-parc", "attente-accord", "a-restituer"]);
  });
});

// ════════════════════════════════════════════════════════════════════════════

describe("l'écran", () => {
  const ecran = readFileSync(new URL("../src/components/erp/carrosserie/ecran.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../src/lib/erp/carrosserie-api.ts", import.meta.url), "utf8");

  test("il ne parle pas au réseau : il reçoit ses actions (la page d'essai lui passe des données inventées)", () => {
    assert.doesNotMatch(ecran, /from "@\/lib\/erp\/api"/);
    assert.doesNotMatch(ecran, /fetch\(/);
  });

  test("le devis recopie la TVA du modèle par défaut — sans quoi il sortirait à 0 %", () => {
    assert.match(api, /chargerLignesTaxe\("Sales Taxes and Charges Template", modele\.name\)/);
    assert.match(api, /is_default: 1, disabled: 0/);
  });

  test("un devis validé ne se réécrit pas ; une facture ne part que d'un devis validé", () => {
    assert.match(api, /existant\.docstatus === 0\) \{\s*await mettreAJourDocument\("Quotation"/);
    assert.match(api, /if \(devis\.docstatus !== 1\) throw/);
    assert.match(api, /make_sales_invoice", devis\.nom, \{ project: lu\.nom/);
  });

  test("un enregistrement n'écrase pas le changement d'un collègue", () => {
    assert.match(api, /if \(lu\.modifie && texte\(actuel\.modified\) !== lu\.modifie\) return \{ conflit: true \}/);
  });

  test("les photos s'ouvrent sur l'appareil photo du téléphone", () => {
    assert.match(ecran, /accept="image\/\*" capture="environment"/);
  });

  test("une seule action principale à la fois sur un dossier : « Enregistrer » prend la place du passage d'étape", () => {
    assert.match(ecran, /\{modifie \? \(\s*<Button variant="primary"/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// LA CARROSSERIE INDUSTRIELLE (17/10/2026 — l'exemple de Cornu, à Sées)
// ════════════════════════════════════════════════════════════════════════════

describe("le métier « Carrosserie industrielle »", () => {
  test("il fabrique (GPAO complète), suit chaque carrosserie par n° de série, et a les dossiers véhicules", () => {
    const m = metierDe("carrosserie-industrielle");
    assert.ok((METIERS_INDUSTRIELS as readonly string[]).includes("carrosserie-industrielle"));
    assert.deepEqual(m.ecrans, metierDe("chaudronnerie").ecrans);
    assert.equal(m.industrie?.suivi, "serie");
    assert.equal(m.industrie?.sousTraitance, true, "galvanisation, peinture poudre");
    assert.deepEqual([...m.tuiles], ["a-encaisser", "en-retard", "fabrications-en-cours", "vehicules-sur-parc"]);
    assert.equal(fabriqueSurChassis("carrosserie-industrielle"), true);
    assert.equal(aDesDossiers("carrosserie-industrielle"), true);
    for (const c of m.industrie?.documents ?? []) assert.ok(Object.hasOwn(CATEGORIES, c), c);
  });

  test("il se propose au code 29.20Z (Cornu) ; le reste de la division 29 reste « série »", () => {
    assert.equal(metierDuNaf("29.20Z"), "carrosserie-industrielle");
    assert.equal(metierDuNaf("29.10Z"), "serie");
    assert.equal(metierDuNaf("29.32Z"), "serie");
  });

  test("l'écran propose la fabrication à ce métier, et à quiconque a déjà un dossier de fabrication", () => {
    const connecte = readFileSync(new URL("../src/components/erp/carrosserie/connecte.tsx", import.meta.url), "utf8");
    assert.match(connecte, /fabrication=\{fabriqueSurChassis\(metier\)\}/);
    const ecran = readFileSync(new URL("../src/components/erp/carrosserie/ecran.tsx", import.meta.url), "utf8");
    assert.match(ecran, /const avecFabrication = fabrication \|\| dossiers\.some\(\(d\) => d\.dossier\.nature === "fabrication"\)/);
  });
});

describe("le dossier de fabrication sur châssis", () => {
  const fab = () => dossierVide("2026-10-01", "fabrication");

  test("commande → attente châssis → fabrication → contrôle → livré ; chaque étape n'a qu'une nature", () => {
    assert.deepEqual([...ETAPES_FABRICATION], ["commande", "attente-chassis", "fabrication", "controle", "livre"]);
    assert.deepEqual(etapesDe("fabrication"), ETAPES_FABRICATION);
    for (const e of ETAPES_FABRICATION) assert.equal(natureDeLEtape(e), "fabrication");
    for (const e of ETAPES_REPARATION) assert.equal(natureDeLEtape(e), "reparation");
    assert.equal(etapeSuivante("commande", false), "attente-chassis");
    assert.equal(etapeSuivante("controle", false), "livre");
    assert.equal(etapeSuivante("livre", false), null);
    assert.equal(etapeSuivante("pret", false), "restitue", "une réparation ne bascule pas en fabrication");
    const d = fab();
    assert.equal(d.nature, "fabrication");
    assert.equal(d.etape, "commande");
    assert.equal(d.vehicule.genre, "pl");
  });

  test("passer en fabrication note l'arrivée du châssis ; livrer pose la date de livraison", () => {
    let d = changerEtape(fab(), "attente-chassis", "2026-10-03");
    assert.equal(d.fabrication.chassisArriveLe, "");
    d = changerEtape(d, "fabrication", "2026-10-09");
    assert.equal(d.fabrication.chassisArriveLe, "2026-10-09");
    // Une date déjà notée n'est pas écrasée.
    const note = changerEtape({ ...changerEtape(fab(), "attente-chassis", "2026-10-03"), fabrication: { ...fab().fabrication, chassisArriveLe: "2026-10-07" } }, "fabrication", "2026-10-09");
    assert.equal(note.fabrication.chassisArriveLe, "2026-10-07");
    d = changerEtape(changerEtape(d, "controle", "2026-10-20"), "livre", "2026-10-22");
    assert.equal(d.restitution?.le, "2026-10-22");
    assert.equal(etatDuProjet(d.etape), "Completed");
    assert.equal(joursSurParc(d, "2026-11-30"), 13, "de l'arrivée du châssis à la livraison");
  });

  test("un châssis promis et pas arrivé met le dossier en retard — et plus une fois arrivé", () => {
    const d = { ...fab(), etape: "attente-chassis" as const, fabrication: { ...fab().fabrication, chassisAttenduLe: "2026-10-10" } };
    assert.equal(chassisEnRetard(d, "2026-10-10"), false);
    assert.equal(chassisEnRetard(d, "2026-10-11"), true);
    assert.equal(enRetard(d, "2026-10-11"), true);
    assert.equal(joursSurParc(d, "2026-10-11"), null, "rien à l'atelier tant que le châssis n'est pas là");
    const arrive = { ...d, fabrication: { ...d.fabrication, chassisArriveLe: "2026-10-12" } };
    assert.equal(chassisEnRetard(arrive, "2026-10-20"), false);
  });

  test("la charge utile = PTAC − tare ; rien tant qu'il manque une pesée", () => {
    assert.equal(chargeUtile(19000, 11240), 7760);
    assert.equal(chargeUtile(null, 11240), null);
    assert.equal(chargeUtile(19000, null), null);
    assert.equal(chargeUtile(19000, 0), null);
    assert.equal(chargeUtile(3500, 3600), -100, "une tare au-dessus du PTAC se montre, l'écran l'alerte");
  });

  test("le contrôle avant livraison : huit points, cochés un à un", () => {
    const d = fab();
    assert.equal(CONTROLES_AVANT_LIVRAISON.length, 8);
    assert.equal(controlesRestants(d.fabrication).length, 8);
    const tout = Object.fromEntries(CONTROLES_AVANT_LIVRAISON.map((c) => [c.id, true]));
    assert.deepEqual(controlesRestants({ ...d.fabrication, controles: tout }), []);
  });

  test("ce qui reste à faire suit la fabrication jusqu'à la facture", () => {
    let d = fab();
    assert.equal(prochainGeste(d), "Rattacher la commande du client");
    d = { ...d, fabrication: { ...d.fabrication, commande: "SAL-ORD-1" } };
    assert.equal(prochainGeste(d), "Noter la date d'arrivée du châssis");
    d = { ...d, etape: "attente-chassis", fabrication: { ...d.fabrication, chassisAttenduLe: "2026-11-04" } };
    assert.equal(prochainGeste(d), "Châssis attendu le 04/11/2026");
    d = { ...d, etape: "fabrication" };
    assert.equal(prochainGeste(d), "Rattacher l'ordre de fabrication");
    d = { ...d, etape: "controle", fabrication: { ...d.fabrication, ordre: "MFG-WO-1" } };
    assert.equal(prochainGeste(d), "Contrôle : 8 point(s) à cocher");
    const tout = Object.fromEntries(CONTROLES_AVANT_LIVRAISON.map((c) => [c.id, true]));
    d = { ...d, fabrication: { ...d.fabrication, controles: tout } };
    assert.equal(prochainGeste(d), "Peser le véhicule carrossé");
    d = { ...d, fabrication: { ...d.fabrication, tare: 11240 } };
    assert.equal(prochainGeste(d), "Préciser l'homologation");
    d = { ...d, fabrication: { ...d.fabrication, homologation: "rti" } };
    assert.equal(prochainGeste(d), "Obtenir la réception à titre isolé");
    d = { ...d, fabrication: { ...d.fabrication, homologueLe: "2026-11-20" } };
    assert.equal(prochainGeste(d), "Prêt : prévenir le client");
    assert.equal(prochainGeste({ ...d, etape: "livre" }), "Facturer");
  });

  test("le n° de série suivant ne reprend jamais un numéro de l'année", () => {
    assert.equal(numeroDeSerieSuivant([], "2026"), "CI-2026-0001");
    assert.equal(numeroDeSerieSuivant(["CI-2026-0007", "CI-2025-0042", "autre", " CI-2026-0003 "], "2026"), "CI-2026-0008");
  });

  test("le titre dit la carrosserie et le châssis ; la recherche trouve n° de série, VIN et commande", () => {
    const d = fab();
    d.fabrication = { ...d.fabrication, designation: "Benne TP 3 côtés", numeroSerie: "CI-2026-0004", commande: "SAL-ORD-2026-00012" };
    d.vehicule = { ...d.vehicule, marque: "Renault Trucks", modele: "C 320", vin: "VF6ABCDEF12345678" };
    assert.equal(titreDuDossier(d), "Benne TP 3 côtés sur Renault Trucks C 320");
    assert.equal(nomDuDossier(d, "SARL Terrassement"), "Benne TP 3 côtés sur Renault Trucks C 320 · SARL Terrassement · 01/10/2026");
    for (const q of ["ci-2026-0004", "vf6abc", "ORD-2026", "benne"]) assert.ok(correspond(q, d, "SARL Terrassement"), q);
  });

  test("un dossier d'avant les natures est une réparation ; une étape étrangère à sa nature est refusée", () => {
    const ancien = lireDossier(JSON.stringify({ etape: "pret", vehicule: { immatriculation: "AB-123-CD" } }));
    assert.equal(ancien.nature, "reparation");
    assert.equal(ancien.etape, "pret");
    assert.equal(ancien.vehicule.genre, "vl");
    assert.equal(ancien.restitution, null);
    const melange = lireDossier(JSON.stringify({ nature: "fabrication", etape: "pret" }));
    assert.equal(melange.etape, "commande");
    const abime = lireDossier(JSON.stringify({ nature: "fabrication", fabrication: { homologation: "pirate", controles: { essai: true, inconnu: true }, tare: "-3", chassisFourniPar: "x" } }));
    assert.equal(abime.fabrication.homologation, "");
    assert.deepEqual(abime.fabrication.controles, { essai: true });
    assert.equal(abime.fabrication.tare, null);
    assert.equal(abime.fabrication.chassisFourniPar, "client");
    const d = fab();
    d.fabrication = { ...d.fabrication, designation: "Plateau", tare: 8000, homologation: "type", controles: { essai: true } };
    assert.deepEqual(lireDossier(ecrireDossier(d)), d);
  });

  test("le tableau de bord compte une carrosserie en fabrication ou au contrôle comme un véhicule sur parc", () => {
    const r = resumeDuParc([{ ...fab(), etape: "fabrication" }, { ...fab(), etape: "commande" }, { ...fab(), etape: "controle" }], "2026-10-17");
    assert.equal(r.surParc, 2);
  });
});

describe("les poids lourds et les machines agricoles en réparation", () => {
  test("un compteur d'heures pour les machines et les engins ; un genre inconnu redevient une voiture", () => {
    assert.deepEqual([...GENRES_A_HEURES], ["agricole", "engin"]);
    const d = lireDossier(JSON.stringify({ vehicule: { genre: "agricole", heures: "4520", vin: "1L06155RXMR123456" }, restitution: { heures: 4523 } }));
    assert.equal(d.vehicule.genre, "agricole");
    assert.equal(d.vehicule.heures, 4520);
    assert.equal(d.restitution?.heures, 4523);
    assert.equal(lireDossier(JSON.stringify({ vehicule: { genre: "fusee" } })).vehicule.genre, "vl");
  });

  test("une machine sans plaque se retrouve par son n° de série, et son nom de dossier aussi", () => {
    const d = dossierVide("2026-10-17");
    d.vehicule = { ...d.vehicule, genre: "agricole", vin: "1L06155R", marque: "John Deere", modele: "6155R" };
    assert.equal(nomDuDossier(d, "GAEC des Prés"), "1L06155R · GAEC des Prés · 17/10/2026");
    assert.ok(correspond("1l06155", d, "GAEC des Prés"));
    assert.equal(titreDuDossier(d), "John Deere 6155R");
  });

  test("le PV de restitution d'une machine reprend ses heures", () => {
    const d = changerEtape(dossierVide("2026-10-10"), "restitue", "2026-10-15");
    d.vehicule = { ...d.vehicule, genre: "agricole", heures: 4520 };
    d.restitution = { le: "2026-10-15", kilometrage: null, heures: 4523, reserves: "" };
    const html = rendreDocumentDeCarrosserie("pv-restitution", d, TAUX, { entreprise: "Atelier", client: "GAEC", reference: "PROJ-1", aujourdhui: "2026-10-15" });
    assert.match(html, /Compteur d&#39;heures au départ|Compteur d'heures au départ/);
    assert.match(html, /4\u202f523 h|4 523 h/);
  });
});

describe("les documents de livraison d'une fabrication", () => {
  const d = dossierVide("2026-10-01", "fabrication");
  d.vehicule = { ...d.vehicule, marque: "Renault Trucks", modele: "C 320", vin: "VF6ABCDEF12345678", ptac: 19000 };
  d.fabrication = { ...d.fabrication, designation: "Benne <TP>", numeroSerie: "CI-2026-0004", tare: 11240, homologation: "rti", referenceHomologation: "RTI-61-0042", controles: { essai: true, plaques: true } };
  const ctx = { entreprise: "Carrosserie Démo", client: "SARL Démo", reference: "PROJ-0042", aujourdhui: "2026-11-20" };

  test("le PV de pesée calcule la charge utile", () => {
    const html = rendreDocumentDeCarrosserie("pv-pesee", d, TAUX, ctx);
    assert.match(html, /Charge utile/);
    assert.match(html, /7\u202f760|7 760/);
    assert.match(html, /VF6ABCDEF12345678/);
  });

  test("le certificat du carrossier reprend n° de série, châssis et homologation", () => {
    const html = rendreDocumentDeCarrosserie("certificat-carrossier", d, TAUX, ctx);
    assert.match(html, /CI-2026-0004/);
    assert.match(html, /Réception à titre isolé/);
    assert.match(html, /RTI-61-0042/);
    assert.match(html, /Benne &lt;TP&gt;/);
  });

  test("la déclaration CE vise la directive machines et laisse les normes à compléter", () => {
    const html = rendreDocumentDeCarrosserie("declaration-ce", d, TAUX, ctx);
    assert.match(html, /2006\/42\/CE/);
    assert.match(html, /Normes appliquées : …/);
    assert.match(html, /2026/);
  });

  test("le PV de livraison liste les contrôles cochés et les documents remis", () => {
    const html = rendreDocumentDeCarrosserie("pv-livraison", d, TAUX, ctx);
    assert.match(html, /Essai de fonctionnement en charge/);
    assert.match(html, /Plaque de tare/);
    assert.doesNotMatch(html, /Hydraulique : fuites/);
    assert.match(html, /Déclaration CE/);
  });

  test("le nom du PDF d'une fabrication porte le n° de série de la carrosserie", () => {
    assert.equal(nomDuDocumentDeCarrosserie("pv-pesee", d, "2026-11-20"), "PV de pesée CI-2026-0004 20-11-2026.pdf");
  });

  test("tout est échappé, document par document", () => {
    for (const x of documentsDeLaNature("fabrication")) {
      assert.doesNotMatch(rendreDocumentDeCarrosserie(x.id, d, TAUX, { ...ctx, client: "<img onerror=x>" }), /<img/, x.id);
    }
  });
});

describe("la facture d'une fabrication", () => {
  const api = readFileSync(new URL("../src/lib/erp/carrosserie-api.ts", import.meta.url), "utf8");
  test("elle part de la COMMANDE validée du client, rattachée au dossier", () => {
    assert.match(api, /if \(d\.nature === "fabrication"\) \{/);
    assert.match(api, /if \(commande\.docstatus !== 1\) throw/);
    assert.match(api, /sales_order\.make_sales_invoice", commande\.nom, \{ project: lu\.nom/);
  });
});

describe("la livraison d'une fabrication attend le contrôle complet", () => {
  test("le passage à « Livré » ne se propose pas tant qu'un point reste à cocher", () => {
    const ecran = readFileSync(new URL("../src/components/erp/carrosserie/ecran.tsx", import.meta.url), "utf8");
    assert.match(ecran, /suivanteBrute === "livre" && controlesRestants\(d\.fabrication\)\.length > 0 \? null : suivanteBrute/);
  });
});
