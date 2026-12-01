import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { chargeDesPostes, ordreDepuisDocument, placerOrdre, retardDe, semainesAPartirDe, tempsDOperation, type Poste } from "@/lib/erp/gpao";
import { differences, ordonnancer, suggestionsPourRetard } from "@/lib/erp/ordonnancement";
import { chiffrage, regroupements, tempsConstates } from "@/lib/erp/leviers-usinage";
import {
  declarerPanne,
  echeances,
  ecrireCarnet,
  etatDeMachine,
  indicateurs,
  indisponibilitesDeMaintenance,
  lireCarnet,
  panneEnCours,
  remettreEnService,
  tacheFaite,
} from "@/lib/erp/maintenance";

// Le samedi 17 octobre 2026 — le jour de l'audit.
const SAMEDI = "2026-10-17";
const LUNDI = "2026-10-19";

function poste(nom: string, heures = 8, over: Partial<Poste> = {}): Poste {
  return { nom, heuresParJour: heures, enParallele: 1, horairesSupposes: false, etat: "Production", coutHoraire: 60, sousTraite: false, delaiJours: 5, ...over };
}

function of(nom: string, ops: [string, string, number][], over: Record<string, unknown> = {}) {
  return ordreDepuisDocument({
    name: nom,
    production_item: nom,
    item_name: nom,
    qty: 10,
    produced_qty: 0,
    status: "Not Started",
    docstatus: 1,
    planned_start_date: `${LUNDI} 08:00:00`,
    operations: ops.map(([operation, workstation, minutes]) => ({ operation, workstation, time_in_mins: minutes, completed_qty: 0, status: "Pending" })),
    ...over,
  });
}

const postes = new Map([poste("Tour"), poste("Fraiseuse")].map((p) => [p.nom, p]));

