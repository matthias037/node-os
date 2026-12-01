import { test, describe, type TestContext } from "node:test";
import assert from "node:assert/strict";

import {
  apprendreLimites,
  choisirModele,
  delaiAvantLeMeilleur,
  noterDepart,
  ecarter,
  dureeEcartementMs,
  estimerJetons,
  etatDesModeles,
} from "@/lib/llm/regulateur";
import { candidats, niveauDe, modeleParId, modelesPropresAuNiveau, niveauFacture } from "@/config/modeles-ia";

/**
 * Le régulateur de modèles.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ⚠️  LA RÈGLE D'INTERVALLE. `ministral-14b` est limité à 0,50 requête par
 *     seconde. Compter « moins de 0,5 requête dans la dernière seconde » est
 *     TOUJOURS faux : le modèle serait écarté en permanence — parfaitement sain,
 *     jamais appelé, et rien pour l'expliquer. La bonne lecture est « au moins
 *     deux secondes depuis la dernière ».
 *
 *     C'est le genre de défaut qui ne casse rien : le produit répond, un peu
 *     moins bien, et personne ne sait pourquoi. Un test est le seul moyen de
 *     s'en apercevoir.
 *
 * ⚠️  ÉTAT PARTAGÉ. Le régulateur tient une ardoise par modèle, au niveau du
 *     module. Les cas de ce fichier s'exécutent donc DANS L'ORDRE et se
 *     transmettent cet état — c'est voulu, et c'est pour cela qu'ils ne sont pas
 *     réordonnables. Node lance chaque fichier dans son propre processus : rien
 *     ne fuit vers les autres.
 *
 * ⚠️  `demarrer()` AVANCE L'HORLOGE avant toute assertion, et ce n'est pas une
 *     coquetterie. `mock.timers` fait partir `Date.now()` de ZÉRO ; or l'ardoise
 *     d'un modèle jamais appelé porte `derniere = 0`. À l'instant zéro,
 *     `maintenant - derniere` vaut donc 0 — inférieur à tout intervalle — et
 *     TOUS les modèles paraissent « appelés à l'instant ». Le plan retombe alors
 *     sur la liste complète et les assertions mesurent le contraire de ce
 *     qu'elles croient.
 *
 *     C'est un artefact de l'horloge simulée, pas un défaut du régulateur : en
 *     production `Date.now()` vaut ~1,7 × 10¹², et l'écart avec 0 est énorme.
 *     Avancer d'une heure donne en prime une ardoise propre à chaque cas, les
 *     fenêtres de comptage ne retenant que la dernière minute.
 */

/** Horloge simulée, avancée d'une heure. Voir l'avertissement ci-dessus. */
function demarrer(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.timers.tick(3_600_001);
}

describe("le catalogue", () => {
  test("on dégrade, on ne promeut JAMAIS", () => {
    const faibles = candidats("faible").map((m) => m.id);
    // Un modèle du niveau fort ne doit pas apparaître dans un plan « faible » :
    // sinon une saturation du trafic de masse enverrait le routage et la
    // classification sur le modèle le plus cher, au pire moment.
    assert.ok(!faibles.includes("mistral-large-2512"));
    assert.ok(!faibles.includes("mistral-medium-2604"));

    const forts = candidats("fort").map((m) => m.id);
    assert.equal(forts[0], "mistral-large-2512", "le préféré du niveau fort passe en tête");
    assert.ok(forts.length > faibles.length, "le niveau fort retombe sur les niveaux inférieurs");
  });

  test("⚠️  le modèle le plus CHER n'est jamais atteint par bascule : il ne sert que nommé", () => {
    // Un tour « Expert » se vend deux crédits. Servi par Mistral Medium 3.5 au
    // tarif relevé le 04/10/2026 (1,50 $ / 7,50 $ le million), il coûterait plus
    // qu'il ne rapporte : Medium reste au catalogue pour qui le nomme, et n'entre
    // dans aucun plan de lui-même.
    //
    // ⚠️  Ce test disait l'inverse — « Large, le plus cher » — tant que le tableau
    //     de tarifs datait du 30/07. Le plus cher est celui que le RELEVÉ désigne.
    for (const niveau of ["fort", "moyen", "faible"] as const) {
      assert.equal(candidats(niveau).some((m) => m.id === "mistral-medium-2604"), false, niveau);
    }
    assert.deepEqual(candidats("fort", true).map((m) => m.id).slice(0, 2), ["mistral-large-2512", "ministral-14b-2512"]);
    // Nommé, il passe en tête — sans devenir le seul.
    const plan = choisirModele("fort", { modelePrefere: "mistral-medium-latest" });
    assert.equal(plan.ordre[0], "mistral-medium-2604");
    assert.ok(plan.ordre.length > 1);
  });

  test("le niveau « Expert » repose sur un modèle qui lui est propre, pas sur un modèle de spécialité", () => {
    const propres = modelesPropresAuNiveau("fort");
    assert.equal(propres[0].id, "mistral-large-2512");
    assert.equal(propres.find((m) => m.id === "codestral-2508")?.specialise, true);
    assert.equal(propres.some((m) => m.id === "ministral-14b-2512"), false, "le repli sert aussi le niveau moyen");
    // Le prix suit le modèle : Large vaut « fort », le repli vaut « moyen ».
    assert.equal(niveauFacture("fort", "mistral-large-2512"), "fort");
    assert.equal(niveauFacture("fort", "ministral-14b-2512"), "moyen");
  });

  test("un modèle n'apparaît qu'une fois, même s'il sert deux niveaux", () => {
    const ids = candidats("fort").map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, "ministral-14b sert fort ET moyen : une seule entrée");
  });

  test("`besoinOutils` écarte ce qui ne sait pas appeler d'outil", () => {
    for (const m of candidats("fort", true)) {
      assert.equal(m.outils, true, `${m.id} ne sait pas appeler d'outil`);
    }
  });

  test("un identifiant inconnu retombe sur « moyen », JAMAIS sur « fort »", () => {
    // ⚠️  Un onglet resté ouvert avec un ancien script ne doit pas obtenir le
    //     niveau le plus cher. C'est un défaut de facturation déjà corrigé une
    //     fois dans le chat.
    assert.equal(niveauDe("modele-qui-nexiste-pas"), "moyen");
  });

  test("les alias `-latest` se résolvent vers les identifiants datés", () => {
    // `mistral-large-latest` rend 403 sur cette clé, mais doit rester
    // COMPRÉHENSIBLE : un appelant qui le nomme veut le niveau fort.
    assert.equal(modeleParId("mistral-large-latest")?.id, "mistral-large-2512");
    assert.equal(modeleParId("mistral-small-latest")?.id, "mistral-small-2603");
    assert.equal(modeleParId("codestral-latest")?.id, "codestral-2508");
    // ⚠️  « Medium » pointait sur « Small » tant que Medium n'était pas au catalogue.
    for (const alias of ["mistral-medium-latest", "mistral-medium", "mistral-medium-3.5", "mistral-medium-3-5"]) {
      assert.equal(modeleParId(alias)?.id, "mistral-medium-2604", alias);
    }
  });
});

