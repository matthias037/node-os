import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  verdictProposition,
  natureProposition,
  decrireProposition,
  type Proposition,
} from "@/lib/agents/proposition";

/**
 * Les propositions cliquables des copilotes.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ⚠️  `path` EST ÉCRIT PAR UN MODÈLE DE LANGAGE. Il partait autrefois dans
 *     `router.push` sans contrôle : une valeur `https://…` ou `javascript:…`
 *     sortait l'utilisateur du logiciel sur un simple clic. C'est la seule
 *     entrée de ce fichier qui touche à autre chose que la cohérence, et c'est
 *     celle qu'il faut empêcher de se rouvrir.
 *
 * ⚠️  LA NATURE DÉCIDE DU CHEMIN DE VALIDATION. Déplacer un devis, une facture,
 *     une écriture ou un congé vers la nature « execution » les ferait créer
 *     sans qu'on demande rien : ils portent des montants ou engagent une
 *     personne. Un test le fige.
 */

function proposition(p: Partial<Proposition>): Proposition {
  return { type: "Navigate", ...p } as Proposition;
}

describe("⚠️  un chemin écrit par un modèle", () => {
  test("une adresse absolue est refusée", () => {
    for (const chemin of [
      "https://exemple.fr/piege",
      "http://exemple.fr",
      "javascript:alert(1)",
      "//exemple.fr/deguise",
    ]) {
      const v = verdictProposition(proposition({ path: chemin }));
      assert.equal(v.ouvrable, false, `« ${chemin} » aurait dû être refusé`);
    }
  });

  test("un chemin relatif à la racine est la seule forme acceptée", () => {
    // Sans barre oblique initiale, ce n'est pas un chemin interne.
    assert.equal(verdictProposition(proposition({ path: "erp/clients" })).ouvrable, false);
  });

  test("un écran inventé est refusé, pas ouvert sur une 404", () => {
    // ⚠️  Mieux vaut un bouton grisé qu'un clic qui mène nulle part : dans le
    //     second cas, l'utilisateur conclut que le logiciel est cassé.
    const v = verdictProposition(proposition({ path: "/erp/devis-clients-imaginaires" }));
    assert.equal(v.ouvrable, false);
    if (!v.ouvrable) assert.ok(v.motif.length > 0, "un refus doit dire pourquoi");
  });
});

describe("les écrans retirés et le forfait", () => {
  /** Un écran qui existe réellement, pour éprouver les refus qui suivent. */
  const ECRAN = "/rh/conges";

  test("l'écran existe, donc il s'ouvre", () => {
    assert.equal(verdictProposition(proposition({ path: ECRAN })).ouvrable, true);
  });

  test("un écran retiré à cette personne est refusé", () => {
    // Le Dirigeant a pu le retirer, ou l'exploitant le masquer par réserve
    // réglementaire — c'est le cas des bulletins de paie.
    //
    // ⚠️  LA CLÉ EST « base/slug », PAS LE DOCTYPE. Écrire « Leave Application »
    //     ici ne retire rien, et le refus paraît fonctionner alors qu'il ne
    //     s'applique jamais. L'auteur de ce test s'y est trompé du premier coup.
    const v = verdictProposition(proposition({ path: ECRAN }), ["rh/conges"]);
    assert.equal(v.ouvrable, false);

    const inoffensif = verdictProposition(proposition({ path: ECRAN }), ["Leave Application"]);
    assert.equal(inoffensif.ouvrable, true, "un doctype n'est pas une clé d'écran");
  });

  test("⚠️  hors forfait, on ne propose pas", () => {
    // `ecransRetires` ne dit RIEN du forfait. Sans ce quatrième refus, un client
    // sans les Projets recevait des propositions vers /gantt — et, depuis que
    // l'assistant exécute, se serait vu créer une tâche dans un logiciel qu'il
    // ne peut pas ouvrir.
    const v = verdictProposition(proposition({ path: ECRAN }), [], ["erp"]);
    assert.equal(v.ouvrable, false, "le RH n'est pas dans les bases autorisées");

    const avec = verdictProposition(proposition({ path: ECRAN }), [], ["rh"]);
    assert.equal(avec.ouvrable, true);
  });

  test("sans liste de bases, on n'invente aucune restriction", () => {
    // Une liste vide veut dire « on ne sait pas », pas « rien n'est autorisé ».
    assert.equal(verdictProposition(proposition({ path: ECRAN }), [], []).ouvrable, true);
  });
});

describe("⚠️  la nature décide du chemin de validation", () => {
  test("seules les créations anodines s'exécutent : tâche, piste, entreprise", () => {
    // Trois créations sans montant, défaisables d'un clic. Une affaire, un devis
    // ou une facture restent des formulaires, et un type inventé ne s'exécute pas.
    for (const type of ["CreerTache", "CreerPiste", "CreerEntreprise"]) {
      assert.equal(natureProposition(proposition({ type })), "execution", type);
    }
    for (const type of ["CreerAffaire", "CreerDevis", "CreerFacture", "toString", "constructor"]) {
      assert.notEqual(natureProposition(proposition({ type })), "execution", type);
    }
  });

  test("un brouillon ouvre un FORMULAIRE, il ne crée rien", () => {
    // ⚠️  Ne JAMAIS déplacer devis, facture, écriture ou congé vers
    //     « execution » : ils portent un montant ou engagent une personne, et
    //     seraient alors créés sans qu'on demande rien.
    assert.equal(natureProposition(proposition({ type: "CreateDraft" })), "formulaire");
  });

  test("tout le reste est de la navigation", () => {
    assert.equal(natureProposition(proposition({ type: "Navigate" })), "navigation");
    assert.equal(natureProposition(proposition({ type: "TypeInconnu" })), "navigation");
  });
});

describe("ce que la carte montre", () => {
  test("⚠️  l'icône vient de la NATURE, jamais du modèle", () => {
    // Laisser le modèle choisir l'icône permettrait à une création de tâche de
    // se présenter comme une simple navigation.
    assert.equal(decrireProposition(proposition({ type: "CreerTache" })).icone, "tache");
    assert.equal(decrireProposition(proposition({ type: "CreateDraft" })).icone, "formulaire");
    assert.equal(decrireProposition(proposition({ type: "Navigate" })).icone, "navigation");
  });

  test("⚠️  le chemin technique n'est pas affiché", () => {
    // « /rh/conges » n'apprend rien à un dirigeant de PME, et occupe la place de
    // ce qu'il veut savoir : quel écran, avec quelles valeurs déjà remplies.
    const d = decrireProposition(proposition({ path: "/rh/conges", subject: "Poser un congé" }));
    const texte = [d.titre, ...d.details.map((x) => `${x.libelle} ${x.valeur}`)].join(" ");
    assert.ok(!texte.includes("/rh/conges"), "le chemin brut ne doit pas apparaître");
  });

  test("un titre est toujours produit", () => {
    // Une carte sans titre est un bouton muet.
    for (const p of [
      proposition({ type: "Navigate", path: "/rh/conges" }),
      proposition({ type: "CreerTache", subject: "Relancer Dupont" }),
      proposition({ type: "CreateDraft" }),
    ]) {
      assert.ok(decrireProposition(p).titre.trim().length > 0);
    }
  });
});
