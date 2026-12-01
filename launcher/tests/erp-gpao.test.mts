import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  HEURES_PAR_JOUR_PAR_DEFAUT,
  ajouterJours,
  calculerBesoins,
  chargeDesPostes,
  commandeFournisseurAEnregistrer,
  commandesFournisseur,
  coutsDeLOrdre,
  datesDeplacees,
  disponibilitesDepuisBins,
  joursDeFabrication,
  lignesACommander,
  lundiDe,
  mouvementDepuisBundle,
  niveauDeCharge,
  nomenclatureDepuisDocument,
  numeroDeSemaine,
  ordreDepuisDocument,
  ouvreAPartirDe,
  placerOrdre,
  posteDepuisDocument,
  reculerOuvres,
  retardDe,
  saisieDeLancement,
  syntheseAtelier,
  type ArticleCbn,
  type NomenclatureCbn,
  type Poste,
} from "@/lib/erp/gpao";

// Le jeudi 15 octobre 2026.
const JEUDI = "2026-10-15";

function poste(nom: string, heures = 8, enParallele = 1): Poste {
  return { nom, heuresParJour: heures, enParallele, horairesSupposes: false, etat: "Production", coutHoraire: 60, sousTraite: false, delaiJours: 5 };
}

function ordre(over: Record<string, unknown> = {}) {
  return {
    name: "OF-1",
    production_item: "AXE",
    item_name: "Axe Ø20",
    qty: 4,
    produced_qty: 0,
    status: "Not Started",
    docstatus: 1,
    planned_start_date: "2026-10-19 08:00:00",
    operations: [
      { operation: "Tournage", workstation: "Tour", time_in_mins: 600, completed_qty: 0, status: "Pending" },
      { operation: "Fraisage", workstation: "Fraiseuse", time_in_mins: 240, completed_qty: 0, status: "Pending" },
    ],
    ...over,
  };
}

describe("calendrier", () => {
  test("jours ouvrés, lundis, semaines ISO", () => {
    assert.equal(ouvreAPartirDe("2026-10-17"), "2026-10-19"); // samedi → lundi
    assert.equal(ouvreAPartirDe(JEUDI), JEUDI);
    assert.equal(reculerOuvres("2026-10-19", 1), "2026-10-16"); // lundi − 1 = vendredi
    assert.equal(reculerOuvres("2026-10-19", 0), "2026-10-19");
    assert.equal(lundiDe(JEUDI), "2026-10-12");
    assert.equal(lundiDe("2026-10-18"), "2026-10-12"); // dimanche
    assert.equal(numeroDeSemaine("2026-10-12"), 42);
    assert.equal(numeroDeSemaine("2026-01-01"), 1);
    assert.equal(numeroDeSemaine("2027-01-01"), 53);
  });

  test("le passage à l'heure d'hiver ne décale aucun jour", () => {
    assert.equal(ajouterJours("2026-10-24", 2), "2026-10-26");
  });
});

describe("postes", () => {
  test("horaires saisis : la somme des plages actives", () => {
    const p = posteDepuisDocument({
      name: "Tour",
      production_capacity: 2,
      working_hours: [
        { start_time: "08:00", end_time: "12:00", hours: 4, enabled: 1 },
        { start_time: "13:00", end_time: "17:00", hours: 4, enabled: 1 },
        { start_time: "18:00", end_time: "20:00", hours: 2, enabled: 0 },
      ],
    });
    assert.equal(p.heuresParJour, 8);
    assert.equal(p.enParallele, 2);
    assert.equal(p.horairesSupposes, false);
  });

  test("le total calculé par ERPNext passe devant", () => {
    assert.equal(posteDepuisDocument({ name: "T", total_working_hours: 10, working_hours: [] }).heuresParJour, 10);
  });

  test("sans horaires : la journée par défaut, et c'est dit", () => {
    const p = posteDepuisDocument({ name: "Tour" });
    assert.equal(p.heuresParJour, HEURES_PAR_JOUR_PAR_DEFAUT);
    assert.equal(p.horairesSupposes, true);
    assert.equal(p.enParallele, 1);
  });
});

