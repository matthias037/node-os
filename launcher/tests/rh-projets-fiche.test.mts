import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { RESSOURCES_RH } from "@/config/rh";
import { RESSOURCES_GANTT } from "@/config/gantt";
import { traduireTerme } from "@/lib/erp/lexique";
import { calendrierFerme, joursFeriesFrance, paques, weekEnds } from "@/lib/rh/jours-feries";
import {
  anciennete,
  departValide,
  lignesSanctionnees,
  peutRembourser,
  peutStatuerConge,
  peutStatuerNote,
  resteARembourser,
  soldesDepuisDetails,
} from "@/lib/rh/fiche";
import {
  avancementParTaches,
  champsPourEtat,
  heuresTotales,
  libelleHeures,
  retardJours,
  transitionsTache,
} from "@/lib/gantt/fiche";

/**
 * Le RH et les Projets revus le 16/09/2026 : la fiche salarié, la validation
 * des congés et des notes de frais, la fiche projet et la fiche tâche.
 *
 * Ce que ces tests fixent, sans réseau : les règles de HRMS/ERPNext mesurées
 * par bench sur test1 (Approved/Rejected avant validation, montant sanctionné,
 * date de sortie, completed_on), le calendrier que HRMS exige, et les
 * registres.
 */

const par = <T extends { slug: string }>(liste: readonly T[], slug: string): T => liste.find((r) => r.slug === slug)!;

describe("⚠️  le calendrier que HRMS exige avant d'approuver un congé", () => {
  test("Pâques, et les fériés qui en dépendent", () => {
    assert.equal(paques(2026), "2026-04-05");
    assert.equal(paques(2025), "2025-04-20");
    assert.equal(paques(2027), "2027-03-28");
    const f = Object.fromEntries(joursFeriesFrance(2026).map((j) => [j.libelle, j.date]));
    assert.equal(f["Lundi de Pâques"], "2026-04-06");
    assert.equal(f["Ascension"], "2026-05-14");
    assert.equal(f["Lundi de Pentecôte"], "2026-05-25");
    assert.equal(f["Fête nationale"], "2026-07-14");
    assert.equal(joursFeriesFrance(2026).length, 11);
  });

  test("les week-ends, sans doublon avec un férié", () => {
    assert.equal(weekEnds(2026).length, 104);
    // Le 1er novembre 2026 est un dimanche : une seule ligne pour ce jour.
    const c = calendrierFerme(2026);
    assert.equal(c.filter((j) => j.date === "2026-11-01").length, 1);
    assert.equal(c.find((j) => j.date === "2026-11-01")?.libelle, "Toussaint");
    assert.equal(c.length, 104 + 11 - 2, "deux fériés tombent un week-end en 2026");
  });
});

describe("congés et notes de frais : les règles de HRMS", () => {
  test("⚠️  on ne statue que sur un brouillon encore ouvert", () => {
    assert.equal(peutStatuerConge({ name: "L1", docstatus: 0, status: "Open" }), true);
    assert.equal(peutStatuerConge({ name: "L1", docstatus: 1, status: "Approved" }), false);
    assert.equal(peutStatuerNote({ name: "E1", docstatus: 0, approval_status: "Draft" }), true);
    assert.equal(peutStatuerNote({ name: "E1", docstatus: 0, approval_status: "Rejected" }), false);
  });

  test("⚠️  approuver une note pose le montant sanctionné de chaque ligne", () => {
    const lignes = lignesSanctionnees([
      { expense_type: "Travel", amount: 45.5, sanctioned_amount: 0 },
      { expense_type: "Food", amount: 20, sanctioned_amount: 12 },
    ]);
    assert.equal(lignes[0].sanctioned_amount, 45.5, "sans cette copie, le total accordé vaut 0 et rien ne se rembourse");
    assert.equal(lignes[1].sanctioned_amount, 12, "un montant déjà réduit est gardé");
  });

  test("⚠️  et le centre de coûts de l'en-tête sur chaque ligne qui n'en a pas", () => {
    const lignes = lignesSanctionnees(
      [{ amount: 10, cost_center: null }, { amount: 5, cost_center: "Atelier - TEST1" }],
      "Principal - TEST1",
    );
    assert.equal(lignes[0].cost_center, "Principal - TEST1", "HRMS l'exige à la validation, et ne le pose pas lui-même");
    assert.equal(lignes[1].cost_center, "Atelier - TEST1", "un centre déjà choisi est gardé");
    assert.equal(lignesSanctionnees([{ amount: 10 }], null)[0].cost_center, undefined);
  });

  test("le remboursement porte sur ce qui reste", () => {
    const note = { name: "E1", docstatus: 1, approval_status: "Approved", total_sanctioned_amount: 45.5, total_amount_reimbursed: 0 };
    assert.equal(peutRembourser(note), true);
    assert.equal(resteARembourser(note), 45.5);
    assert.equal(peutRembourser({ ...note, total_amount_reimbursed: 45.5 }), false);
    assert.equal(peutRembourser({ ...note, docstatus: 0 }), false);
  });

  test("le solde par type, dans les mots du client", () => {
    const soldes = soldesDepuisDetails({
      leave_allocation: { "Casual Leave": { total_leaves: 10, leaves_taken: 3, leaves_pending_approval: 2, remaining_leaves: 7 } },
      leave_approver: null,
    });
    assert.deepEqual(soldes, [{ type: "Casual Leave", attribues: 10, pris: 3, enAttente: 2, restants: 7 }]);
    assert.deepEqual(soldesDepuisDetails(null), []);
  });

  test("ancienneté et départ", () => {
    assert.equal(anciennete("2024-06-15", "2026-09-16"), "2 ans et 3 mois");
    assert.equal(anciennete("2026-05-01", "2026-09-16"), "4 mois");
    assert.equal(anciennete("2026-09-02", "2026-09-16"), "ce mois-ci");
    assert.equal(anciennete(null, "2026-09-16"), null);
    assert.equal(departValide("Left", ""), false, "HRMS refuse un départ sans date de sortie");
    assert.equal(departValide("Left", "2026-10-31"), true);
    assert.equal(departValide("Active", ""), true);
  });
});

