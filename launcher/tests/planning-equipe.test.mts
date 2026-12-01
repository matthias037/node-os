import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  alertesDuPlanning,
  copierCreneaux,
  creneauEnElement,
  dureeTravaillee,
  enHeures,
  joursDeLaRepetition,
  minutesPointees,
  repetitionValide,
  saisieCreneau,
  type Creneau,
} from "@/lib/planning/creneaux";
import { lireAgenda, type Lire } from "@/lib/agenda/lecture";

/**
 * « Les emplois du temps sont en lien avec les employés ? … fais ce qui manque,
 *  il doit être le plus performant possible » — le propriétaire, 18/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. ⚠️  LA SAISIE ARRIVE DU NAVIGATEUR : un champ faux fait tout refuser.
 *   2. ⚠️  UNE RÉPÉTITION EST BORNÉE (trois mois, 120 créneaux) et le jour cliqué
 *      est toujours dedans.
 *   3. ⚠️  LES ALERTES DISENT CE QUI CLOCHE : chevauchement, congé, repos de
 *      moins de 11 h — sans rien refuser.
 *   4. ⚠️  UNE ARRIVÉE SANS DÉPART NE COMPTE RIEN : un chiffre faux est pire qu'un
 *      chiffre absent.
 *   5. ⚠️  COPIER UNE SEMAINE NE PLANIFIE PAS UN SALARIÉ EN CONGÉ.
 *   6. ⚠️  L'AGENDA DU SALARIÉ ne reçoit que SES créneaux, sans la note du
 *      Dirigeant ; et aucune fiche, aucun créneau — jamais une lecture sans filtre.
 *   7. Le code tient ce que la page de confidentialité et la purge promettent.
 */

const SAISIE = {
  salarie: "HR-EMP-00003",
  salarieNom: "Pierre Martin",
  jour: "2026-10-20",
  debut: "08:00",
  fin: "17:00",
  pauseMinutes: 60,
  genre: "chantier",
  titre: "  Pose   des menuiseries ",
  lieu: "12 rue des Lilas, Bayeux",
  note: "Prendre la nacelle",
  lienType: "affaire",
  lienRef: "CRM-DEAL-2026-00012",
  lienLibelle: "Dupont SARL",
};

const creneau = (o: Partial<Creneau> & { id: string }): Creneau => ({
  salarie: "HR-EMP-00003",
  salarieNom: "Pierre Martin",
  jour: "2026-10-20",
  debut: "08:00",
  fin: "17:00",
  pauseMinutes: 60,
  genre: "chantier",
  titre: "",
  lieu: "",
  note: "",
  lienType: null,
  lienRef: null,
  lienLibelle: "",
  serie: null,
  modifieLe: "2026-10-18T10:00:00.000Z",
  ...o,
});

describe("la saisie d'un créneau", () => {
  test("un créneau complet passe, nettoyé", () => {
    const s = saisieCreneau({ ...SAISIE, tenantId: "un-autre" })!;
    assert.equal(s.titre, "Pose des menuiseries");
    assert.equal(s.lienType, "affaire");
    assert.equal(dureeTravaillee(s), 8 * 60);
    assert.equal(enHeures(dureeTravaillee(s)), "8 h");
  });

  test("ce qui est refusé", () => {
    for (const faux of [
      { fin: "07:00" },
      { fin: "08:00" },
      { jour: "2026-02-30" },
      { debut: "8h" },
      { genre: "vacances" },
      { pauseMinutes: 600 },
      { pauseMinutes: 9 * 60 },
      { lienType: "facture" },
      { lienType: "affaire", lienRef: null },
      { lienType: null, lienRef: "CRM-DEAL-1" },
      { salarie: "" },
      { titre: "x".repeat(201) },
    ]) {
      assert.equal(saisieCreneau({ ...SAISIE, ...faux }), null, JSON.stringify(faux));
    }
  });

  test("sans lien, le libellé du lien est vidé", () => {
    assert.equal(saisieCreneau({ ...SAISIE, lienType: null, lienRef: null })?.lienLibelle, "");
  });
});