describe("ordonnancement à capacité finie", () => {
  test("deux ordres sur le même tour, le même lundi : le second attend (le cas vu à l'écran le 17/10)", () => {
    const a = of("OF-A", [["Tournage", "Tour", 14 * 60]], { expected_delivery_date: "2026-10-21" });
    const b = of("OF-B", [["Tournage", "Tour", 14 * 60], ["Perçage", "Fraiseuse", 4 * 60]], { expected_delivery_date: "2026-10-22" });

    // Capacité infinie : B finit mercredi, comme s'il avait le tour pour lui seul — l'écran d'avant.
    assert.equal(placerOrdre(b, postes, SAMEDI).fin, "2026-10-21");

    const p = ordonnancer([a, b], postes, { aujourdhui: SAMEDI });
    assert.equal(p.get("OF-A")!.fin, "2026-10-20"); // 14 h : lundi 8 + mardi 6
    // B ne prend le tour qu'après A : mardi 2 h, mercredi 8, jeudi 4 ; puis le perçage jeudi.
    assert.equal(p.get("OF-B")!.operations[0].debut, "2026-10-20");
    assert.equal(p.get("OF-B")!.fin, "2026-10-22");
    assert.equal(p.get("OF-B")!.goulot?.poste, "Tour");
    assert.equal(retardDe(b, p.get("OF-B")!, SAMEDI), "a-risque");
  });

  test("un poste ne donne jamais plus que ses heures du jour", () => {
    const ordres = ["1", "2", "3"].map((n) => of(`OF-${n}`, [["T", "Tour", 6 * 60]]));
    const p = ordonnancer(ordres, postes, { aujourdhui: SAMEDI });
    const parJour = new Map<string, number>();
    for (const pl of p.values()) for (const oc of pl.occupations) parJour.set(oc.jour, (parJour.get(oc.jour) ?? 0) + oc.heures);
    for (const h of parJour.values()) assert.ok(h <= 8 + 1e-9);
    assert.equal([...parJour.values()].reduce((s, h) => s + h, 0), 18);
  });

  test("la priorité : en cours d'abord, puis début prévu, puis date promise", () => {
    const tard = of("OF-TARD", [["T", "Tour", 8 * 60]], { planned_start_date: "2026-10-26" });
    const promis = of("OF-PROMIS", [["T", "Tour", 8 * 60]], { expected_delivery_date: "2026-10-20" });
    const libre = of("OF-LIBRE", [["T", "Tour", 8 * 60]], { expected_delivery_date: "2026-11-20" });
    const encours = of("OF-ENCOURS", [["T", "Tour", 8 * 60]], { status: "In Process", expected_delivery_date: "2026-12-01" });
    const p = ordonnancer([tard, libre, promis, encours], postes, { aujourdhui: SAMEDI });
    assert.equal(p.get("OF-ENCOURS")!.debut, "2026-10-19");
    assert.equal(p.get("OF-PROMIS")!.debut, "2026-10-20");
    assert.equal(p.get("OF-LIBRE")!.debut, "2026-10-21");
    // Un début prévu plus tard est respecté, même si le tour est libre avant.
    assert.equal(p.get("OF-TARD")!.debut, "2026-10-26");
  });

  test("une machine en panne ne produit rien aujourd'hui ; la maintenance prend ses heures", () => {
    const panne = new Map([[ "Tour", poste("Tour", 8, { etat: "Problem" }) ]]);
    const lundi = "2026-10-19";
    const p = ordonnancer([of("OF-1", [["T", "Tour", 4 * 60]])], panne, { aujourdhui: lundi });
    assert.equal(p.get("OF-1")!.debut, "2026-10-20");
    // Déclarée un samedi, la panne pèse encore le lundi.
    assert.equal(ordonnancer([of("OF-1", [["T", "Tour", 4 * 60]])], panne, { aujourdhui: SAMEDI }).get("OF-1")!.debut, "2026-10-20");

    const m = ordonnancer([of("OF-1", [["T", "Tour", 8 * 60]])], postes, {
      aujourdhui: SAMEDI,
      indisponibilites: [{ poste: "Tour", jour: LUNDI, heures: 3, motif: "Vidange" }],
    });
    assert.deepEqual(m.get("OF-1")!.occupations.map((o) => [o.jour, o.heures]), [["2026-10-19", 5], ["2026-10-20", 3]]);
  });

  test("la sous-traitance occupe le calendrier, pas un poste", () => {
    const st = new Map([...postes, ["Trempe", poste("Trempe", 8, { sousTraite: true, delaiJours: 3 })]]);
    const p = ordonnancer([of("OF-1", [["T", "Tour", 8 * 60], ["Trempe", "Trempe", 60], ["F", "Fraiseuse", 60]])], st, { aujourdhui: SAMEDI });
    const ops = p.get("OF-1")!.operations;
    assert.deepEqual(ops.map((o) => [o.operation, o.debut, o.fin]), [
      ["T", "2026-10-19", "2026-10-19"],
      ["Trempe", "2026-10-20", "2026-10-22"],
      ["F", "2026-10-23", "2026-10-23"],
    ]);
  });

  test("une suggestion rattrape un retard sans en créer un autre", () => {
    // B, promis tôt, est derrière A (début prévu plus tôt, promis tard) sur le tour.
    const a = of("OF-A", [["T", "Tour", 16 * 60]], { planned_start_date: "2026-10-19", expected_delivery_date: "2026-11-20" });
    const b = of("OF-B", [["T", "Tour", 8 * 60]], { planned_start_date: "2026-10-20", expected_delivery_date: "2026-10-20" });
    const opts = { aujourdhui: SAMEDI };
    const base = ordonnancer([a, b], postes, opts);
    assert.equal(retardDe(b, base.get("OF-B")!, SAMEDI), "en-retard");
    const s = suggestionsPourRetard("OF-B", [a, b], postes, opts, base);
    assert.equal(s.length, 1);
    assert.equal(s[0].ordre, "OF-A");
    assert.equal(s[0].retardsAvant, 1);
    assert.equal(s[0].retardsApres, 0);
    assert.match(s[0].phrase, /^Décaler OF-A/);

    // Et aucune quand décaler l'autre le mettrait en retard à son tour.
    const a2 = of("OF-A", [["T", "Tour", 16 * 60]], { planned_start_date: "2026-10-19", expected_delivery_date: "2026-10-21" });
    const base2 = ordonnancer([a2, b], postes, opts);
    assert.deepEqual(suggestionsPourRetard("OF-B", [a2, b], postes, opts, base2), []);
  });

  test("differences dit ce qu'un déplacement change, avant de l'écrire", () => {
    const a = of("OF-A", [["T", "Tour", 16 * 60]], { planned_start_date: "2026-10-19", expected_delivery_date: "2026-11-20" });
    const b = of("OF-B", [["T", "Tour", 8 * 60]], { planned_start_date: "2026-10-20", expected_delivery_date: "2026-10-21" });
    const base = ordonnancer([a, b], postes, { aujourdhui: SAMEDI });
    const essai = ordonnancer([a, b], postes, { aujourdhui: SAMEDI, debuts: new Map([["OF-A", "2026-10-22"]]) });
    const d = differences([a, b], base, essai, SAMEDI);
    assert.deepEqual(d.find((x) => x.ordre === "OF-B")?.vers, "a-risque");
  });
});

