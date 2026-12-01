import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  analyserCron,
  prochaineOccurrence,
  cronEnFrancais,
  decomposerCron,
  fuseauValide,
  RECURRENCES_SIMPLES,
  CronInvalideError,
} from "@/lib/autopilot/recurrence";

/**
 * La récurrence d'Autopilot.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE FICHIER EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un défaut réel, trouvé par un essai manuel : le joker en jour de semaine
 * rendait 0 à 7, soit HUIT valeurs. Ramener 7 à 0 en laissait huit, avec deux
 * zéros — la liste n'était donc jamais reconnue comme « tous les jours ».
 * `prochaineOccurrence` basculait alors sur la règle du OU, et
 * « le 1er de chaque mois » se déclenchait TOUS LES JOURS.
 *
 * Rien ne l'aurait signalé : pas d'erreur, pas de type faux, une automatisation
 * qui « fonctionne » trop souvent. Le client l'aurait découvert en recevant
 * trente messages au lieu d'un.
 *
 * ⚠️  Le test qui compte est « le 1er du mois ne se déclenche pas le 2 ». Il
 *     paraît trivial ; c'est exactement celui qui manquait.
 */

const PARIS = "Europe/Paris";

/** Une date murale de Paris, exprimée en UTC. Rend la lecture des cas possible. */
function paris(texte: string): Date {
  return new Date(texte);
}

/**
 * L'heure murale de Paris, en « AAAA-MM-JJ HH:MM ».
 *
 * ⚠️  Locale `sv-SE`, et non `fr-CA` : celle-ci écrit « 08 h 00 », ce qui a fait
 *     échouer trois assertions avant qu'on ne s'en aperçoive. Un test doit
 *     comparer ce qu'il croit comparer.
 */
function murale(d: Date): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: PARIS,
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

describe("analyserCron", () => {
  test("le joker en jour de semaine rend SEPT valeurs, pas huit", () => {
    const c = analyserCron("0 8 * * *");
    // ⚠️  Le cœur du défaut. Cron accepte 0 ET 7 pour dimanche ; sans
    //     déduplication la liste en compte huit, et « tous les jours » n'est
    //     plus reconnu.
    assert.equal(c.joursSemaine.length, 7);
    assert.deepEqual(c.joursSemaine, [0, 1, 2, 3, 4, 5, 6]);
  });

  test("7 et 0 désignent le même dimanche", () => {
    assert.deepEqual(analyserCron("0 8 * * 7").joursSemaine, [0]);
    assert.deepEqual(analyserCron("0 8 * * 0").joursSemaine, [0]);
    assert.deepEqual(analyserCron("0 8 * * 0,7").joursSemaine, [0]);
  });

  test("intervalles, listes et pas", () => {
    assert.deepEqual(analyserCron("0 8 * * 1-5").joursSemaine, [1, 2, 3, 4, 5]);
    assert.deepEqual(analyserCron("0,30 8 * * *").minutes, [0, 30]);
    assert.deepEqual(analyserCron("0 8-10 * * *").heures, [8, 9, 10]);
    assert.equal(analyserCron("0 0/6 * * *").heures.length, 4);
  });

  test("refuse ce qui n'est pas une récurrence", () => {
    for (const mauvais of ["", "0 8 * *", "0 8 * * * *", "60 8 * * *", "0 24 * * *", "a b c d e"]) {
      assert.throws(() => analyserCron(mauvais), CronInvalideError, `« ${mauvais} » aurait dû être refusé`);
    }
  });
});