describe("répéter", () => {
  test("chaque jour ouvré jusqu'au vendredi : cinq créneaux", () => {
    const r = repetitionValide({ jours: [1, 2, 3, 4, 5], jusqua: "2026-10-23" });
    assert.deepEqual(joursDeLaRepetition("2026-10-19", r), ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"]);
  });

  test("chaque lundi pendant trois semaines ; le jour cliqué reste même s'il n'est pas coché", () => {
    const r = repetitionValide({ jours: [1], jusqua: "2026-11-02" });
    assert.deepEqual(joursDeLaRepetition("2026-10-21", r), ["2026-10-21", "2026-10-26", "2026-11-02"]);
  });

  test("au-delà de trois mois : refusé, pas tronqué", () => {
    const r = repetitionValide({ jours: [1, 2, 3, 4, 5], jusqua: "2027-03-01" });
    assert.equal(joursDeLaRepetition("2026-10-19", r), null);
  });

  test("une répétition mal formée ne passe pas", () => {
    assert.equal(repetitionValide({ jours: [], jusqua: "2026-10-23" }), null);
    assert.equal(repetitionValide({ jours: [9], jusqua: "2026-10-23" }), null);
    assert.equal(repetitionValide({ jours: [1], jusqua: "demain" }), null);
    assert.deepEqual(joursDeLaRepetition("2026-10-19", null), ["2026-10-19"]);
  });
});

describe("ce qui ne va pas", () => {
  test("deux créneaux qui se chevauchent, un congé, un repos trop court", () => {
    const alertes = alertesDuPlanning(
      [
        creneau({ id: "a", jour: "2026-10-20", debut: "08:00", fin: "12:00" }),
        creneau({ id: "b", jour: "2026-10-20", debut: "11:00", fin: "15:00" }),
        creneau({ id: "c", jour: "2026-10-20", debut: "16:00", fin: "23:00" }),
        creneau({ id: "d", jour: "2026-10-21", debut: "06:00", fin: "14:00" }),
        creneau({ id: "e", jour: "2026-10-23", debut: "08:00", fin: "12:00" }),
        creneau({ id: "f", salarie: "HR-EMP-00004", jour: "2026-10-20", debut: "09:00", fin: "10:00" }),
      ],
      [{ salarie: "HR-EMP-00003", du: "2026-10-23", au: "2026-10-23", demiJournee: false }],
    );
    assert.deepEqual(alertes.get("a"), [{ genre: "chevauchement", avec: "b" }]);
    assert.deepEqual(alertes.get("b"), [{ genre: "chevauchement", avec: "a" }]);
    assert.equal(alertes.get("c"), undefined);
    // 23 h → 6 h : sept heures de repos.
    assert.deepEqual(alertes.get("d"), [{ genre: "repos", heures: 7 }]);
    assert.deepEqual(alertes.get("e"), [{ genre: "conge" }]);
    // Un autre salarié à la même heure : rien.
    assert.equal(alertes.get("f"), undefined);
  });
});

describe("prévu et pointé", () => {
  test("arrivée, pause, retour, départ : les deux morceaux s'additionnent", () => {
    const m = minutesPointees([
      { salarie: "E1", heure: "2026-10-20 07:58:00", sens: "IN" },
      { salarie: "E1", heure: "2026-10-20 12:02:00", sens: "OUT" },
      { salarie: "E1", heure: "2026-10-20 13:00:00", sens: "IN" },
      { salarie: "E1", heure: "2026-10-20 17:00:00", sens: "OUT" },
    ]);
    assert.deepEqual(m.get("E1|2026-10-20"), { minutes: 4 * 60 + 4 + 4 * 60, incomplet: false });
  });

  test("⚠️  une arrivée sans départ : rien de compté, et le trou est signalé", () => {
    const m = minutesPointees([
      { salarie: "E1", heure: "2026-10-21 08:00:00", sens: "IN" },
      { salarie: "E2", heure: "2026-10-21 08:00:00", sens: null },
      { salarie: "E2", heure: "2026-10-21 16:30:00", sens: null },
    ]);
    assert.deepEqual(m.get("E1|2026-10-21"), { minutes: 0, incomplet: true });
    // Sans sens écrit : l'alternance.
    assert.deepEqual(m.get("E2|2026-10-21"), { minutes: 8 * 60 + 30, incomplet: false });
  });
});

describe("copier une semaine", () => {
  test("même jour, mêmes heures, sept jours plus loin ; un salarié en congé n'est pas replanifié", () => {
    const { creneaux, ecartes } = copierCreneaux(
      [creneau({ id: "a", jour: "2026-10-19" }), creneau({ id: "b", jour: "2026-10-20", salarie: "E9", serie: "s1" })],
      7,
      [{ salarie: "E9", du: "2026-10-26", au: "2026-10-30", demiJournee: false }],
    );
    assert.equal(ecartes, 1);
    assert.equal(creneaux.length, 1);
    assert.equal(creneaux[0].jour, "2026-10-26");
    assert.equal(creneaux[0].debut, "08:00");
    assert.equal("id" in creneaux[0], false);
    assert.equal("serie" in creneaux[0], false);
  });
});

describe("dans l'agenda du salarié", () => {
  const contexte = { domaine: "node-tech.node-os.fr", lienDe: (c: string) => `https://node-tech.node-os.fr${c}` };

  test("à l'heure de Paris, sans la note du Dirigeant", () => {
    const e = creneauEnElement(
      creneau({ id: "11111111-1111-1111-1111-111111111111", titre: "Pose", lieu: "Bayeux", note: "Il est lent", lienLibelle: "Dupont SARL", lienType: "affaire", lienRef: "D1" }),
      contexte,
    );
    assert.equal(e.jourEntier, false);
    if (!e.jourEntier) {
      // 20/10/2026 : heure d'été, Paris = UTC+2.
      assert.equal(e.debut.toISOString(), "2026-10-20T06:00:00.000Z");
      assert.equal(e.fin.toISOString(), "2026-10-20T15:00:00.000Z");
    }
    assert.equal(e.titre, "Pose");
    assert.equal(e.occupe, true);
    assert.match(e.detail!, /Lieu : Bayeux/);
    assert.match(e.detail!, /Pour : Dupont SARL/);
    assert.doesNotMatch(e.detail!, /lent/);
  });

  test("⚠️  « Mon planning » ne lit QUE les fiches de la personne ; sans fiche, rien", async () => {
    const appels: string[][] = [];
    const lireAvec = (fiches: string[]): Lire =>
      (async (doctype: string) => (doctype === "Employee" ? fiches.map((name) => ({ name })) : [])) as Lire;
    const planning = async (f: string[]) => {
      appels.push(f);
      return [creneauEnElement(creneau({ id: "22222222-2222-2222-2222-222222222222" }), contexte)];
    };
    const base = { courriel: "pierre@x.fr", sources: ["planning" as const], contexte, aujourdhui: "2026-10-18", planning };

    const avec = await lireAgenda({ ...base, lire: lireAvec(["HR-EMP-00003"]) });
    assert.deepEqual(appels, [["HR-EMP-00003"]]);
    assert.equal(avec.elements.length, 1);

    const sans = await lireAgenda({ ...base, lire: lireAvec([]) });
    assert.equal(appels.length, 1, "aucune fiche : la base n'est même pas interrogée");
    assert.equal(sans.elements.length, 0);
  });
});

describe("le code tient ce que les pages promettent", () => {
  const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
  const migration = lire("migrations/087_planning_equipe.up.sql");

  test("la table est cloisonnée par entreprise, et l'exploitation ne fait que compter", () => {
    assert.match(migration, /FORCE ROW LEVEL SECURITY/);
    assert.match(migration, /tenant_id = app_current_tenant\(\)/);
    assert.match(migration, /REVOKE ALL ON planning_creneaux FROM nodeos_admin/);
    assert.match(migration, /GRANT SELECT \(tenant_id, cree_le\) ON planning_creneaux TO nodeos_admin/);
  });

  test("les genres et les liens de la base sont ceux du code", async () => {
    const { GENRES_CRENEAU, TYPES_LIEN } = await import("@/lib/planning/creneaux");
    for (const g of GENRES_CRENEAU) assert.match(migration, new RegExp(`'${g}'`));
    for (const t of TYPES_LIEN) assert.match(migration, new RegExp(`'${t}'`));
  });

  test("treize mois : la purge et la page de confidentialité le disent tous les deux", () => {
    const purge = lire("../ops/purger-donnees-perimees.sh");
    assert.match(purge, /PLANNING_MOIS="\$\{PLANNING_MOIS:-13\}"/);
    assert.match(purge, /"planning_creneaux:jour < current_date - interval '\$PLANNING_MOIS months'/);
    const politique = lire("src/app/(legal)/politique-confidentialite/page.tsx");
    assert.match(politique, /13 mois après le jour du créneau/);
  });

  test("⚠️  seul le Dirigeant lit et écrit le planning de l'équipe ; « moi » ne rend que ses fiches, sans note", () => {
    for (const r of ["src/app/api/planning/route.ts", "src/app/api/planning/[id]/route.ts", "src/app/api/planning/copier/route.ts", "src/app/api/planning/documents/route.ts"]) {
      assert.match(lire(r), /gardeDirigeant\(\)/, r);
    }
    assert.match(lire("src/lib/planning/service.ts"), /if \(!garde\.session\.isManager\)/);
    const moi = lire("src/app/api/planning/moi/route.ts");
    assert.match(moi, /fichesDe\(await resolveTenantTarget\(session\.tenantId\), session\.frappeUser\)/);
    assert.match(moi, /note: ""/);
  });
});