describe("les durées d'écartement", () => {
  test("⚠️  un 403 n'est PAS un 429", () => {
    // Confondre les deux est ce qui a laissé la panne invisible : la boucle
    // réessayait le même modèle cinq fois sur un refus d'abonnement.
    assert.equal(dureeEcartementMs(403), 3_600_000, "403 : une heure");
    assert.equal(dureeEcartementMs(429), 20_000, "429 : vingt secondes");
    assert.ok(dureeEcartementMs(403) > dureeEcartementMs(429) * 100);
  });

  test("une panne passagère est écartée brièvement", () => {
    assert.equal(dureeEcartementMs(503), 30_000);
    assert.equal(dureeEcartementMs(500), 30_000);
  });

  test("⚠️  un 429 dont la limite est ZÉRO est un refus de formule, pas une saturation", () => {
    // Relevé le 02/10/2026 : Mistral Medium répond 429 avec
    // « x-ratelimit-limit-req-minute: 0 ». Ce n'est pas « pas maintenant »,
    // c'est « jamais, avec cette formule » — le même refus qu'un 403.
    assert.equal(dureeEcartementMs(429, true), 3_600_000);
    assert.equal(dureeEcartementMs(429, false), 20_000);
  });
});

describe("l'estimation de jetons", () => {
  test("environ quatre caractères par jeton", () => {
    assert.equal(estimerJetons("a".repeat(400)), 100);
    assert.ok(estimerJetons("") >= 0);
  });
});

describe("⚠️  la cadence se mesure en INTERVALLE", () => {
  test("4 requêtes/seconde veut dire une tous les quarts de seconde", (t) => {
    demarrer(t);

    const premier = choisirModele("moyen");
    assert.equal(premier.ordre[0], "ministral-14b-2512", "tête du niveau moyen");

    // On l'appelle : sa cadence est désormais engagée.
    noterDepart("ministral-14b-2512", 100);

    // Un dixième de seconde plus tard, l'intervalle de 250 ms n'est pas écoulé.
    t.mock.timers.tick(100);
    const trop_tot = choisirModele("moyen");
    assert.notEqual(
      trop_tot.ordre[0],
      "ministral-14b-2512",
      "à 4 req/s, un dixième de seconde ne suffit pas : le régulateur doit basculer",
    );
    assert.equal(trop_tot.ordre[0], "ministral-8b-2512", "il bascule sur le suivant du niveau");
    assert.equal(trop_tot.degrade, true);

    // Passé le quart de seconde, il redevient disponible.
    t.mock.timers.tick(200);
    assert.equal(choisirModele("moyen").ordre[0], "ministral-14b-2512");
  });

  test("⚠️  le plus lent du catalogue : trente requêtes par minute, une toutes les deux secondes", (t) => {
    demarrer(t);
    // L'ardoise survit d'un test à l'autre : on laisse passer la cadence engagée au-dessus.
    t.mock.timers.tick(2_100);

    // Mistral Large, la tête du niveau « Expert », a la cadence la plus serrée.
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");

    noterDepart("mistral-large-2512", 100);
    t.mock.timers.tick(1_000);
    assert.equal(choisirModele("fort").ordre[0], "ministral-14b-2512", "une seconde ne suffit pas : le repli prend le relais");

    t.mock.timers.tick(1_100);
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");
  });

  test("le débit à la minute écarte aussi", (t) => {
    demarrer(t);

    // `mistral-small-2603` plafonne à 500 000 jetons par minute : une demande
    // plus grosse que le plafond ne doit jamais lui être adressée.
    const plan = choisirModele("moyen", { jetonsPrevus: 600_000 });
    assert.ok(!plan.ordre.includes("mistral-small-2603"), "500 000 j/min ne peut pas servir 600 000");
    // (`ministral-8b`, et non la tête du niveau : sa cadence vient d'être engagée
    // par le test du dessus, et l'ardoise survit d'un test à l'autre.)
    assert.ok(plan.ordre.includes("ministral-8b-2512"), "…mais celui qui en a deux millions, si");
  });
});