describe("prochaineOccurrence", () => {
  test("« le 1er du mois à 7 h » ne se déclenche PAS le lendemain", () => {
    const cron = analyserCron("0 7 1 * *");
    // Le 1er septembre à 8 h, heure de Paris : l'occurrence du jour est passée.
    const suivante = prochaineOccurrence(cron, PARIS, paris("2026-09-01T06:00:00Z"));
    assert.ok(suivante, "une occurrence était attendue");

    // ⚠️  LE TEST QUI MANQUAIT. Avec huit jours de semaine, la règle du OU
    //     s'appliquait et rendait le 2 septembre.
    assert.equal(murale(suivante!), "2026-10-01 07:00");
  });

  test("« tous les jours à 8 h » rend bien le lendemain", () => {
    const cron = analyserCron("0 8 * * *");
    const suivante = prochaineOccurrence(cron, PARIS, paris("2026-09-01T06:30:00Z"));
    assert.equal(murale(suivante!), "2026-09-02 08:00");
  });

  test("« du lundi au vendredi » saute le week-end", () => {
    const cron = analyserCron("0 8 * * 1-5");
    // Vendredi 4 septembre 2026, 9 h à Paris : la prochaine est lundi.
    const suivante = prochaineOccurrence(cron, PARIS, paris("2026-09-04T07:00:00Z"));
    assert.equal(murale(suivante!), "2026-09-07 08:00");
  });

  test("⚠️  l'heure MURALE tient au changement d'heure", () => {
    const cron = analyserCron("0 8 * * *");
    // Le passage à l'heure d'hiver 2026 a lieu le 25 octobre. Avant, Paris est à
    // UTC+2 ; après, à UTC+1. « 8 h » doit rester 8 h des deux côtés — un calcul
    // en UTC décalerait l'automatisation d'une heure deux fois par an.
    const avant = prochaineOccurrence(cron, PARIS, paris("2026-10-24T12:00:00Z"))!;
    const apres = prochaineOccurrence(cron, PARIS, paris("2026-10-26T12:00:00Z"))!;

    assert.equal(avant.toISOString(), "2026-10-25T07:00:00.000Z", "avant le changement : 8 h = 07:00 UTC");
    assert.equal(apres.toISOString(), "2026-10-27T07:00:00.000Z", "après : 8 h = 07:00 UTC également");

    const heureMurale = (d: Date) =>
      new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, timeStyle: "short" }).format(d);
    assert.equal(heureMurale(avant), heureMurale(apres));
  });

  test("une date impossible ne boucle pas indéfiniment", () => {
    // Le 30 février n'existe pas : la fonction doit rendre `null` après avoir
    // parcouru deux ans, pas tourner sans fin.
    const cron = analyserCron("0 8 30 2 *");
    assert.equal(prochaineOccurrence(cron, PARIS, paris("2026-01-01T00:00:00Z")), null);
  });

  test("⚠️  l'horizon couvre bien plus d'un an", () => {
    // Garde-fou : le plafond de recherche est exprimé EN TEMPS (deux ans).
    // Le réduire par mégarde ferait rendre `null` sur une récurrence annuelle
    // parfaitement valide — et `creerTache` la refuserait avec « ne correspond à
    // aucune date des deux prochaines années ».
    const cron = analyserCron("0 8 1 1 *"); // le 1er janvier
    const suivante = prochaineOccurrence(cron, PARIS, paris("2026-01-02T00:00:00Z"));
    assert.equal(murale(suivante!), "2027-01-01 08:00");
  });

  test("jamais deux fois dans la même minute", () => {
    const cron = analyserCron("0 8 * * *");
    const depuis = paris("2026-09-01T06:00:00Z"); // 8 h pile à Paris
    const suivante = prochaineOccurrence(cron, PARIS, depuis)!;
    assert.ok(suivante.getTime() > depuis.getTime(), "l'occurrence en cours ne doit pas se rejouer");
  });
});

describe("cronEnFrancais", () => {
  test("dit toujours quelque chose, même sur une expression exotique", () => {
    // ⚠️  Un écran qui n'affiche rien à côté d'une automatisation active est
    //     pire qu'une phrase maladroite.
    for (const c of ["0 8 * * *", "0 8 * * 1-5", "0 8 1 * *", "*/17 3 * * 2", "pas un cron"]) {
      const phrase = cronEnFrancais(c);
      assert.ok(phrase.length > 0, `« ${c} » n'a produit aucune phrase`);
    }
  });

  test("les cas courants sont lisibles", () => {
    assert.match(cronEnFrancais("0 8 * * *"), /jours/i);
    assert.match(cronEnFrancais("0 8 * * 1-5"), /lundi|vendredi/i);
  });
});