describe("le temps au rythme des pièces", () => {
  test("12 pièces sur 40, 12 h pointées pour 20 h prévues : +100 %, pas « dans les temps »", () => {
    const t = tempsDOperation({ operation: "Tournage", time_in_mins: 1200, actual_operation_time: 720, completed_qty: 12 }, 40, new Set());
    assert.equal(t.attendu, 360);
    assert.equal(t.derive, 1);
    assert.equal(t.parPiecePrevu, 30);
    assert.equal(t.parPieceReel, 60);
  });

  test("aucune pièce faite : rien à comparer ; un réglage se compare entier", () => {
    assert.equal(tempsDOperation({ operation: "T", time_in_mins: 600, actual_operation_time: 90, completed_qty: 0 }, 10, new Set()).derive, null);
    const r = tempsDOperation({ operation: "Réglage", time_in_mins: 60, actual_operation_time: 90, completed_qty: 1 }, 10, new Set(["Réglage"]));
    assert.equal(r.attendu, 60);
    assert.equal(r.derive, 0.5);
    assert.equal(r.parPiecePrevu, null);
  });
});

describe("semaines affichées", () => {
  test("le week-end, on part de la semaine suivante", () => {
    assert.equal(semainesAPartirDe(SAMEDI, 2)[0], "2026-10-19");
    assert.equal(semainesAPartirDe("2026-10-15", 2)[0], "2026-10-12");
    const c = chargeDesPostes([], [poste("Tour")], SAMEDI, 2);
    assert.equal(c[0].semaines[0].capacite, 40);
  });
});

describe("leviers d'usinage", () => {
  const nomenclatures = new Map([
    ["NOM-AXE", { nom: "NOM-AXE", article: "AXE", quantite: 1, composants: [], minutesOperations: 30, minutesReglage: 60 }],
    ["NOM-SANS", { nom: "NOM-SANS", article: "SANS", quantite: 1, composants: [], minutesOperations: 30, minutesReglage: 0 }],
  ]);
  const prop = (article: string, nomenclature: string, quantite: number, lancerLe: string, pour: string, commande: string) => ({
    article,
    designation: article,
    nomenclature,
    quantite,
    pour,
    lancerLe,
    enRetard: false,
    niveau: 0,
    pourLesCommandes: [{ commande, ligne: commande, client: "C", quantite }],
  });

  test("la même pièce trois fois en huit jours : une série, deux réglages économisés", () => {
    const r = regroupements(
      [
        prop("AXE", "NOM-AXE", 48, "2026-10-27", "2026-11-03", "CC-1"),
        prop("AXE", "NOM-AXE", 60, "2026-11-02", "2026-11-10", "CC-2"),
        prop("AXE", "NOM-AXE", 30, "2026-11-04", "2026-11-12", "CC-3"),
        prop("AXE", "NOM-AXE", 10, "2026-12-15", "2026-12-20", "CC-4"),
      ],
      nomenclatures,
    );
    assert.equal(r.length, 1);
    assert.equal(r[0].quantite, 138);
    assert.equal(r[0].reglagesEconomises, 2);
    assert.equal(r[0].minutesEconomisees, 120);
    assert.equal(r[0].lancerLe, "2026-10-27");
    assert.equal(r[0].pour, "2026-11-03");
    assert.equal(r[0].proposition.pourLesCommandes.length, 3);
  });

  test("sans réglage, rien à regrouper", () => {
    assert.deepEqual(regroupements([prop("SANS", "NOM-SANS", 5, "2026-10-27", "2026-11-03", "a"), prop("SANS", "NOM-SANS", 5, "2026-10-28", "2026-11-04", "b")], nomenclatures), []);
  });

  test("le prix par quantité amortit le réglage ; la marge est une part du prix", () => {
    const c = chiffrage(
      {
        name: "NOM",
        quantity: 1,
        raw_material_cost: 4,
        operations: [
          { operation: "Réglage", time_in_mins: 60, fixed_time: 1, operating_cost: 60 },
          { operation: "Tournage", time_in_mins: 6, fixed_time: 0, operating_cost: 6 },
        ],
      },
      0.2,
      [1, 10],
    );
    assert.equal(c.coutReglage, 60);
    assert.equal(c.lignes[0].revient, 70);
    assert.equal(c.lignes[1].revient, 16);
    assert.equal(c.lignes[1].prix, 20);
    assert.equal(c.lignes[1].total, 200);
    assert.equal(c.incomplet, false);
  });

  test("le temps constaté, pondéré par les pièces", () => {
    const t = tempsConstates(
      { name: "NOM", quantity: 1, operations: [{ operation: "Tournage", time_in_mins: 30 }, { operation: "Réglage", time_in_mins: 60, fixed_time: 1 }] },
      [
        { name: "FT1", docstatus: 1, operation: "Tournage", total_time_in_mins: 400, total_completed_qty: 10 },
        { name: "FT2", docstatus: 1, operation: "Tournage", total_time_in_mins: 4400, total_completed_qty: 100 },
        { name: "FT3", docstatus: 0, operation: "Tournage", total_time_in_mins: 9999, total_completed_qty: 1 },
        { name: "FT4", docstatus: 1, operation: "Réglage", total_time_in_mins: 90 },
      ],
    );
    assert.equal(t[0].constate, 4800 / 110);
    assert.equal(t[0].fiches, 2);
    assert.equal(t[1].constate, 90);
    assert.equal(t[1].derive, 0.5);
  });
});