describe("placer un ordre", () => {
  const postes = new Map([["Tour", poste("Tour", 8)], ["Fraiseuse", poste("Fraiseuse", 4)]]);

  test("les opérations l'une après l'autre, au rythme des postes", () => {
    const o = ordreDepuisDocument(ordre());
    const p = placerOrdre(o, postes, JEUDI);
    assert.equal(p.debut, "2026-10-19");
    // 10 h de tour : lundi 8 h, mardi 2 h ; puis 4 h de fraiseuse (4 h/jour) : mardi 2 h, mercredi 2 h.
    assert.deepEqual(
      p.occupations.map((x) => [x.poste, x.jour, x.heures]),
      [
        ["Tour", "2026-10-19", 8],
        ["Tour", "2026-10-20", 2],
        ["Fraiseuse", "2026-10-20", 2],
        ["Fraiseuse", "2026-10-21", 2],
      ],
    );
    assert.equal(p.fin, "2026-10-21");
    assert.equal(p.heuresRestantes, 14);
  });

  test("seules les pièces qui restent comptent ; une opération terminée ne compte plus", () => {
    const o = ordreDepuisDocument(
      ordre({
        operations: [
          { operation: "Tournage", workstation: "Tour", time_in_mins: 600, completed_qty: 4, status: "Completed" },
          { operation: "Fraisage", workstation: "Fraiseuse", time_in_mins: 240, completed_qty: 2, status: "Pending" },
        ],
      }),
    );
    assert.equal(placerOrdre(o, postes, JEUDI).heuresRestantes, 2);
  });

  test("un ordre en retard repart d'aujourd'hui, pas d'hier", () => {
    const o = ordreDepuisDocument(ordre({ planned_start_date: "2026-10-01 08:00:00" }));
    assert.equal(placerOrdre(o, postes, JEUDI).debut, JEUDI);
  });

  test("un poste inconnu compte la journée par défaut", () => {
    const o = ordreDepuisDocument(ordre({ operations: [{ operation: "X", workstation: "Inconnu", time_in_mins: 60 * 7 * 2 }] }));
    assert.equal(placerOrdre(o, new Map(), "2026-10-19").fin, "2026-10-20");
  });

  test("le week-end est sauté", () => {
    const o = ordreDepuisDocument(ordre({ planned_start_date: "2026-10-16", operations: [{ operation: "T", workstation: "Tour", time_in_mins: 16 * 60 }] }));
    assert.equal(placerOrdre(o, postes, JEUDI).fin, "2026-10-19");
  });

  test("une saisie absurde ne fait pas tourner la boucle sans fin", () => {
    const o = ordreDepuisDocument(ordre({ operations: [{ operation: "T", workstation: "Tour", time_in_mins: 1e9 }] }));
    assert.ok(placerOrdre(o, postes, JEUDI).occupations.length <= 2000);
  });
});

describe("réglage et sous-traitance (16/10/2026)", () => {
  test("un réglage compte entier tant que rien n'est fait, puis plus du tout", () => {
    const doc = ordre({ qty: 10, operations: [{ operation: "Réglage", workstation: "Tour", time_in_mins: 60, completed_qty: 0 }, { operation: "Usinage", workstation: "Tour", time_in_mins: 50, completed_qty: 0 }] });
    const fixes = new Set(["Réglage"]);
    assert.equal(ordreDepuisDocument(doc, fixes).operations[0].minutesRestantes, 60);
    const entame = ordre({ qty: 10, operations: [{ operation: "Réglage", workstation: "Tour", time_in_mins: 60, completed_qty: 2 }, { operation: "Usinage", workstation: "Tour", time_in_mins: 50, completed_qty: 2 }] });
    const ops = ordreDepuisDocument(entame, fixes).operations;
    assert.equal(ops[0].minutesRestantes, 0);
    assert.equal(ops[1].minutesRestantes, 40);
  });

  test("un poste sous-traité prend son délai au calendrier, et aucune charge", () => {
    const st = { ...poste("Traitement"), sousTraite: true, delaiJours: 3 };
    const postes = new Map([["Tour", poste("Tour", 8)], ["Traitement", st]]);
    const o = ordreDepuisDocument(ordre({ operations: [{ operation: "T", workstation: "Tour", time_in_mins: 480 }, { operation: "Trempe", workstation: "Traitement", time_in_mins: 60 }] }));
    const p = placerOrdre(o, postes, JEUDI);
    assert.equal(p.heuresRestantes, 8);
    assert.equal(p.occupations.filter((x) => x.sousTraite).length, 3);
    assert.equal(p.fin, "2026-10-22");
    assert.ok(!chargeDesPostes([p], [...postes.values()], JEUDI, 2).some((c) => c.poste === "Traitement"));
  });

  test("une nomenclature sépare réglage et temps par pièce", () => {
    const n = nomenclatureDepuisDocument({ name: "B", item: "X", quantity: 1, operations: [{ time_in_mins: 60, fixed_time: 1 }, { time_in_mins: 5 }] });
    assert.equal(n.minutesReglage, 60);
    assert.equal(n.minutesOperations, 5);
    assert.equal(joursDeFabrication(n, 100), 2); // (500 + 60) / 60 / 7 = 1,33 → 2
  });
});

