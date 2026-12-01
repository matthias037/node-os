import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { horodatageFrappe, instantFrappe, heureCourte } from "@/lib/pointage/horloge";

/**
 * L'heure murale des sites Frappe.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE FICHIER EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le défaut qu'il fige a été trouvé EN PRODUCTION, devant une vraie borne, et
 * il ne se voyait nulle part : la borne répondait « c'était déjà fait il y a
 * moins de deux minutes » à tous les pointages suivant le premier de la
 * journée. Personne n'aurait jamais pu enregistrer un départ.
 *
 * La cause : un horodatage de site relu par `new Date(...)`, donc interprété
 * dans le fuseau du processus — UTC — et placé deux heures dans le futur. Un
 * écart négatif est toujours « inférieur à deux minutes ».
 *
 * ⚠️  CES TESTS TOURNENT EN UTC, comme les conteneurs. Les lancer sur une
 *     machine réglée sur Paris masquerait exactement ce qu'ils vérifient : on
 *     force donc le fuseau du processus (voir plus bas), au lieu de faire
 *     confiance à celui de qui exécute.
 */

// ⚠️  Avant tout appel. `Intl` fige le fuseau du processus à la première
//     utilisation, et le changer après ne servirait plus à rien.
process.env.TZ = "UTC";

describe("l'aller : ce qu'on écrit dans Frappe", () => {
  test("rend l'heure MURALE de Paris, pas l'UTC", () => {
    // 5 septembre 2026, 09:40:53 UTC — donc 11:40:53 à Paris (été, +2).
    const t = new Date(Date.UTC(2026, 8, 5, 9, 40, 53));
    assert.equal(horodatageFrappe(t), "2026-09-05 11:40:53");
  });

  test("suit le passage à l'heure d'hiver", () => {
    // 5 décembre : Paris est à +1.
    const t = new Date(Date.UTC(2026, 11, 5, 9, 40, 53));
    assert.equal(horodatageFrappe(t), "2026-12-05 10:40:53");
  });

  test("le format est celui que Frappe attend, à la seconde près", () => {
    assert.match(horodatageFrappe(new Date()), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe("le retour : ce qu'on relit de Frappe", () => {
  test("relit l'heure d'été comme +2, et non comme UTC", () => {
    assert.equal(instantFrappe("2026-09-05 11:40:53"), Date.UTC(2026, 8, 5, 9, 40, 53));
  });

  test("relit l'heure d'hiver comme +1", () => {
    assert.equal(instantFrappe("2026-12-05 10:40:53"), Date.UTC(2026, 11, 5, 9, 40, 53));
  });

  test("aller puis retour retombe sur l'instant de départ", () => {
    for (const t of [
      Date.UTC(2026, 0, 15, 8, 3, 7), // janvier, +1
      Date.UTC(2026, 6, 15, 8, 3, 7), // juillet, +2
      Date.UTC(2026, 8, 5, 21, 59, 59),
    ]) {
      assert.equal(instantFrappe(horodatageFrappe(new Date(t))), t);
    }
  });

  test("le lendemain du passage à l'heure d'été est relu à +2", () => {
    // Le changement a lieu le dernier dimanche de mars (29 mars 2026).
    assert.equal(instantFrappe("2026-03-30 09:00:00"), Date.UTC(2026, 2, 30, 7, 0, 0));
    // ⚠️  Et la veille encore à +1 : c'est le décalage DE LA DATE LUE qui compte,
    //     pas celui d'aujourd'hui.
    assert.equal(instantFrappe("2026-03-28 09:00:00"), Date.UTC(2026, 2, 28, 8, 0, 0));
  });

  test("juste après le saut de 2 h à 3 h, l'heure lue est bien à +2", () => {
    // C'est le cas que la seconde passe de calcul du décalage existe pour
    // rattraper : supposée en UTC, cette heure tombe avant le changement.
    assert.equal(instantFrappe("2026-03-29 03:30:00"), Date.UTC(2026, 2, 29, 1, 30, 0));
  });

  test("un horodatage illisible ne devient pas un instant crédible", () => {
    // ⚠️  NaN, et non zéro. Zéro serait le 1er janvier 1970 : un écart de
    //     cinquante ans, donc « pas un doublon », donc un pointage accepté sur
    //     une donnée qu'on n'a pas su lire.
    assert.ok(Number.isNaN(instantFrappe("jamais")));
    assert.ok(Number.isNaN(instantFrappe("")));
  });

  test("une date sans heure est lue à minuit", () => {
    assert.equal(instantFrappe("2026-09-05"), Date.UTC(2026, 8, 4, 22, 0, 0));
  });
});

describe("la fenêtre de doublon, telle que la borne la calcule", () => {
  /**
   * ⚠️  LE TEST QUI AURAIT ÉVITÉ LA PANNE. Il ne vérifie pas une fonction : il
   *     rejoue le calcul de `pointer()` — « ce pointage date-t-il de moins de
   *     deux minutes ? » — sur un horodatage venu du site.
   */
  const FENETRE = 2 * 60_000;
  const maintenant = Date.UTC(2026, 8, 5, 9, 45, 0); // 11:45 à Paris

  test("un pointage de la même minute est un doublon", () => {
    assert.ok(maintenant - instantFrappe("2026-09-05 11:44:30") < FENETRE);
  });

  test("un pointage d'il y a cinq minutes n'en est pas un", () => {
    const ecart = maintenant - instantFrappe("2026-09-05 11:40:00");
    assert.ok(ecart > 0, "l'écart doit être POSITIF : un pointage passé n'est pas dans le futur");
    assert.ok(ecart >= FENETRE);
  });

  test("la lecture naïve, elle, voyait tout comme un doublon", () => {
    // La preuve du défaut, gardée : `new Date(...)` place l'heure murale deux
    // heures en avant, donc l'écart est négatif, donc toujours « récent ».
    const naif = maintenant - new Date("2026-09-05T11:40:00").getTime();
    assert.ok(naif < 0);
    assert.ok(naif < FENETRE, "c'est ainsi qu'aucun départ ne pouvait être enregistré");
  });
});

describe("l'heure affichée sur la borne", () => {
  test("garde les heures et les minutes, sans les secondes", () => {
    assert.equal(heureCourte("2026-09-05 11:40:53"), "11:40");
  });

  test("ne rend rien plutôt qu'une heure inventée", () => {
    assert.equal(heureCourte("2026-09-05"), "");
  });
});