describe("maintenance des machines", () => {
  test("un carnet vide, absent ou abîmé reste un carnet vide", () => {
    for (const v of [undefined, "", "{pas du json", "null", 42]) assert.deepEqual(lireCarnet(v), { taches: [], journal: [] });
    const c = lireCarnet(JSON.stringify({ taches: [{ id: "a", libelle: "Graissage", heures: 100, dureeMinutes: 30 }, { libelle: "sans période" }] }));
    assert.equal(c.taches.length, 1);
    assert.deepEqual(lireCarnet(ecrireCarnet(c)), c);
  });

  test("les échéances : en jours, en heures de marche, jamais faite", () => {
    const taches = [
      { id: "j", libelle: "Nettoyage", jours: 7, heures: null, dureeMinutes: 20, derniereFois: "2026-10-05" },
      { id: "h", libelle: "Graissage", jours: null, heures: 100, dureeMinutes: 30, derniereFois: "2026-10-01" },
      { id: "n", libelle: "Géométrie", jours: 365, heures: null, dureeMinutes: 240, derniereFois: null },
      { id: "b", libelle: "Vidange", jours: 90, heures: null, dureeMinutes: 90, derniereFois: "2026-07-21" },
    ];
    const e = echeances(taches, new Map([["h", 95]]), SAMEDI);
    const par = new Map(e.map((x) => [x.tache.id, x]));
    assert.equal(par.get("j")!.etat, "en-retard");
    assert.equal(par.get("h")!.etat, "bientot");
    assert.equal(par.get("h")!.heuresRestantes, 5);
    assert.equal(par.get("n")!.phrase, "jamais faite");
    assert.equal(par.get("b")!.etat, "bientot");
    assert.equal(e[0].etat, "en-retard");
  });

  test("panne, remise en service, et les chiffres sur 30 jours", () => {
    const debut = new Date("2026-10-14T08:00:00Z");
    let c = declarerPanne({ taches: [], journal: [] }, "Broche", "bruit", "Chef", debut);
    assert.ok(panneEnCours(c));
    assert.equal(etatDeMachine("Production", c, []), "en-panne");
    // Une seconde déclaration ne double pas la panne.
    assert.equal(declarerPanne(c, "x", "", "", debut).journal.length, 1);
    c = remettreEnService(c, "roulement changé", new Date("2026-10-14T12:00:00Z"));
    assert.equal(panneEnCours(c), null);
    assert.match(c.journal[0].remarque, /bruit — roulement changé/);
    const i = indicateurs(c, 8, new Date("2026-10-17T12:00:00Z"), 30);
    assert.equal(i.pannes, 1);
    assert.equal(i.heuresDePanne, 4);
    assert.equal(i.mttr, 4);
    assert.ok(i.disponibilite !== null && i.disponibilite > 0.97 && i.disponibilite < 1);
  });

  test("une panne d'un week-end ne compte que les heures ouvertes", () => {
    const c = remettreEnService(declarerPanne({ taches: [], journal: [] }, "x", "", "", new Date("2026-10-16T16:00:00Z")), "", new Date("2026-10-19T08:00:00Z"));
    // Vendredi + lundi traversés : au plus 2 × 8 h, pas 64 h.
    assert.ok(indicateurs(c, 8, new Date("2026-10-20T00:00:00Z")).heuresDePanne <= 16);
  });

  test("une tâche faite remet son échéance et entre au journal", () => {
    const c = tacheFaite(
      { taches: [{ id: "g", libelle: "Graissage", jours: 7, heures: null, dureeMinutes: 30, derniereFois: null }], journal: [] },
      "g",
      30,
      "",
      "Chef",
      new Date("2026-10-17T10:00:00Z"),
    );
    assert.equal(c.taches[0].derniereFois, "2026-10-17");
    assert.equal(c.journal[0].type, "preventif");
    // Tout juste fait : à jour, pas « bientôt » (préavis d'un quart de la période).
    assert.equal(echeances(c.taches, new Map(), SAMEDI)[0].etat, "a-jour");
    assert.equal(echeances(c.taches, new Map(), "2026-10-22")[0].etat, "bientot");
  });

  test("le planning perd les heures de la maintenance due", () => {
    const i = indisponibilitesDeMaintenance(
      [
        {
          nom: "Tour",
          heuresDepuis: new Map(),
          carnet: {
            journal: [],
            taches: [
              { id: "r", libelle: "Nettoyage", jours: 7, heures: null, dureeMinutes: 60, derniereFois: "2026-10-01" },
              { id: "f", libelle: "Vidange", jours: 90, heures: null, dureeMinutes: 90, derniereFois: "2026-08-03" },
              { id: "x", libelle: "Annuel", jours: 365, heures: null, dureeMinutes: 240, derniereFois: "2026-10-01" },
            ],
          },
        },
      ],
      SAMEDI,
      42,
    );
    assert.deepEqual(i.map((x) => [x.jour, x.heures]), [["2026-10-19", 1], ["2026-11-02", 1.5]]);
  });
});