describe("projets et tâches : les règles d'ERPNext", () => {
  test("les gestes d'une tâche suivent son état, un seul principal", () => {
    for (const s of ["Open", "Working", "Pending Review", "Completed"]) {
      const t = transitionsTache(s);
      assert.ok(t.length > 0, s);
      assert.ok(t.filter((x) => x.principale).length <= 1, s);
    }
    assert.equal(transitionsTache("Open")[0].vers, "Working");
    assert.equal(transitionsTache("Completed")[0].vers, "Open");
  });

  test("⚠️  terminer pose completed_on et 100 % ; rouvrir les efface", () => {
    assert.deepEqual(champsPourEtat("Completed", "2026-09-16"), { status: "Completed", completed_on: "2026-09-16", progress: 100 });
    assert.deepEqual(champsPourEtat("Open", "2026-09-16"), { status: "Open", completed_on: null, progress: 0 });
    assert.deepEqual(champsPourEtat("Working", "2026-09-16"), { status: "Working" });
  });

  test("le retard ne se compte que sur ce qui n'est pas fini", () => {
    assert.equal(retardJours({ name: "T", status: "Working", exp_end_date: "2026-09-10" }, "exp_end_date", "2026-09-16"), 6);
    assert.equal(retardJours({ name: "T", status: "Completed", exp_end_date: "2026-09-10" }, "exp_end_date", "2026-09-16"), 0);
    assert.equal(retardJours({ name: "T", status: "Open", exp_end_date: "2026-09-20" }, "exp_end_date", "2026-09-16"), 0);
    assert.equal(retardJours({ name: "T", status: "Open" }, "exp_end_date", "2026-09-16"), 0);
  });

  test("les heures s'additionnent et se lisent", () => {
    assert.equal(heuresTotales([{ hours: 3 }, { hours: 1.5 }, { hours: "x" }]), 4.5);
    assert.equal(libelleHeures(4.5), "4 h 30");
    assert.equal(libelleHeures(12), "12 h");
    assert.deepEqual(avancementParTaches([{ status: "Completed" }, { status: "Working" }, { status: "Cancelled" }]), { faites: 1, total: 2, pct: 50 });
  });
});

describe("les registres RH et Projets", () => {
  test("chaque fiche se nomme par un champ lisible", () => {
    for (const r of [...RESSOURCES_RH, ...RESSOURCES_GANTT]) {
      if (["services", "postes", "jours-feries", "types-activite"].includes(r.slug)) continue;
      assert.ok(r.champTitre, `${r.slug} sans champTitre`);
    }
    assert.equal(par(RESSOURCES_RH, "salaries").champTitre, "employee_name");
    assert.equal(par(RESSOURCES_GANTT, "projets").champTitre, "project_name");
  });

  test("les onglets filtrent sur des états qu'HRMS et ERPNext connaissent", () => {
    const conges = par(RESSOURCES_RH, "conges");
    assert.deepEqual(conges.filtreEtat?.onglets.find((o) => o.cle === "a_valider")?.valeurs, ["Open"]);
    const notes = par(RESSOURCES_RH, "notes-frais");
    assert.equal(notes.filtreEtat?.champ, "approval_status");
    const taches = par(RESSOURCES_GANTT, "taches");
    const connus = new Set(taches.kanban!.colonnes.map((c) => c.valeur));
    for (const o of taches.filtreEtat!.onglets) for (const v of o.valeurs ?? []) assert.ok(connus.has(v), v);
  });

  test("un projet, un poste, un service, un type d'activité se créent depuis le champ", () => {
    assert.equal(par(RESSOURCES_GANTT, "taches").champs.find((c) => c.nom === "project")?.creationRapide?.champNom, "project_name");
    const salarie = par(RESSOURCES_RH, "salaries");
    assert.equal(salarie.champsOptionnels!.find((c) => c.nom === "designation")?.creationRapide?.champNom, "designation_name");
    assert.equal(salarie.champsOptionnels!.find((c) => c.nom === "department")?.creationRapide?.champNom, "department_name");
    const feuille = par(RESSOURCES_GANTT, "feuilles-temps");
    assert.equal(feuille.lignes!.colonnes.find((c) => c.nom === "activity_type")?.creationRapide?.champNom, "activity_type");
    assert.ok(feuille.lignes!.colonnes.some((c) => c.nom === "task"), "le temps se saisit par tâche");
  });

  test("les états RH et projets se lisent en français", () => {
    for (const [terme, attendu] of [["Approved", "Approuvée"], ["Working", "En cours"], ["Pending Review", "À relire"], ["Present", "Présent"], ["Casual Leave", "Congés payés"], ["Travel", "Déplacement"]] as const) {
      assert.equal(traduireTerme(terme), attendu, terme);
    }
  });
});
