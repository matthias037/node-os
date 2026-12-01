import { test, describe } from "node:test";
import assert from "node:assert/strict";

process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";

const { deciderEnregistrement, preuveDEssai, preuveValable } = await import("@/lib/connecteurs/preuve");

/**
 * La preuve qu'un essai vient d'être accepté.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Pour Teams, l'enregistrement d'un canal se fait en deux appels : l'essai, puis
 * la confirmation de la personne. Le second appel ne renvoie PAS de message : il
 * enregistre. S'il suffisait de l'appeler, n'importe quelle adresse pourrait être
 * enregistrée sans qu'aucun essai n'ait jamais eu lieu — et l'on reviendrait à
 * l'ancien écran, qui affichait « Branché » sur parole. Chaque cas ci-dessous
 * est une façon de présenter une preuve qu'on n'a pas méritée.
 */

const ESPACE = "11111111-1111-4111-8111-111111111111";
const AUTRE_ESPACE = "22222222-2222-4222-8222-222222222222";
const ADRESSE = "https://prod-12.francecentral.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=xyz";
const T0 = new Date("2026-10-06T10:00:00.000Z");
const plusTard = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

describe("la preuve d'essai", () => {
  test("elle vaut pour le même espace et la même adresse, pendant un quart d'heure", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    assert.equal(preuveValable(ESPACE, ADRESSE, preuve, T0), true);
    assert.equal(preuveValable(ESPACE, ADRESSE, preuve, plusTard(14)), true);
  });

  test("⚠️  passé le quart d'heure, il faut renvoyer l'essai", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    assert.equal(preuveValable(ESPACE, ADRESSE, preuve, plusTard(15.01)), false);
    assert.equal(preuveValable(ESPACE, ADRESSE, preuve, plusTard(600)), false);
  });

  test("⚠️  elle ne vaut ni pour une autre adresse, ni pour un autre espace", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    assert.equal(preuveValable(ESPACE, `${ADRESSE}0`, preuve, T0), false, "essayer une adresse puis en enregistrer une autre");
    assert.equal(preuveValable(AUTRE_ESPACE, ADRESSE, preuve, T0), false, "la preuve d'un autre client");
    assert.equal(preuveValable(ESPACE, "rallumer:abc", preuve, T0), false, "une preuve de création ne rallume pas un canal");
  });

  test("⚠️  on ne repousse pas l'échéance à la main : elle est scellée avec le reste", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    const [echeance, sceau] = preuve.split(".");
    const repoussee = `${(Number.parseInt(echeance, 36) + 3_600_000).toString(36)}.${sceau}`;
    assert.equal(preuveValable(ESPACE, ADRESSE, repoussee, plusTard(30)), false);
    // Une échéance lointaine est refusée avant même de regarder le sceau.
    assert.equal(preuveValable(ESPACE, ADRESSE, `${(T0.getTime() + 86_400_000).toString(36)}.${sceau}`, T0), false);
  });

  test("un sceau abîmé, une forme inattendue, rien du tout", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    const abimee = preuve.slice(0, -1) + (preuve.endsWith("A") ? "B" : "A");
    assert.equal(preuveValable(ESPACE, ADRESSE, abimee, T0), false);
    for (const autre of [undefined, null, 42, {}, [], "", ".", "abc", `${"z".repeat(90)}.x`, preuve.replace(".", "")]) {
      assert.equal(preuveValable(ESPACE, ADRESSE, autre, T0), false, String(autre));
    }
  });

  test("⚠️  elle dépend de la clé du serveur : sans clé de la bonne taille, rien n'est signé", () => {
    const preuve = preuveDEssai(ESPACE, ADRESSE, T0);
    process.env.LAUNCHER_ENCRYPTION_KEY = "ffffffffffffffffffffffffffffffff";
    try {
      assert.equal(preuveValable(ESPACE, ADRESSE, preuve, T0), false, "signée avec une autre clé");
      process.env.LAUNCHER_ENCRYPTION_KEY = "trop-courte";
      assert.throws(() => preuveDEssai(ESPACE, ADRESSE, T0), /32 octets/);
    } finally {
      process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
    }
  });

  test("deux essais à des instants différents donnent deux preuves différentes", () => {
    assert.notEqual(preuveDEssai(ESPACE, ADRESSE, T0), preuveDEssai(ESPACE, ADRESSE, plusTard(1)));
  });
});

describe("ce qu'une demande d'enregistrement doit faire", () => {
  const jamais = () => {
    throw new Error("la preuve ne devait même pas être regardée");
  };

  test("Slack, Discord, une automatisation : toujours un essai, puis l'enregistrement s'il est reçu", () => {
    assert.deepEqual(deciderEnregistrement({ confirmation: false, preuve: undefined, valable: jamais }), { geste: "essayer", puis: "enregistrer" });
  });

  test("⚠️  une preuve présentée pour un service qui n'en demande pas est IGNORÉE : l'essai part quand même", () => {
    // Sans cela, une preuve obtenue ailleurs ferait enregistrer une adresse Slack où rien n'est jamais parti.
    assert.deepEqual(deciderEnregistrement({ confirmation: false, preuve: "une.preuve", valable: () => true }), {
      geste: "essayer",
      puis: "enregistrer",
    });
  });

  test("Teams, premier temps : l'essai part, et RIEN n'est enregistré avant la réponse de la personne", () => {
    assert.deepEqual(deciderEnregistrement({ confirmation: true, preuve: undefined, valable: jamais }), { geste: "essayer", puis: "demander" });
  });

  test("Teams, second temps : enregistré si la preuve vaut, refusé sinon — jamais un nouvel essai en silence", () => {
    assert.deepEqual(deciderEnregistrement({ confirmation: true, preuve: "p", valable: () => true }), { geste: "enregistrer" });
    assert.deepEqual(deciderEnregistrement({ confirmation: true, preuve: "p", valable: () => false }), { geste: "refuser" });
    // Une preuve vide ou nulle est une preuve présentée — et refusée — pas une absence de preuve.
    assert.deepEqual(deciderEnregistrement({ confirmation: true, preuve: null, valable: () => false }), { geste: "refuser" });
    assert.deepEqual(deciderEnregistrement({ confirmation: true, preuve: "", valable: () => false }), { geste: "refuser" });
  });

  test("les deux routes passent par cette décision — aucune n'enregistre sur un autre chemin", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const racine = path.resolve(import.meta.dirname, "..");
    for (const fichier of ["src/app/api/connecteurs/canaux/route.ts", "src/app/api/connecteurs/canaux/[id]/route.ts"]) {
      const source = readFileSync(path.join(racine, fichier), "utf8");
      assert.match(source, /const decision = deciderEnregistrement\(\{/, fichier);
      assert.match(source, /if \(decision\.puis === "demander"\) \{/, fichier);
      assert.equal(/corps\.preuve !== undefined/.test(source), false, `${fichier} : une décision refaite à la main`);
    }
  });
});