describe("l'atelier en 3D : le plan", async () => {
  const { BORNES, ecrirePlanDAtelier, fluxDesGammes, formeDevinee, lirePlace, lirePlanDAtelier, minutesDeTransport, planComplet } = await import("@/lib/erp/plan-atelier");

  test("la forme se devine au nom du poste", () => {
    assert.equal(formeDevinee("Tour CN 1"), "tour");
    assert.equal(formeDevinee("Centre 5 axes"), "centre");
    assert.equal(formeDevinee("Rectifieuse plane"), "rectifieuse");
    assert.equal(formeDevinee("Contrôle tridimensionnel"), "controle");
    assert.equal(formeDevinee("Ébavurage"), "etabli");
    assert.equal(formeDevinee("Four"), "autre");
  });

  test("un plan venu du navigateur est borné, jamais refusé pour une valeur absurde", () => {
    for (const v of [null, "", "{", "[]", 42]) assert.equal(lirePlanDAtelier(v), null);
    const p = lirePlanDAtelier({
      largeur: 99999,
      profondeur: -3,
      hauteurMurs: "x",
      cloisons: Array.from({ length: 500 }, () => ({ x1: 0, z1: 0, x2: 1, z2: 1 })),
      machines: { "Tour CN 1": { x: 4, z: 3, rot: 95, forme: "ovni", libelle: "x".repeat(200), caracteristiques: Array.from({ length: 50 }, (_, i) => `c${i}`), annee: 1500 } },
      liens: [{ de: "A", vers: "A" }, { de: "A", vers: "B", type: "teleporteur", minutes: 99999 }],
    })!;
    assert.equal(p.largeur, BORNES.largeur[1]);
    assert.equal(p.profondeur, BORNES.profondeur[0]);
    assert.equal(p.hauteurMurs, 3);
    assert.equal(p.cloisons.length, BORNES.cloisons);
    const m = p.machines["Tour CN 1"];
    assert.equal(m.rot, 90);
    assert.equal(m.forme, "autre");
    assert.equal(m.libelle.length, 60);
    assert.equal(m.caracteristiques.length, BORNES.caracteristiques);
    assert.equal(m.annee, null);
    assert.deepEqual(p.liens.map((l) => [l.type, l.minutes]), [["flux", BORNES.minutes[1]]]);
    assert.deepEqual(lirePlanDAtelier(ecrirePlanDAtelier(p)), p);
  });

  test("le plan complet : les postes nouveaux rangés, les fantômes retirés, l'ancienne place reprise", () => {
    const stocke = lirePlanDAtelier({
      largeur: 30,
      profondeur: 20,
      machines: { A: { x: 3, z: 3, rot: 0, forme: "tour" }, Supprime: { x: 9, z: 9 } },
      liens: [{ id: "1", de: "A", vers: "Supprime" }],
    });
    const p = planComplet(stocke, [{ nom: "A" }, { nom: "B" }, { nom: "C", ancienne: lirePlace('{"x":20,"z":12,"rot":90,"forme":"centre"}') }]);
    assert.deepEqual(Object.keys(p.machines).sort(), ["A", "B", "C"]);
    assert.equal(p.machines.B.x, 8);
    assert.equal(p.machines.C.forme, "centre");
    assert.equal(p.liens.length, 0);
    assert.equal(p.largeur, 30);
    // Sans plan enregistré, la pièce prend la taille de ses machines.
    const neuf = planComplet(null, ["1", "2", "3", "4", "5", "6"].map((nom) => ({ nom })));
    assert.ok(neuf.largeur >= 21 && neuf.profondeur >= 11);
  });

  test("le temps de transport : celui du lien, dans un sens ou l'autre, sinon la manutention", () => {
    const p = lirePlanDAtelier({ machines: {}, liens: [{ de: "Tour", vers: "Fraiseuse", type: "convoyeur", minutes: 2 }] })!;
    assert.equal(minutesDeTransport(p, "Fraiseuse", "Tour"), 2);
    assert.equal(minutesDeTransport(p, "Tour", "Contrôle"), 5);
  });

  test("les flux des gammes : qui suit qui, et combien d'ordres", () => {
    const f = fluxDesGammes([of("OF-1", [["T", "Tour", 60], ["F", "Fraiseuse", 60]]), of("OF-2", [["T", "Tour", 60], ["F", "Fraiseuse", 60], ["C", "Tour", 30]])]);
    assert.deepEqual(f.map((x) => [x.de, x.vers, x.ordres]), [["Tour", "Fraiseuse", 2], ["Fraiseuse", "Tour", 1]]);
  });
});