describe("fuseauValide", () => {
  test("accepte les fuseaux réels, refuse le reste", () => {
    assert.equal(fuseauValide("Europe/Paris"), true);
    assert.equal(fuseauValide("America/Martinique"), true);
    assert.equal(fuseauValide("Europe/Pariss"), false);
    assert.equal(fuseauValide(""), false);
  });
});

describe("decomposerCron", () => {
  /**
   * ⚠️  LE TEST QUI COMPTE EST L'ALLER-RETOUR. L'écran de modification
   *     pré-remplit ses listes avec ce que rend `decomposerCron` ; si la
   *     recomposition ne redonne pas le cron d'origine, ouvrir un formulaire
   *     pour corriger une faute de frappe DÉPLACE l'heure de l'automatisation.
   *     Rien ne le signalerait : la tâche continuerait de tourner, ailleurs.
   */
  test("l'aller-retour rend exactement le cron d'origine", () => {
    const cas = ["30 8 * * *", "0 7 * * 1-5", "15 18 * * 4", "0 9 12 * *", "5 0 * * 0"];
    for (const origine of cas) {
      const d = decomposerCron(origine);
      assert.ok(d, `« ${origine} » aurait dû être reconnu`);
      const [h, m] = d.heure.split(":").map(Number);
      const modele = RECURRENCES_SIMPLES.find((r) => r.cle === d.cle);
      assert.ok(modele, `récurrence « ${d.cle} » absente du catalogue`);
      const refait =
        d.cle === "hebdomadaire"
          ? modele.cron(h, m, d.jourSemaine)
          : d.cle === "mensuel"
            ? modele.cron(h, m, d.jourMois)
            : modele.cron(h, m);
      // `1-5` et `1,2,3,4,5` désignent les mêmes jours : on compare le SENS.
      assert.deepEqual(
        analyserCron(refait),
        analyserCron(origine),
        `« ${origine} » est revenu en « ${refait} »`,
      );
    }
  });

  test("les cas courants tombent sur la bonne case", () => {
    assert.equal(decomposerCron("30 8 * * *")?.cle, "quotidien");
    assert.equal(decomposerCron("0 7 * * 1-5")?.cle, "jours_ouvres");
    assert.equal(decomposerCron("0 7 * * 1,2,3,4,5")?.cle, "jours_ouvres");
    assert.equal(decomposerCron("15 18 * * 4")?.cle, "hebdomadaire");
    assert.equal(decomposerCron("15 18 * * 4")?.jourSemaine, 4);
    assert.equal(decomposerCron("0 9 12 * *")?.cle, "mensuel");
    assert.equal(decomposerCron("0 9 12 * *")?.jourMois, 12);
  });

  test("l'heure est rendue telle que l'attend un champ « time »", () => {
    assert.equal(decomposerCron("5 7 * * *")?.heure, "07:05");
    assert.equal(decomposerCron("0 0 * * *")?.heure, "00:00");
  });

  test("dimanche écrit 7 revient sur 0, comme dans le reste du module", () => {
    assert.equal(decomposerCron("0 8 * * 7")?.jourSemaine, 0);
  });

  /**
   * ⚠️  Le refus est la fonctionnalité. Approcher ferait accepter d'un bouton
   *     un horaire que personne n'a choisi.
   */
  test("refuse ce que les quatre listes ne savent pas montrer", () => {
    for (const c of [
      "0 */4 * * *", // toutes les 4 heures
      "*/15 * * * *", // toutes les 15 minutes
      "0 8 31 * *", // le 31 : la liste s'arrête au 28
      "0 8 1,15 * *", // deux jours dans le mois
      "0 8 * * 1,3", // deux jours dans la semaine
      "0 8 1 6 *", // un seul mois
      "0 8 1 * 1", // jour du mois ET jour de semaine
      "pas un cron",
      "",
    ]) {
      assert.equal(decomposerCron(c), null, `« ${c} » aurait dû être refusé`);
    }
  });
});