describe("l'écartement réactif", () => {
  test("un modèle refusé sort du plan, et y revient", (t) => {
    demarrer(t);
    // L'ardoise est partagée : la cadence de Large a été engagée par le test du
    // dessus, deux secondes après la MÊME heure simulée. On passe au-delà.
    t.mock.timers.tick(5_000);

    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");

    ecarter("mistral-large-2512", 429, "Rate limit exceeded", true);
    const apres = choisirModele("fort");
    assert.notEqual(apres.ordre[0], "mistral-large-2512", "hors formule : il sort du plan");
    assert.equal(apres.ordre.includes("mistral-medium-2604"), false, "…et ce n'est jamais le modèle « sur demande » qui le remplace");

    const ligne = etatDesModeles().find((m) => m.id === "mistral-large-2512")!;
    assert.equal(ligne.ecarte, true);
    assert.ok(ligne.secondesRestantes > 3_500, "écarté pour une heure");
    assert.match(String(ligne.motif), /Rate limit/);

    // ⚠️  IL REVIENT. C'est ce qui permet de laisser le modèle en tête du
    //     catalogue : le jour où l'abonnement est relevé, il redevient le
    //     modèle préféré sans qu'une ligne change. (C'est arrivé le 04/10/2026.)
    t.mock.timers.tick(3_600_001);
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");
  });

  test("les limites ANNONCÉES par le fournisseur remplacent celles du catalogue", (t) => {
    demarrer(t);
    // L'ardoise est partagée : le cas précédent a écarté ce modèle pour une
    // heure, cinq secondes après la MÊME heure simulée. On passe au-delà.
    t.mock.timers.tick(3_700_000);

    // Le catalogue dit une requête toutes les deux secondes. Le fournisseur en
    // annonce cent vingt par minute : deux par seconde.
    apprendreLimites("mistral-large-2512", { requetesParMinute: 120, jetonsParMinute: 500_000 });
    noterDepart("mistral-large-2512", 1_000);
    t.mock.timers.tick(600);
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512", "0,6 s suffit à deux requêtes par seconde");

    // Une limite abaissée s'apprend aussi : trente par minute, une toutes les deux secondes.
    apprendreLimites("mistral-large-2512", { requetesParMinute: 30 });
    noterDepart("mistral-large-2512", 1_000);
    t.mock.timers.tick(1_200);
    assert.notEqual(choisirModele("fort").ordre[0], "mistral-large-2512", "1,2 s : trop tôt pour 0,5 requête/seconde");
    assert.ok(delaiAvantLeMeilleur("fort") > 500, "la boucle sait combien attendre le meilleur");
    t.mock.timers.tick(900);
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");

    // Un en-tête absent ou nul n'apprend rien : on garde ce qu'on savait.
    apprendreLimites("mistral-large-2512", {});
    apprendreLimites("mistral-large-2512", { requetesParMinute: 0 });
    noterDepart("mistral-large-2512", 1_000);
    t.mock.timers.tick(1_200);
    assert.notEqual(choisirModele("fort").ordre[0], "mistral-large-2512", "toujours une toutes les deux secondes");
    t.mock.timers.tick(900);
    assert.equal(choisirModele("fort").ordre[0], "mistral-large-2512");
  });

  test("⚠️  le plan n'est JAMAIS vide, même tout saturé", (t) => {
    demarrer(t);

    for (const m of candidats("fort")) ecarter(m.id, 429);
    const plan = choisirModele("fort");

    // Rendre une liste vide obligerait chaque appelant à traiter un cas
    // « aucun modèle », et le premier qui l'oublierait planterait. Un 429 est
    // un moindre mal comparé à une page qui tombe.
    assert.ok(plan.ordre.length > 0);
  });
});

describe("l'état d'exploitation", () => {
  test("dit les DEUX niveaux d'un modèle qui en sert deux", () => {
    const ligne = etatDesModeles().find((m) => m.id === "ministral-14b-2512")!;
    // N'en afficher qu'un donnerait une carte fausse du catalogue.
    assert.deepEqual(ligne.niveaux, ["fort", "moyen"]);
  });

  test("chaque modèle n'est listé qu'une fois", () => {
    const ids = etatDesModeles().map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});
