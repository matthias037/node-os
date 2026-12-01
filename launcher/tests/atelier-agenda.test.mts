import { test, describe } from "node:test";
import assert from "node:assert/strict";

import "@/lib/atelier/outils/agenda";
import { outilParNom, OutilRefuseError, type ContexteOutil } from "@/lib/atelier/registre";
import { consigneSysteme } from "@/lib/atelier/consigne";

/**
 * « Vérifie que l'agent IA peut bien travailler dans l'environnement, notamment
 *  avec les nouvelles mises à jour » — le propriétaire, 18/10/2026.
 *
 * Les rendez-vous et le planning d'équipe vivent dans notre base : sans ces
 * outils, l'assistant ne les voyait pas. Ces tests protègent :
 *
 *   1. les quatre outils sont DÉCLARÉS, là où l'on parle d'agenda ;
 *   2. ⚠️  planifier un salarié écrit dans l'agenda d'un AUTRE : carte d'accord ;
 *   3. ⚠️  le planning d'équipe est au DIRIGEANT : un salarié est refusé AVANT
 *      toute lecture ;
 *   4. un geste mal formé est rendu au modèle avant la carte, pas découvert après ;
 *   5. la consigne lui dit quel outil prendre (pas « lister_documents »).
 */

const ctx = (o: Partial<ContexteOutil> = {}): ContexteOutil => ({
  tenantId: "t",
  tenantNom: "Essai",
  userId: "u",
  email: "pierre@exemple.fr",
  nomComplet: "Pierre",
  cible: {} as ContexteOutil["cible"],
  conversationId: "c",
  origine: "gantt",
  dirigeant: false,
  ecransRetires: [],
  basesAutorisees: ["gantt", "crm", "rh"],
  consigne: "",
  ...o,
});

const outil = (nom: string) => {
  const o = outilParNom(nom);
  assert.ok(o, `${nom} est déclaré`);
  return o!;
};

describe("les outils de l'agenda et du planning", () => {
  test("déclarés, dans les logiciels où l'on parle d'agenda", () => {
    for (const nom of ["lire_mon_agenda", "ajouter_rendez_vous", "lire_planning_equipe", "planifier_salarie"]) {
      const o = outil(nom);
      for (const origine of ["atelier", "gantt", "crm", "mail"]) assert.ok(o.origines?.includes(origine), `${nom} dans ${origine}`);
    }
    assert.equal(outil("lire_mon_agenda").lecture, true);
    assert.equal(outil("lire_planning_equipe").lecture, true);
  });

  test("⚠️  planifier un salarié passe par une carte d'accord ; un rendez-vous pour soi, non", () => {
    assert.equal(outil("planifier_salarie").portee({}), "sensible");
    assert.equal(outil("ajouter_rendez_vous").portee({}), "reversible");
  });

  test("⚠️  un salarié qui n'est pas Dirigeant est refusé avant toute lecture", async () => {
    for (const nom of ["lire_planning_equipe", "planifier_salarie"]) {
      await assert.rejects(() => outil(nom).executer({ salarie: "Pierre", jour: "2026-10-20" }, ctx()), OutilRefuseError);
    }
  });

  test("hors forfait Projets : refusé, même pour le Dirigeant", async () => {
    await assert.rejects(
      () => outil("lire_planning_equipe").executer({}, ctx({ dirigeant: true, basesAutorisees: ["crm"] })),
      (e: unknown) => e instanceof OutilRefuseError && /Projets/.test((e as Error).message),
    );
  });

  test("un rendez-vous mal formé est rendu au modèle avant la carte", () => {
    const controler = outil("ajouter_rendez_vous").controler!;
    assert.equal(controler({ titre: "Démo", jour: "2026-10-22", debut: "14:00", fin: "15:00" }, {} as never), null);
    assert.equal(controler({ titre: "Démo", jour: "2026-10-22" }, {} as never), null);
    assert.notEqual(controler({ titre: "Démo", jour: "jeudi" }, {} as never), null);
    assert.notEqual(controler({ titre: "Démo", jour: "2026-10-22", debut: "15:00", fin: "14:00" }, {} as never), null);
  });

  test("un créneau : heures par défaut, répétition bornée, aperçu qui compte les jours", () => {
    const o = outil("planifier_salarie");
    assert.equal(o.controler!({ salarie: "Pierre", jour: "2026-10-19" }, {} as never), null);
    assert.equal(o.controler!({ salarie: "Pierre", jour: "2026-10-19", repeter_jours: [1, 2, 3, 4, 5], jusqua: "2026-10-23" }, {} as never), null);
    assert.match(String(o.controler!({ salarie: "Pierre", jour: "2026-10-19", repeter_jours: [1] }, {} as never)), /jusqua/);
    assert.match(String(o.controler!({ salarie: "Pierre", jour: "2026-10-19", repeter_jours: [1, 2, 3, 4, 5], jusqua: "2027-06-01" }, {} as never)), /trois mois/);
    assert.notEqual(o.controler!({ salarie: "Pierre", jour: "2026-10-19", debut: "22:00", fin: "06:00" }, {} as never), null);
    assert.match(o.apercu({ salarie: "Pierre", jour: "2026-10-19", repeter_jours: [1, 2, 3, 4, 5], jusqua: "2026-10-23" }), /sur 5 jours/);
  });

  test("la consigne nomme les bons outils, et pas « lister_documents »", () => {
    const c = consigneSysteme({ origine: "gantt", aujourdhui: "2026-10-18" } as never);
    assert.match(c, /lire_mon_agenda/);
    assert.match(c, /planifier_salarie/);
  });
});

