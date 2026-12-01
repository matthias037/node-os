import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  PLAFOND_PASTILLE,
  cumul,
  filtresDepuis,
  phraseDesNouveaux,
  texteDeLaPastille,
} from "@/lib/mail/nouveautes-calcul";

/**
 * « Ça serait intéressant de mettre un système de notifications pour les
 *  nouveaux mails. » — le propriétaire, 15/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La pastille ne peut PAS s'appuyer sur l'état « lu » de Frappe : il n'existe
 * pas d'état exploitable (`Communication.seen` reçoit les chaînes
 * « SEEN »/« UNSEEN » dans un champ `Check`, et `cint()` les ramène toutes deux
 * à 0 — mesuré, `SUM(seen) = 0` sur 95 messages). Elle compte donc ce qui est
 * arrivé depuis un repère à nous, et tout dépend de la comparaison des dates.
 *
 * ⚠️  D'OÙ LE SEUL DÉFAUT VRAIMENT DANGEREUX ICI : LE FUSEAU. Frappe stocke des
 *     heures MURALES (Europe/Paris) sans fuseau ; notre repère est un instant
 *     UTC. Comparés tels quels en été, les messages des deux dernières heures
 *     ne seraient jamais comptés — et rien ne le signalerait, la pastille
 *     serait seulement paresseuse. Les deux cas ci-dessous (été et hiver) sont
 *     là pour que personne ne « simplifie » cette conversion.
 */

describe("le filtre « depuis mon dernier passage »", () => {
  test("⚠️  l'heure part en heure MURALE du site, pas en UTC (été : +2)", () => {
    const filtres = filtresDepuis([["email_account", "in", ["Contact"]]], new Date("2026-07-15T07:00:00Z"));
    assert.deepEqual(filtres.at(-1), ["creation", ">", "2026-07-15 09:00:00"]);
  });

  test("⚠️  et le décalage est celui de CETTE date-là (hiver : +1)", () => {
    const filtres = filtresDepuis([], new Date("2026-01-15T07:00:00Z"));
    assert.deepEqual(filtres.at(-1), ["creation", ">", "2026-01-15 08:00:00"]);
  });

  test("les filtres de la liste sont conservés, et dans l'ordre", () => {
    const base = [
      ["communication_type", "=", "Communication"],
      ["email_status", "not in", ["Trash", "Spam"]],
    ];
    const filtres = filtresDepuis(base, new Date("2026-07-15T07:00:00Z"));
    assert.deepEqual(filtres.slice(0, 2), base, "la corbeille et les indésirables restent exclus");
    assert.equal(filtres.length, 3);
  });

  test("la liste d'origine n'est pas modifiée", () => {
    const base: unknown[] = [["a", "=", 1]];
    filtresDepuis(base, new Date());
    assert.equal(base.length, 1, "un filtre ajouté à la base fuiterait d'un appel à l'autre");
  });
});

describe("le total de la tuile", () => {
  test("c'est la somme des boîtes", () => {
    assert.equal(cumul([{ nouveaux: 2 }, { nouveaux: 3 }]), 5);
  });

  test("aucune boîte : zéro", () => {
    assert.equal(cumul([]), 0);
  });

  test("un décompte négatif ne retire rien aux autres", () => {
    assert.equal(cumul([{ nouveaux: 4 }, { nouveaux: -3 }]), 4);
  });
});

describe("le texte de la pastille", () => {
  test("zéro ne s'écrit JAMAIS : une pastille « 0 » attire l'œil pour rien", () => {
    assert.equal(texteDeLaPastille(0), "");
    assert.equal(texteDeLaPastille(-1), "");
    assert.equal(texteDeLaPastille(Number.NaN), "");
  });

  test("le nombre, tant qu'il tient", () => {
    assert.equal(texteDeLaPastille(1), "1");
    assert.equal(texteDeLaPastille(PLAFOND_PASTILLE), "99");
  });

  test("au-delà, on cesse de compter", () => {
    assert.equal(texteDeLaPastille(PLAFOND_PASTILLE + 1), "99+");
    assert.equal(texteDeLaPastille(4210), "99+");
  });
});

describe("la phrase lue (survol, lecteur d'écran, bannière)", () => {
  test("un seul message se dit au singulier", () => {
    assert.equal(phraseDesNouveaux(1), "1 nouveau message");
  });

  test("plusieurs, au pluriel", () => {
    assert.equal(phraseDesNouveaux(7), "7 nouveaux messages");
  });

  test("rien de nouveau ne se dit pas", () => {
    assert.equal(phraseDesNouveaux(0), "");
  });
});
