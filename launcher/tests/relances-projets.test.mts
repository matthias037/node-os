import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { IMPORTANCE_RELANCE, PROJET_RELANCE, RESSOURCES_CRM } from "@/config/crm";
import { teinteDe } from "@/config/crm-champs";
import {
  cleDeProjet,
  libelleDeProjet,
  libellesDeProjets,
  niveauDImportance,
  projetsALire,
  projetsPresents,
  rangDImportance,
  teinteDImportance,
} from "@/lib/erp/projets";

/**
 * Les relances par projet et en couleur (16/10/2026) — demande de Matthias :
 * « que les relances puissent se trier par projet et avoir des couleurs pour
 * leur niveau d'importance ». Son espace : 14 relances, toutes rattachées à
 * deux affaires de marchés publics.
 */

const relance = (nom: string, type: string | null, fiche: string | null, priorite?: string) => ({
  name: nom,
  reference_doctype: type,
  reference_docname: fiche,
  priority: priorite,
});

const RELANCES = [
  relance("T1", "CRM Deal", "CRM-DEAL-2026-00001", "High"),
  relance("T2", "CRM Deal", "CRM-DEAL-2026-00001", "Low"),
  relance("T3", "CRM Deal", "CRM-DEAL-2026-00002", "Medium"),
  relance("T4", "CRM Lead", "CRM-LEAD-2026-00007"),
  relance("T5", null, null, "High"),
];

describe("le projet d'une relance", () => {
  test("sa clé réunit le type et le nom de la fiche — une piste et une affaire peuvent porter le même nom", () => {
    assert.equal(cleDeProjet(RELANCES[0], PROJET_RELANCE), "CRM Deal|CRM-DEAL-2026-00001");
    assert.notEqual(
      cleDeProjet(relance("A", "CRM Deal", "X"), PROJET_RELANCE),
      cleDeProjet(relance("B", "CRM Lead", "X"), PROJET_RELANCE),
    );
  });

  test("une relance rattachée à rien n'a pas de projet, même à moitié remplie", () => {
    assert.equal(cleDeProjet(RELANCES[4], PROJET_RELANCE), null);
    assert.equal(cleDeProjet(relance("A", "CRM Deal", ""), PROJET_RELANCE), null);
    assert.equal(cleDeProjet(relance("A", "", "CRM-DEAL-1"), PROJET_RELANCE), null);
  });

  test("on ne lit que les types connus, chaque fiche une seule fois", () => {
    const aLire = projetsALire(
      [...RELANCES, relance("T6", "CRM Deal", "CRM-DEAL-2026-00001"), relance("T7", "Contact", "C-1")],
      PROJET_RELANCE,
    );
    assert.deepEqual(
      [...aLire],
      [
        ["CRM Deal", ["CRM-DEAL-2026-00001", "CRM-DEAL-2026-00002"]],
        ["CRM Lead", ["CRM-LEAD-2026-00007"]],
      ],
    );
  });

  test("une affaire se nomme par son entreprise ; une piste par son entreprise, sinon par la personne", () => {
    const libelles = libellesDeProjets(
      [
        { type: "CRM Deal", fiches: [{ name: "CRM-DEAL-2026-00001", organization: "Sm Manche Numérique" }] },
        {
          type: "CRM Lead",
          fiches: [
            { name: "CRM-LEAD-2026-00007", organization: "", lead_name: "Jeanne Martin" },
            { name: "CRM-LEAD-2026-00008", organization: "Atelier Duval", lead_name: "Paul Duval" },
            { name: "CRM-LEAD-2026-00009", organization: "  ", lead_name: "" },
          ],
        },
      ],
      PROJET_RELANCE,
    );
    assert.equal(libelles.get("CRM Deal|CRM-DEAL-2026-00001"), "Sm Manche Numérique");
    assert.equal(libelles.get("CRM Lead|CRM-LEAD-2026-00007"), "Jeanne Martin");
    assert.equal(libelles.get("CRM Lead|CRM-LEAD-2026-00008"), "Atelier Duval");
    assert.equal(libelles.has("CRM Lead|CRM-LEAD-2026-00009"), false);
  });

  test("une fiche qu'on n'a pas pu lire garde son nom brut : le projet ne disparaît pas", () => {
    const libelles = new Map([["CRM Deal|CRM-DEAL-2026-00001", "Sm Manche Numérique"]]);
    assert.equal(libelleDeProjet(RELANCES[0], PROJET_RELANCE, libelles), "Sm Manche Numérique");
    assert.equal(libelleDeProjet(RELANCES[2], PROJET_RELANCE, libelles), "CRM-DEAL-2026-00002");
    assert.equal(libelleDeProjet(RELANCES[4], PROJET_RELANCE, libelles), null);
  });

  test("les projets de la liste : comptés, dans l'ordre alphabétique français, accents compris", () => {
    const libelles = new Map([
      ["CRM Deal|CRM-DEAL-2026-00001", "Sm Manche Numérique"],
      ["CRM Deal|CRM-DEAL-2026-00002", "CCI Région Normandie"],
      ["CRM Lead|CRM-LEAD-2026-00007", "École de Bayeux"],
    ]);
    assert.deepEqual(projetsPresents(RELANCES, PROJET_RELANCE, libelles), [
      { cle: "CRM Deal|CRM-DEAL-2026-00002", libelle: "CCI Région Normandie", nombre: 1 },
      { cle: "CRM Lead|CRM-LEAD-2026-00007", libelle: "École de Bayeux", nombre: 1 },
      { cle: "CRM Deal|CRM-DEAL-2026-00001", libelle: "Sm Manche Numérique", nombre: 2 },
    ]);
  });

  test("deux affaires de la même entreprise restent deux boutons qu'on distingue", () => {
    const libelles = new Map([
      ["CRM Deal|CRM-DEAL-2026-00001", "CCI Normandie"],
      ["CRM Deal|CRM-DEAL-2026-00002", "CCI Normandie"],
    ]);
    const projets = projetsPresents(RELANCES.slice(0, 3), PROJET_RELANCE, libelles);
    assert.deepEqual(
      projets.map((p) => p.libelle),
      ["CCI Normandie · CRM-DEAL-2026-00001", "CCI Normandie · CRM-DEAL-2026-00002"],
    );
  });
});