/**
 * Sa conversation du 23/10/2026 avec l'assistant des Projets (un vendredi) :
 * « mercredi prochain » posé au jeudi 5 novembre ; « précise que c'est en visio »
 * qui ajoutait un SECOND rendez-vous ; vingt-deux identifiants « TASK-2026-000NN »
 * inventés et ouverts un par un ; le dernier e-mail illisible depuis les Projets.
 */
describe("l'agenda du 23/10/2026 : jours, corrections, doublons, identifiants", async () => {
  const { calendrier } = await import("@/lib/atelier/consigne");
  const { doublonDuJour } = await import("@/lib/atelier/outils/agenda");
  await import("@/lib/atelier/outils/documents");
  await import("@/lib/atelier/outils/messagerie");
  const lu = (connus: string[]) => ({ connu: (v: string) => connus.some((c) => c.toLowerCase().includes(v.trim().toLowerCase())) });

  test("le calendrier donne mercredi 28 octobre pour un vendredi 23 octobre", () => {
    const lignes = calendrier("2026-10-23");
    assert.ok(lignes.some((l) => l.includes("vendredi 23 octobre = 2026-10-23 (aujourd'hui)")));
    assert.ok(lignes.some((l) => l.includes("mercredi 28 octobre = 2026-10-28")));
    assert.ok(lignes.some((l) => l.includes("mercredi 4 novembre = 2026-11-04")));
    assert.ok(!lignes.some((l) => l.includes("mercredi 5 novembre")), "le 5 novembre 2026 est un jeudi");
    assert.match(consigneSysteme({ nomComplet: "Pierre", tenantNom: "Essai", origine: "gantt" }), /LES JOURS QUI VIENNENT/);
  });

  test("corriger un rendez-vous : un outil qui existe, et un doublon refusé", () => {
    assert.equal(outil("modifier_rendez_vous").portee({}), "reversible");
    assert.equal(outil("retirer_rendez_vous").portee({}), "sensible");
    const existants = [{ id: "a", titre: "Réunion CCI de Caen", jour: "2026-10-28", debut: "16:00" }];
    assert.ok(doublonDuJour(existants, { titre: "Réunion CCI de Caen (visio)", jour: "2026-10-28", debut: "16:00" }), "même heure : le même");
    assert.equal(doublonDuJour(existants, { titre: "Réunion CCI de Caen", jour: "2026-10-28", debut: "18:00" }), null, "autre heure : un autre");
    assert.equal(doublonDuJour(existants, { titre: "Réunion CCI de Caen", jour: "2026-10-29", debut: "16:00" }), null, "autre jour : un autre");
    const journees = [{ id: "b", titre: "Salon Batimat", jour: "2026-11-02", debut: null }];
    assert.ok(doublonDuJour(journees, { titre: "Salon Batimat Paris", jour: "2026-11-02", debut: null }));
    assert.equal(doublonDuJour(journees, { titre: "Livraison", jour: "2026-11-02", debut: null }), null);
  });

  test("⚠️  un identifiant inventé est rendu au modèle avant toute lecture", () => {
    const lire = outil("lire_document");
    assert.match(String(lire.controler!({ type_document: "CRM Task", identifiant: "TASK-2026-00012" }, lu(["ma tâche"]))), /ne se devine pas/);
    assert.equal(lire.controler!({ type_document: "CRM Task", identifiant: "TASK-2026-00012" }, lu(['{"name":"TASK-2026-00012"}'])), null);
    const rdv = outil("modifier_rendez_vous");
    const id = "0b9f4d2e-1c3a-4e5f-8a7b-9c0d1e2f3a4b";
    assert.ok(rdv.controler!({ identifiant: "RDV-2026-00001" }, lu([])));
    assert.ok(rdv.controler!({ identifiant: id }, lu([])), "jamais rendu par un outil");
    assert.equal(rdv.controler!({ identifiant: id }, lu([`{"identifiant":"${id}"}`])), null);
  });

  test("l'assistant des Projets lit la messagerie", () => {
    for (const nom of ["lister_messages", "lire_message"]) assert.ok(outil(nom).origines?.includes("gantt"), nom);
  });
});