describe("retards", () => {
  const postes = new Map([["Tour", poste("Tour")], ["Fraiseuse", poste("Fraiseuse")]]);
  const o = (over: Record<string, unknown>) => ordreDepuisDocument(ordre(over));

  test("la fin calculée dépasse la livraison", () => {
    const x = o({ expected_delivery_date: "2026-10-19" });
    assert.equal(retardDe(x, placerOrdre(x, postes, JEUDI), JEUDI), "en-retard");
  });
  test("moins de deux jours de marge", () => {
    const x = o({ expected_delivery_date: "2026-10-22" });
    assert.equal(retardDe(x, placerOrdre(x, postes, JEUDI), JEUDI), "a-risque");
  });
  test("à l'heure", () => {
    const x = o({ expected_delivery_date: "2026-11-02" });
    assert.equal(retardDe(x, placerOrdre(x, postes, JEUDI), JEUDI), "a-l-heure");
  });
  test("début passé sans lancement", () => {
    const x = o({ planned_start_date: "2026-10-01", status: "Not Started" });
    assert.equal(retardDe(x, placerOrdre(x, postes, JEUDI), JEUDI), "en-retard");
  });
  test("terminé : jamais en retard", () => {
    const x = o({ status: "Completed", expected_delivery_date: "2026-01-01" });
    assert.equal(retardDe(x, placerOrdre(x, postes, JEUDI), JEUDI), "termine");
  });
  test("brouillon : Draft ou docstatus 0", () => {
    assert.equal(o({ status: "Draft", docstatus: 0 }).situation, "brouillon");
    assert.equal(o({ status: undefined, docstatus: 0 }).situation, "brouillon");
    assert.equal(o({ status: "Stopped" }).situation, "arrete");
  });
});

describe("charge des postes", () => {
  const postes = [poste("Tour", 8), poste("Fraiseuse", 4)];
  const parNom = new Map(postes.map((p) => [p.nom, p]));

  test("heures par semaine, capacité des jours à venir seulement", () => {
    const p = placerOrdre(ordreDepuisDocument(ordre()), parNom, JEUDI);
    const c = chargeDesPostes([p], postes, JEUDI, 3);
    const tour = c.find((x) => x.poste === "Tour")!;
    assert.equal(tour.semaines[0].lundi, "2026-10-12");
    assert.equal(tour.semaines[0].capacite, 16); // jeudi + vendredi
    assert.equal(tour.semaines[1].capacite, 40);
    assert.equal(tour.semaines[1].charge, 10);
    assert.equal(tour.semaines[1].taux, 0.25);
    assert.equal(c.find((x) => x.poste === "Fraiseuse")!.semaines[1].charge, 4);
  });

  test("deux ordres le même jour : la surcharge se voit", () => {
    const a = placerOrdre(ordreDepuisDocument(ordre({ name: "A", operations: [{ operation: "T", workstation: "Tour", time_in_mins: 8 * 60 * 5 }] })), parNom, JEUDI);
    const b = placerOrdre(ordreDepuisDocument(ordre({ name: "B", operations: [{ operation: "T", workstation: "Tour", time_in_mins: 8 * 60 * 5 }] })), parNom, JEUDI);
    const tour = chargeDesPostes([a, b], postes, JEUDI, 2).find((x) => x.poste === "Tour")!;
    assert.equal(tour.semaines[1].charge, 80);
    assert.equal(niveauDeCharge(tour.semaines[1].taux), "surcharge");
  });

  test("un poste absent de la liste reste affiché", () => {
    const p = placerOrdre(ordreDepuisDocument(ordre({ operations: [{ operation: "X", workstation: "Ancien", time_in_mins: 60 }] })), parNom, JEUDI);
    const c = chargeDesPostes([p], postes, JEUDI, 2);
    assert.ok(c.some((x) => x.poste === "Ancien" && x.horairesSupposes));
  });

  test("ce qui tombe après la dernière semaine est compté à part", () => {
    const p = placerOrdre(ordreDepuisDocument(ordre({ planned_start_date: "2027-03-01" })), parNom, JEUDI);
    const tour = chargeDesPostes([p], postes, JEUDI, 2).find((x) => x.poste === "Tour")!;
    assert.equal(tour.auDela, 10);
  });

  test("niveaux", () => {
    assert.equal(niveauDeCharge(0), "libre");
    assert.equal(niveauDeCharge(0.5), "normal");
    assert.equal(niveauDeCharge(0.9), "tendu");
    assert.equal(niveauDeCharge(1), "tendu");
    assert.equal(niveauDeCharge(1.01), "surcharge");
  });
});

describe("déplacer un ordre", () => {
  test("les deux dates, sur un jour ouvré", () => {
    assert.deepEqual(datesDeplacees("2026-10-15", 2, 3), {
      planned_start_date: "2026-10-19 08:00:00",
      planned_end_date: "2026-10-22 17:00:00",
    });
  });
});

