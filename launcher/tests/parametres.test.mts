import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  validerParametres,
  ParametresInvalidesError,
  type ActionHandler,
} from "@/lib/autopilot/registre";

/**
 * La validation des paramètres d'une automatisation.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CETTE VALIDATION MÉRITE DES TESTS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Elle s'exécute à la CRÉATION, devant la personne qui saisit. Ce qui passe ici
 * ne sera plus jamais revérifié : une tâche mal formée échouerait chaque nuit
 * pendant des semaines, et le client ne le découvrirait qu'en ouvrant
 * l'historique — s'il l'ouvre.
 *
 * ⚠️  ET ELLE EST LA SEULE BARRIÈRE POUR UN APPEL DIRECT. L'écran compose des
 *     valeurs propres ; l'API, elle, accepte ce qu'on lui envoie.
 */

/** Un handler minimal, pour n'éprouver que la validation. */
function handler(parametres: ActionHandler["parametres"]): ActionHandler {
  return {
    cle: "essai",
    libelle: "Essai",
    description: "",
    featureRequise: "autopilot",
    coutCredits: 1,
    parametres,
    executer: async () => ({ resume: "" }),
  };
}

describe("les champs obligatoires", () => {
  const h = handler([
    { cle: "objet", libelle: "Objet", type: "texte", requis: true },
    { cle: "note", libelle: "Note", type: "texte", requis: false },
  ]);

  test("un champ requis manquant est refusé, avec son libellé", () => {
    assert.throws(
      () => validerParametres(h, {}),
      (e: unknown) => e instanceof ParametresInvalidesError && /Objet/.test((e as Error).message),
    );
  });

  test("une chaîne de blancs vaut un champ vide", () => {
    // ⚠️  « " " » n'est pas une valeur : sans ce contrôle, une automatisation
    //     partirait avec un objet vide et personne ne saurait pourquoi.
    assert.throws(() => validerParametres(h, { objet: "   " }), ParametresInvalidesError);
  });

  test("un champ facultatif absent ne bloque rien, et n'est pas inventé", () => {
    const propres = validerParametres(h, { objet: "Point d'équipe" });
    assert.equal(propres.objet, "Point d'équipe");
    assert.ok(!("note" in propres), "un champ vide ne doit pas apparaître avec une valeur vide");
  });

  test("ce qui n'est pas déclaré est ÉCARTÉ", () => {
    // ⚠️  Le contrat est la liste de champs du handler. Recopier ce que
    //     l'appelant envoie laisserait un client poser des paramètres que
    //     l'action ne connaît pas — et qu'une version ultérieure interpréterait.
    const propres = validerParametres(h, { objet: "ok", clandestin: "x" });
    assert.ok(!("clandestin" in propres));
  });
});

describe("les destinataires", () => {
  const h = handler([{ cle: "destinataires", libelle: "Destinataires", type: "destinataires", requis: true }]);

  test("découpe, met en minuscules et dédoublonne", () => {
    const propres = validerParametres(h, { destinataires: "A@Test.fr, b@test.fr; a@test.fr" });
    assert.deepEqual(propres.destinataires, ["a@test.fr", "b@test.fr"]);
  });

  test("refuse une adresse qui n'en est pas une, en la nommant", () => {
    assert.throws(
      () => validerParametres(h, { destinataires: "a@test.fr, pas-une-adresse" }),
      (e: unknown) => e instanceof ParametresInvalidesError && /pas-une-adresse/.test((e as Error).message),
    );
  });

  test("⚠️  dix au maximum : une automatisation n'est pas une liste de diffusion", () => {
    // Un envoi nocturne vers cent adresses ferait classer le domaine en
    // indésirable, et personne ne s'en apercevrait avant la mise en liste noire.
    const onze = Array.from({ length: 11 }, (_, i) => `p${i}@test.fr`).join(",");
    assert.throws(() => validerParametres(h, { destinataires: onze }), ParametresInvalidesError);

    const dix = Array.from({ length: 10 }, (_, i) => `p${i}@test.fr`).join(",");
    assert.equal((validerParametres(h, { destinataires: dix }).destinataires as string[]).length, 10);
  });

  test("accepte aussi un tableau déjà découpé", () => {
    const propres = validerParametres(h, { destinataires: ["a@test.fr"] });
    assert.deepEqual(propres.destinataires, ["a@test.fr"]);
  });
});

describe("les nombres", () => {
  const h = handler([
    { cle: "jours", libelle: "Retard", type: "nombre", requis: true, min: 1, max: 365 },
  ]);

  test("rend un NOMBRE, pas une chaîne", () => {
    // Le champ de l'écran envoie du texte : si la validation le laissait tel
    // quel, `jours` vaudrait "30" et toute comparaison serait faussée.
    const propres = validerParametres(h, { jours: "30" });
    assert.equal(propres.jours, 30);
    assert.equal(typeof propres.jours, "number");
  });

  test("refuse ce qui n'est pas un nombre", () => {
    assert.throws(() => validerParametres(h, { jours: "trente" }), ParametresInvalidesError);
  });

  test("⚠️  fait respecter les bornes, même sur un appel direct", () => {
    // Le contrôle ne peut pas vivre seulement dans l'`<input type="number">` :
    // une valeur aberrante ne se découvrirait qu'à la première exécution
    // nocturne, sous forme d'échec inexpliqué.
    assert.throws(() => validerParametres(h, { jours: "0" }), ParametresInvalidesError);
    assert.throws(() => validerParametres(h, { jours: "400" }), ParametresInvalidesError);
    assert.equal(validerParametres(h, { jours: "365" }).jours, 365);
    assert.equal(validerParametres(h, { jours: "1" }).jours, 1);
  });
});

describe("les textes", () => {
  test("sont bornés en longueur", () => {
    const h = handler([
      { cle: "court", libelle: "Court", type: "texte", requis: true },
      { cle: "long", libelle: "Long", type: "texte_long", requis: true },
    ]);
    const propres = validerParametres(h, {
      court: "x".repeat(500),
      long: "y".repeat(9000),
    });
    // Sans plafond, un appel direct remplirait la base du client avec le texte
    // de son choix.
    assert.equal((propres.court as string).length, 200);
    assert.equal((propres.long as string).length, 4000);
  });
});