describe("l'atelier en 3D : la simulation", async () => {
  const { SCENARIO_DE_REFERENCE, comparer, etatDeLaPlace, hasard, instant, ouEst, simuler } = await import("@/lib/erp/simulation-atelier");

  const base = (ordres: ReturnType<typeof of>[], extra: Record<string, unknown> = {}) =>
    simuler({
      ordres,
      postes,
      aujourdhui: SAMEDI,
      horizonJours: 6,
      transport: () => 30,
      maintenances: [],
      enPanne: new Set(),
      fiabilite: new Map(),
      scenario: SCENARIO_DE_REFERENCE,
      ...extra,
    });

  test("un tour ne fait qu'une série à la fois ; le bac voyage, puis attend la machine suivante", () => {
    const a = of("OF-A", [["Tournage", "Tour", 8 * 60]]);
    const b = of("OF-B", [["Tournage", "Tour", 4 * 60], ["Perçage", "Fraiseuse", 2 * 60]]);
    const s = base([a, b]);
    assert.equal(s.jours[0], LUNDI);
    const tour = s.passages.filter((p) => p.poste === "Tour").sort((x, y) => x.debut - y.debut);
    for (let i = 1; i < tour.length; i += 1) assert.ok(tour[i].debut >= tour[i - 1].fin - 1e-9);
    // Même début, sans date promise : A passe d'abord (ordre des noms), B attend le tour.
    const pb = s.parOrdre.get("OF-B")!;
    const transport = pb.find((p) => p.activite === "transport")!;
    assert.equal(transport.depuis, "Tour");
    assert.equal(transport.fin - transport.debut, 0.5);
    const mardi9h = instant(s.jours, "2026-10-20", 1);
    assert.equal(ouEst(s.parOrdre.get("OF-A")!, instant(s.jours, LUNDI, 2), s.resultats.get("OF-A")!.fin).etat, "sur-machine");
    assert.ok(["sur-machine", "en-attente", "en-transport", "fini"].includes(ouEst(pb, mardi9h, s.resultats.get("OF-B")!.fin).etat));
    assert.ok(s.resultats.get("OF-B")!.fin !== null);
  });

  test("les heures du jour seulement : 14 h de tour se font en deux jours", () => {
    const s = base([of("OF-1", [["T", "Tour", 14 * 60]])]);
    assert.equal(s.resultats.get("OF-1")!.jourDeFin, "2026-10-20");
    // Six heures de plus par jour : 14 h tiennent dans la journée de lundi.
    const plus = base([of("OF-1", [["T", "Tour", 14 * 60]])], { scenario: { ...SCENARIO_DE_REFERENCE, heuresSup: { Tour: 6 } } });
    assert.equal(plus.resultats.get("OF-1")!.jourDeFin, LUNDI);
  });

  test("une machine de plus, et deux ordres passent ensemble", () => {
    const ordres = [of("OF-1", [["T", "Tour", 8 * 60]], { expected_delivery_date: LUNDI }), of("OF-2", [["T", "Tour", 8 * 60]], { expected_delivery_date: LUNDI })];
    const ref = base(ordres);
    const essai = base(ordres, { scenario: { ...SCENARIO_DE_REFERENCE, placesEnPlus: { Tour: 1 } } });
    const c = comparer(ref, essai);
    assert.equal(c.retardsAvant, 1);
    assert.equal(c.retardsApres, 0);
    assert.equal(c.changes.length, 1);
  });

  test("la panne en cours au départ, la maintenance prévue : la machine ne produit pas", () => {
    const s = base([of("OF-1", [["T", "Tour", 4 * 60]])], {
      enPanne: new Set(["Tour"]),
      fiabilite: new Map([["Tour", { mtbf: null, mttr: 3 }]]),
    });
    const debut = s.parOrdre.get("OF-1")![0].debut;
    assert.ok(debut >= instant(s.jours, LUNDI, 3) - 1e-9);
    assert.equal(etatDeLaPlace(s, "Tour", instant(s.jours, LUNDI, 1)).etat, "panne");
    const m = base([of("OF-1", [["T", "Tour", 4 * 60]])], { maintenances: [{ poste: "Tour", jour: LUNDI, heures: 2, motif: "Vidange" }] });
    assert.equal(etatDeLaPlace(m, "Tour", instant(m.jours, LUNDI, 1)).etat, "maintenance");
    assert.ok(m.parOrdre.get("OF-1")![0].debut >= instant(m.jours, LUNDI, 2) - 1e-9);
  });

  test("les aléas suivent le MTBF réel, et la même graine rejoue la même histoire", () => {
    const ordres = [of("OF-1", [["T", "Tour", 30 * 60]])];
    const fiab = new Map([["Tour", { mtbf: 4, mttr: 1 }]]);
    const a = base(ordres, { fiabilite: fiab, scenario: { ...SCENARIO_DE_REFERENCE, aleas: true, graine: 42 } });
    const b = base(ordres, { fiabilite: fiab, scenario: { ...SCENARIO_DE_REFERENCE, aleas: true, graine: 42 } });
    assert.ok(a.arrets.filter((x) => x.type === "panne").length >= 2);
    assert.deepEqual(a.arrets, b.arrets);
    // Sans panne relevée (MTBF inconnu), aucune panne n'est inventée.
    const sans = base(ordres, { fiabilite: new Map([["Tour", { mtbf: null, mttr: null }]]), scenario: { ...SCENARIO_DE_REFERENCE, aleas: true, graine: 42 } });
    assert.equal(sans.arrets.length, 0);
    const r = hasard(7);
    assert.equal(r(), hasard(7)());
  });

  test("la sous-traitance part le temps du délai, sans occuper de machine", () => {
    const st = new Map([...postes, ["Trempe", poste("Trempe", 8, { sousTraite: true, delaiJours: 2 })]]);
    const s = base([of("OF-1", [["T", "Tour", 4 * 60], ["Trempe", "Trempe", 60], ["F", "Fraiseuse", 60]])], { postes: st });
    const p = s.parOrdre.get("OF-1")!;
    const trempe = p.find((x) => x.activite === "sous-traitance")!;
    assert.ok(trempe.fin - trempe.debut >= 24);
    assert.ok(p.find((x) => x.poste === "Fraiseuse")!.debut >= trempe.fin);
  });
});