describe("calcul des besoins", () => {
  const articles = new Map<string, ArticleCbn>([
    ["AXE", { code: "AXE", designation: "Axe", nomenclature: "BOM-AXE", stocke: true, delaiAchatJours: 0, stockSecurite: 0, minimumCommande: 0, fournisseur: "" }],
    ["SOUS", { code: "SOUS", designation: "Sous-ensemble", nomenclature: "BOM-SOUS", stocke: true, delaiAchatJours: 0, stockSecurite: 0, minimumCommande: 0, fournisseur: "" }],
    ["BARRE", { code: "BARRE", designation: "Barre", nomenclature: "", stocke: true, delaiAchatJours: 5, stockSecurite: 2, minimumCommande: 50, fournisseur: "Aciers SA" }],
    ["VIS", { code: "VIS", designation: "Vis", nomenclature: "", stocke: true, delaiAchatJours: 2, stockSecurite: 0, minimumCommande: 0, fournisseur: "" }],
    ["NEGOCE", { code: "NEGOCE", designation: "Revendu", nomenclature: "", stocke: true, delaiAchatJours: 3, stockSecurite: 0, minimumCommande: 0, fournisseur: "Grossiste" }],
    ["SERVICE", { code: "SERVICE", designation: "Port", nomenclature: "", stocke: false, delaiAchatJours: 0, stockSecurite: 0, minimumCommande: 0, fournisseur: "" }],
  ]);
  const nomenclatures = new Map<string, NomenclatureCbn>([
    ["BOM-AXE", { nom: "BOM-AXE", article: "AXE", quantite: 1, minutesOperations: 30, composants: [{ article: "BARRE", quantite: 2 }, { article: "SOUS", quantite: 1 }] }],
    ["BOM-SOUS", { nom: "BOM-SOUS", article: "SOUS", quantite: 2, minutesOperations: 60, composants: [{ article: "VIS", quantite: 8 }] }],
  ]);
  const vide = { enStock: 0, commande: 0, enFabrication: 0, promisALaProduction: 0 };

  test("fabriquer le manque, sur tous les niveaux, et acheter la matière", () => {
    const r = calculerBesoins({
      commandes: [{ commande: "CMD-1", ligne: "l1", client: "Durand", article: "AXE", quantite: 10, livraison: "2026-10-30" }],
      articles,
      nomenclatures,
      disponibilites: new Map([
        ["AXE", { ...vide, enStock: 3 }],
        ["BARRE", { ...vide, enStock: 10, commande: 4, promisALaProduction: 1 }],
      ]),
      aujourdhui: JEUDI,
    });
    assert.deepEqual(
      r.aFabriquer.map((p) => [p.article, p.quantite, p.niveau, p.pour]),
      [["SOUS", 7, 1, "2026-10-29"], ["AXE", 7, 0, "2026-10-30"]],
    );
    assert.deepEqual(r.aFabriquer[1].pourLesCommandes, [{ commande: "CMD-1", ligne: "l1", client: "Durand", quantite: 7 }]);
    // BARRE : besoin 14 ; disponible 10 + 4 − 1 − 2 (sécurité) = 11 → manque 3, minimum 50.
    const barre = r.aAcheter.find((a) => a.article === "BARRE")!;
    assert.equal(barre.manque, 3);
    assert.equal(barre.quantite, 50);
    assert.equal(barre.fournisseur, "Aciers SA");
    // VIS : 7 sous-ensembles × 8 / 2 = 28.
    assert.equal(r.aAcheter.find((a) => a.article === "VIS")!.quantite, 28);
    assert.equal(r.lignesAServir, 1);
    assert.equal(r.lignesCouvertes, 0);
  });

  test("le stock sert la commande la plus proche d'abord", () => {
    const r = calculerBesoins({
      commandes: [
        { commande: "LOIN", ligne: "a", client: "B", article: "NEGOCE", quantite: 5, livraison: "2026-12-01" },
        { commande: "PROCHE", ligne: "b", client: "A", article: "NEGOCE", quantite: 5, livraison: "2026-10-20" },
      ],
      articles,
      nomenclatures,
      disponibilites: new Map([["NEGOCE", { ...vide, enStock: 5 }]]),
      aujourdhui: JEUDI,
    });
    assert.equal(r.lignesCouvertes, 1);
    assert.equal(r.aAcheter[0].pour, "2026-12-01");
    assert.equal(r.aAcheter[0].quantite, 5);
  });

  test("ce qui est en fabrication couvre déjà la commande", () => {
    const r = calculerBesoins({
      commandes: [{ commande: "C", ligne: "l", client: "X", article: "AXE", quantite: 4, livraison: "2026-10-30" }],
      articles,
      nomenclatures,
      disponibilites: new Map([["AXE", { ...vide, enFabrication: 4 }]]),
      aujourdhui: JEUDI,
    });
    assert.equal(r.aFabriquer.length, 0);
    assert.equal(r.lignesCouvertes, 1);
  });

  test("trop tard : lancer aujourd'hui, et le dire", () => {
    const r = calculerBesoins({
      commandes: [{ commande: "C", ligne: "l", client: "X", article: "NEGOCE", quantite: 1, livraison: "2026-10-16" }],
      articles,
      nomenclatures,
      disponibilites: new Map(),
      aujourdhui: JEUDI,
    });
    assert.equal(r.aAcheter[0].commanderLe, JEUDI);
    assert.equal(r.aAcheter[0].enRetard, true);
  });

  test("un service n'entre pas dans le calcul", () => {
    const r = calculerBesoins({
      commandes: [{ commande: "C", ligne: "l", client: "X", article: "SERVICE", quantite: 1, livraison: null }],
      articles,
      nomenclatures,
      disponibilites: new Map(),
      aujourdhui: JEUDI,
    });
    assert.equal(r.aAcheter.length, 0);
    assert.equal(r.alertes.length, 1);
  });

  test("une nomenclature qui se contient elle-même s'arrête, et le dit", () => {
    const boucle = new Map<string, NomenclatureCbn>([["B", { nom: "B", article: "AXE", quantite: 1, minutesOperations: 0, composants: [{ article: "AXE", quantite: 1 }] }]]);
    const art = new Map([["AXE", { ...articles.get("AXE")!, nomenclature: "B" }]]);
    const r = calculerBesoins({
      commandes: [{ commande: "C", ligne: "l", client: "X", article: "AXE", quantite: 1, livraison: "2026-12-01" }],
      articles: art,
      nomenclatures: boucle,
      disponibilites: new Map(),
      aujourdhui: JEUDI,
    });
    assert.ok(r.alertes.some((a) => /niveaux/.test(a)));
  });

  test("deux commandes du même article le même jour : un seul lancement", () => {
    const r = calculerBesoins({
      commandes: [
        { commande: "C1", ligne: "a", client: "X", article: "AXE", quantite: 2, livraison: "2026-11-02" },
        { commande: "C2", ligne: "b", client: "Y", article: "AXE", quantite: 3, livraison: "2026-11-02" },
      ],
      articles,
      nomenclatures,
      disponibilites: new Map(),
      aujourdhui: JEUDI,
    });
    const axe = r.aFabriquer.filter((p) => p.article === "AXE");
    assert.equal(axe.length, 1);
    assert.equal(axe[0].quantite, 5);
    assert.equal(axe[0].pourLesCommandes.length, 2);
    // Deux commandes : l'ordre ne se rattache à aucune.
    const s = saisieDeLancement(axe[0], { matiere: "Stores", produits: "FG" });
    assert.equal(s.sales_order, undefined);
    assert.equal(s.expected_delivery_date, "2026-11-02");
  });

  test("une seule commande : l'ordre s'y rattache", () => {
    const r = calculerBesoins({
      commandes: [{ commande: "C1", ligne: "a", client: "X", article: "AXE", quantite: 2, livraison: "2026-11-02" }],
      articles,
      nomenclatures,
      disponibilites: new Map(),
      aujourdhui: JEUDI,
    });
    const s = saisieDeLancement(r.aFabriquer.find((p) => p.article === "AXE")!, { matiere: "Stores", produits: "FG" });
    assert.equal(s.sales_order, "C1");
    assert.equal(s.sales_order_item, "a");
    assert.equal(s.bom_no, "BOM-AXE");
    assert.equal(s.fg_warehouse, "FG");
    // Le sous-ensemble entre dans l'entrepôt de MATIÈRE, où l'axe le prendra.
    const sous = saisieDeLancement(r.aFabriquer.find((p) => p.article === "SOUS")!, { matiere: "Stores", produits: "FG" });
    assert.equal(sous.fg_warehouse, "Stores");
    assert.match(String(s.planned_start_date), /^2026-10-30 08:00:00$/);
  });

  test("jours de fabrication", () => {
    assert.equal(joursDeFabrication(nomenclatures.get("BOM-AXE"), 7), 1);
    assert.equal(joursDeFabrication(nomenclatures.get("BOM-AXE"), 30), 3); // 15 h / 7
    assert.equal(joursDeFabrication(undefined, 30), 1);
  });
});