describe("l'importance d'une relance", () => {
  test("les trois niveaux sont ceux du champ « Priorité » de la relance, ni plus ni moins", () => {
    const ressource = RESSOURCES_CRM.find((r) => r.slug === "relances")!;
    const champ = ressource.champs.find((c) => c.nom === IMPORTANCE_RELANCE.champ)!;
    assert.deepEqual(
      IMPORTANCE_RELANCE.niveaux.map((n) => [n.valeur, n.libelle]).sort(),
      champ.choix!.map((c) => [c.valeur, c.libelle]).sort(),
    );
  });

  test("elle se trie de la plus haute à la plus basse, l'inconnue après la basse", () => {
    const rangs = ["High", "Medium", "Low", "", undefined, "Urgent"].map((v) => rangDImportance(v, IMPORTANCE_RELANCE));
    assert.deepEqual(rangs, [3, 2, 1, 0, 0, 0]);
  });

  test("trois couleurs distinctes, et aucune n'est le vert du « Fait »", () => {
    const teintes = IMPORTANCE_RELANCE.niveaux.map((n) => teinteDImportance(n));
    assert.equal(new Set(teintes).size, 3);
    assert.ok(!teintes.includes(teinteDe("vert")!));
    assert.equal(teinteDImportance(niveauDImportance("High", IMPORTANCE_RELANCE)!), teinteDe("rouge"));
    assert.equal(niveauDImportance("Urgent", IMPORTANCE_RELANCE), null);
  });
});

describe("l'écran des relances", () => {
  const relances = RESSOURCES_CRM.find((r) => r.slug === "relances")!;
  const liste = readFileSync(new URL("../src/components/erp/liste-view.tsx", import.meta.url), "utf8");
  const tableau = readFileSync(new URL("../src/components/erp/data-table.tsx", import.meta.url), "utf8");
  const kanban = readFileSync(new URL("../src/components/erp/kanban-view.tsx", import.meta.url), "utf8");
  const panneaux = readFileSync(new URL("../src/components/crm/panneaux.tsx", import.meta.url), "utf8");

  test("la ressource déclare son importance et son projet", () => {
    assert.equal(relances.importance, IMPORTANCE_RELANCE);
    assert.equal(relances.projet, PROJET_RELANCE);
  });

  test("la liste DEMANDE les champs du projet et de l'importance — sinon la colonne serait muette", () => {
    assert.match(liste, /ressource\.importance \? \[ressource\.importance\.champ\]/);
    assert.match(liste, /ressource\.projet \? \[ressource\.projet\.champType, ressource\.projet\.champNom\]/);
  });

  test("le tri d'une colonne suit sa valeur de tri quand elle en a une", () => {
    assert.match(tableau, /const cle = col\?\.sortValue \?\? col\?\.value;/);
    // Compté à rebours : le premier clic montre les « Haute » en tête.
    assert.match(liste, /sortValue: importance && c\.nom === importance\.champ \? \(doc\) => -rangDImportance/);
  });

  test("le point de couleur est au tableau et sur la fiche de l'affaire, pas seulement en liste", () => {
    assert.match(kanban, /<PointImportance valeur=\{carte\.importance\}/);
    assert.match(panneaux, /<PointImportance valeur=\{faite \? null : r\.priority\} importance=\{IMPORTANCE_RELANCE\} \/>/);
  });
});