describe("lecture des documents pour le calcul", () => {
  test("lignes de commande : reste à livrer, en unité de stock", () => {
    const l = lignesACommander({
      name: "CMD-1",
      customer: "CUST",
      customer_name: "Durand SA",
      delivery_date: "2026-11-01",
      items: [
        { name: "a", item_code: "AXE", qty: 10, delivered_qty: 4, conversion_factor: 1 },
        { name: "b", item_code: "VIS", qty: 2, delivered_qty: 0, conversion_factor: 100, delivery_date: "2026-10-20" },
      ],
    });
    assert.deepEqual(l.map((x) => [x.article, x.quantite, x.livraison, x.client]), [
      ["AXE", 6, "2026-11-01", "Durand SA"],
      ["VIS", 200, "2026-10-20", "Durand SA"],
    ]);
  });

  test("nomenclature : composants et minutes d'opérations", () => {
    const n = nomenclatureDepuisDocument({
      name: "BOM-1",
      item: "AXE",
      quantity: 2,
      items: [{ item_code: "BARRE", qty: 1, stock_qty: 1 }],
      operations: [{ time_in_mins: 30 }, { time_in_mins: 15 }],
    });
    assert.equal(n.minutesOperations, 45);
    assert.equal(n.quantite, 2);
  });

  test("stock additionné sur tous les entrepôts", () => {
    const d = disponibilitesDepuisBins([
      { name: "1", item_code: "BARRE", actual_qty: 10, ordered_qty: 5, planned_qty: 0, reserved_qty_for_production: 2 },
      { name: "2", item_code: "BARRE", actual_qty: 3 },
    ]);
    assert.deepEqual(d.get("BARRE"), { enStock: 13, commande: 5, enFabrication: 0, promisALaProduction: 2 });
  });

  test("commandes fournisseur : une par fournisseur, choix de la personne en premier", () => {
    const achats = [
      { article: "A", designation: "A", quantite: 1, manque: 1, pour: "2026-10-20", commanderLe: JEUDI, enRetard: false, fournisseur: "F1" },
      { article: "B", designation: "B", quantite: 2, manque: 2, pour: "2026-10-25", commanderLe: JEUDI, enRetard: false, fournisseur: "" },
      { article: "C", designation: "C", quantite: 3, manque: 3, pour: null, commanderLe: JEUDI, enRetard: false, fournisseur: "" },
    ];
    const g = commandesFournisseur(achats, new Map([["B", "F1"]]));
    assert.equal(g.length, 1);
    assert.deepEqual(g[0].lignes.map((l) => l.article), ["A", "B"]);
    const doc = commandeFournisseurAEnregistrer("F1", g[0].lignes, "Stores - NT", JEUDI);
    assert.equal(doc.schedule_date, "2026-10-20");
    assert.equal(doc.set_warehouse, "Stores - NT");
    assert.deepEqual((doc.items as { warehouse: string }[]).map((i) => i.warehouse), ["Stores - NT", "Stores - NT"]);
  });

  test("une échéance passée devient demain", () => {
    const doc = commandeFournisseurAEnregistrer(
      "F",
      [{ article: "A", designation: "A", quantite: 1, manque: 1, pour: "2026-10-01", commanderLe: JEUDI, enRetard: true, fournisseur: "F" }],
      "",
      JEUDI,
    );
    assert.equal(doc.schedule_date, "2026-10-16");
    assert.equal(doc.set_warehouse, undefined);
  });
});

describe("coûts réels", () => {
  test("prévu contre réel, à quantité produite égale", () => {
    const c = coutsDeLOrdre(
      { name: "OF", qty: 4, produced_qty: 4, status: "Completed", planned_operating_cost: 120, actual_operating_cost: 150, operations: [{ operation: "T", time_in_mins: 120, actual_operation_time: 150 }] },
      [{ name: "SE", docstatus: 1, total_outgoing_value: 60 }, { name: "SE2", docstatus: 2, total_outgoing_value: 999 }],
      { name: "BOM", quantity: 1, raw_material_cost: 13 },
    );
    assert.equal(c.matierePrevue, 52);
    assert.equal(c.matiereReelle, 60);
    assert.equal(c.totalPrevu, 172);
    assert.equal(c.totalReel, 210);
    assert.equal(c.unitairePrevu, 43);
    assert.equal(c.unitaireReel, 52.5);
    assert.equal(c.ecart, 38);
    assert.ok(Math.abs((c.ecartPourcent ?? 0) - 22.093) < 0.01);
    assert.deepEqual(
      c.temps.map((t) => [t.operation, t.prevu, t.reel]),
      [["T", 120, 150]],
    );
  });

  test("rien de déclaré ni pointé : pas de réel inventé", () => {
    const c = coutsDeLOrdre({ name: "OF", qty: 4, planned_operating_cost: 120 }, [], null);
    assert.equal(c.matiereReelle, null);
    assert.equal(c.totalReel, null);
    assert.equal(c.ecart, null);
  });

  test("EN COURS : pas d'écart unitaire, la part du budget consommée (le +146 % faux du 16/10/2026)", () => {
    const c = coutsDeLOrdre(
      { name: "OF", qty: 40, produced_qty: 12, status: "In Process", planned_operating_cost: 1820, actual_operating_cost: 1495 },
      [{ name: "SE", docstatus: 1, total_outgoing_value: 132.5 }],
      { name: "BOM", quantity: 1, raw_material_cost: 9.6 },
    );
    assert.equal(c.solde, false);
    assert.equal(c.unitaireReel, null);
    assert.equal(c.ecart, null);
    assert.ok(Math.abs((c.consomme ?? 0) - (1627.5 / 2204)) < 1e-9);
  });

  test("clos avec moins de pièces que prévu : l'écart se compte sur les pièces produites", () => {
    const c = coutsDeLOrdre({ name: "OF", qty: 10, produced_qty: 8, status: "Closed", planned_operating_cost: 100, actual_operating_cost: 100 }, [], null);
    assert.equal(c.solde, true);
    assert.equal(c.unitaireReel, 12.5);
    assert.equal(c.ecart, 20);
  });

  test("du temps pointé sans déclaration : réel partiel, pas d'écart unitaire", () => {
    const c = coutsDeLOrdre({ name: "OF", qty: 4, produced_qty: 0, actual_operating_cost: 30 }, [], null);
    assert.equal(c.totalReel, 30);
    assert.equal(c.unitaireReel, null);
  });
});

describe("traçabilité", () => {
  test("un bundle se lit en lots et en quantités positives", () => {
    const m = mouvementDepuisBundle({
      name: "B1",
      item_code: "LOTMAT",
      type_of_transaction: "Outward",
      voucher_type: "Stock Entry",
      voucher_no: "SE-1",
      posting_datetime: "2026-10-16 10:00:00",
      entries: [{ batch_no: "LM-1", qty: -4 }],
    });
    assert.equal(m.entree, false);
    assert.deepEqual(m.lots, [{ lot: "LM-1", serie: "", quantite: 4 }]);
  });
});

describe("synthèse", () => {
  test("compte les ordres ouverts et les postes surchargés cette semaine ou la suivante", () => {
    const postes = new Map([["Tour", poste("Tour")]]);
    const ordres = [
      ordreDepuisDocument(ordre({ name: "A", status: "In Process", expected_delivery_date: "2026-10-16" })),
      ordreDepuisDocument(ordre({ name: "B", status: "Draft", docstatus: 0 })),
      ordreDepuisDocument(ordre({ name: "C", status: "Completed" })),
    ].map((o) => {
      const placement = placerOrdre(o, postes, JEUDI);
      return { ordre: o, placement, retard: retardDe(o, placement, JEUDI) };
    });
    const s = syntheseAtelier(ordres, chargeDesPostes(ordres.map((o) => o.placement), [...postes.values()], JEUDI));
    assert.equal(s.enRetard, 1);
    assert.equal(s.enCours, 1);
    assert.equal(s.aLancer, 1);
    assert.equal(s.heuresRestantes, 28);
  });
});

describe("les derniers trous de l'atelier (17/10/2026)", () => {
  test("les jours fériés ne sont pas ouvrés : le 11 novembre 2026 est un mercredi chômé", async () => {
    const { estOuvre, ferieDu, ouvreAPartirDe, reculerOuvres } = await import("@/lib/erp/gpao");
    assert.equal(estOuvre("2026-11-11"), false);
    assert.equal(ferieDu("2026-11-11"), "Armistice 1918");
    assert.equal(estOuvre("2026-11-12"), true);
    assert.equal(ferieDu("2026-11-12"), null);
    assert.equal(ouvreAPartirDe("2026-11-11"), "2026-11-12");
    assert.equal(reculerOuvres("2026-11-12", 1), "2026-11-10");
    // Lundi de Pâques 2027 (28 mars + 1).
    assert.equal(estOuvre("2027-03-29"), false);
  });

  test("une charge qui traverse un férié prend un jour de plus", async () => {
    const { ordreDepuisDocument, placerOrdre } = await import("@/lib/erp/gpao");
    const postes = new Map([["Tour", { nom: "Tour", heuresParJour: 8, enParallele: 1, horairesSupposes: false, etat: "Production", coutHoraire: 60, sousTraite: false, delaiJours: 5 }]]);
    const o = ordreDepuisDocument({ name: "OF", qty: 1, status: "Not Started", docstatus: 1, planned_start_date: "2026-11-10", operations: [{ operation: "T", workstation: "Tour", time_in_mins: 16 * 60 }] });
    const p = placerOrdre(o, postes, "2026-11-01");
    assert.deepEqual(p.occupations.map((x) => x.jour), ["2026-11-10", "2026-11-12"]);
  });
});

describe("entrepôt des lignes d'une commande client (17/10/2026)", () => {
  test("pièce fabriquée → produits finis, article revendu → magasin, le reste intact", async () => {
    const { entrepotsDesLignesVendues } = await import("@/lib/erp/gpao");
    const articles = new Map([
      ["AXE", { stocke: true, fabrique: true }],
      ["VIS", { stocke: true, fabrique: false }],
      ["PRESTA", { stocke: false, fabrique: false }],
    ]);
    const entrepots = { matiere: "Stores - NT", produits: "Finished Goods - NT" };
    const sortie = entrepotsDesLignesVendues(
      [
        { item_code: "AXE", qty: 20 },
        { item_code: "VIS", qty: 100 },
        { item_code: "PRESTA", qty: 1 },
        { item_code: "AXE", qty: 2, warehouse: "Dépôt Sud - NT" },
        { item_code: "INCONNU", qty: 1 },
      ],
      articles,
      entrepots,
    );
    assert.deepEqual(
      sortie.map((l) => l.warehouse),
      ["Finished Goods - NT", "Stores - NT", undefined, "Dépôt Sud - NT", undefined],
    );
    assert.equal(sortie[0].qty, 20, "le reste de la ligne est gardé");
  });

  test("un seul entrepôt connu sert aux deux", async () => {
    const { entrepotsDesLignesVendues } = await import("@/lib/erp/gpao");
    const articles = new Map([["AXE", { stocke: true, fabrique: true }]]);
    assert.equal(entrepotsDesLignesVendues<Record<string, unknown>>([{ item_code: "AXE" }], articles, { matiere: "Stores - NT", produits: "" })[0].warehouse, "Stores - NT");
    assert.equal(entrepotsDesLignesVendues<Record<string, unknown>>([{ item_code: "AXE" }], articles, { matiere: "", produits: "" })[0].warehouse, undefined);
  });
});

describe("la commande fournisseur porte le prix connu (17/10/2026)", () => {
  test("un prix connu est proposé ; inconnu, ERPNext décide", async () => {
    const { commandeFournisseurAEnregistrer } = await import("@/lib/erp/gpao");
    const base = { designation: "Barre", manque: 6, pour: "2026-10-23", commanderLe: "2026-10-18", enRetard: true, fournisseur: "Aciers" };
    const c = commandeFournisseurAEnregistrer(
      "Aciers",
      [
        { ...base, article: "BARRE", quantite: 6, prixAchat: 5, unite: "Meter" },
        { ...base, article: "VIS", quantite: 100, prixAchat: 0 },
      ],
      "Stores - NT",
      "2026-10-18",
    );
    const lignes = c.items as Record<string, unknown>[];
    assert.equal(lignes[0].rate, 5);
    assert.equal("rate" in lignes[1], false);
  });
});

describe("les minutes d'une gamme sont celles d'un LOT (17/10/2026)", () => {
  test("12 min lot 5 = 2,4 min par pièce ; un réglage compte une fois", async () => {
    const { minutesDeLaNomenclature, nomenclatureDepuisDocument } = await import("@/lib/erp/gpao");
    assert.equal(minutesDeLaNomenclature({ time_in_mins: 12, batch_size: 5 }), 2.4);
    assert.equal(minutesDeLaNomenclature({ time_in_mins: 45, batch_size: 5, fixed_time: 1 }), 45);
    assert.equal(minutesDeLaNomenclature({ time_in_mins: 12, batch_size: 0 }), 12);
    const n = nomenclatureDepuisDocument({
      name: "BOM",
      item: "AXE",
      quantity: 1,
      items: [],
      operations: [
        { operation: "Réglage", workstation: "Tour", time_in_mins: 45, fixed_time: 1, batch_size: 1 },
        { operation: "Tournage", workstation: "Tour", time_in_mins: 12, batch_size: 5 },
      ],
    });
    assert.equal(n.minutesReglage, 45);
    assert.equal(n.minutesOperations, 2.4);
  });

  test("le prix par pièce divise le coût d'usinage par le lot", async () => {
    const { chiffrage } = await import("@/lib/erp/leviers-usinage");
    const c = chiffrage(
      {
        name: "BOM",
        quantity: 1,
        raw_material_cost: 1.5,
        operations: [
          { operation: "Réglage", time_in_mins: 45, fixed_time: 1, operating_cost: 45, batch_size: 1 },
          { operation: "Tournage", time_in_mins: 12, operating_cost: 12, batch_size: 5 },
        ],
      },
      0,
      [20],
    );
    assert.equal(c.usinageParPiece, 2.4);
    assert.equal(c.lignes[0].revient, 1.5 + 2.4 + 45 / 20);
  });
});
