import { test, describe } from "node:test";
import assert from "node:assert/strict";

import type { Boite } from "@/lib/mail/depot";
import { comptesARelever, releverLesComptes } from "@/lib/mail/relever-choix";

/**
 * « Les mails mettent beaucoup de temps à arriver quand je compare
 *  directement sur ma vraie boîte. » — le propriétaire, 15/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUI A ÉTÉ MESURÉ, ET CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La relève IMAP est une tâche cron de Frappe (`email_account.pull`), réglée
 * par ses hooks sur `0/10 * * * *`. Elle tournait sans faute : vingt
 * exécutions d'affilée, toutes `Complete`. Le délai était la CADENCE, pas une
 * panne — 0 à 10 minutes, cinq en moyenne.
 *
 * D'où la relève à la demande. Deux règles décident, et les deux se paient si
 * on les défait :
 *
 *   1. ⚠️  UN SEUL ESSAI PAR BOÎTE. Frappe compte les échecs consécutifs d'une
 *      boîte entrante et, au-delà de cinq, la met HORS SERVICE
 *      (`handle_incoming_connect_error` → `_disable_broken_incoming_account`,
 *      lu dans le source v15 sur le serveur). Un bouton qui réessaierait
 *      couperait la messagerie de quelqu'un pendant une panne passagère de son
 *      hébergeur — et il faudrait la réactiver à la main.
 *
 *   2. ⚠️  UNE BOÎTE MICROSOFT 365 NE PASSE PAS PAR FRAPPE. Elle n'a pas de mot
 *      de passe IMAP : c'est le launcher qui la relève, avec le jeton de son
 *      titulaire. Demander sa relève à Frappe ne ferait rien — EN SILENCE, ce
 *      qui se lirait « aucun nouveau message ».
 */

/** Une boîte de notre registre, réduite à ce que la décision regarde. */
function boite(p: Partial<Boite>): Boite {
  return {
    entrant: true,
    transport: "frappe",
    compteFrappe: "Contact",
    ...p,
  } as unknown as Boite;
}

describe("quelles boîtes relever", () => {
  test("une boîte entrante tenue par Frappe est relevée", () => {
    assert.deepEqual(comptesARelever([boite({ compteFrappe: "Contact" })]), ["Contact"]);
  });

  test("une boîte d'envoi seul n'a rien à aller chercher", () => {
    assert.deepEqual(comptesARelever([boite({ entrant: false })]), []);
  });

  test("⚠️  une boîte Microsoft 365 est écartée : Frappe n'a rien pour s'y connecter", () => {
    assert.deepEqual(comptesARelever([boite({ transport: "microsoft" })]), []);
  });

  test("une boîte sans compte chez Frappe est écartée", () => {
    assert.deepEqual(comptesARelever([boite({ compteFrappe: null })]), []);
  });

  test("deux boîtes qui désignent le même compte ne le relèvent qu'une fois", () => {
    const comptes = comptesARelever([
      boite({ compteFrappe: "Contact" }),
      boite({ compteFrappe: "Contact" }),
      boite({ compteFrappe: "Matthias Vandewalle" }),
    ]);
    assert.deepEqual(comptes, ["Contact", "Matthias Vandewalle"]);
  });

  test("aucune boîte : aucun compte, et donc aucun appel à Frappe", () => {
    assert.deepEqual(comptesARelever([]), []);
  });
});

describe("la relève des comptes", () => {
  /** La relève journalise ses échecs : on ne pollue pas la sortie des tests. */
  async function sansBruit<T>(fn: () => Promise<T>): Promise<T> {
    const avant = console.error;
    console.error = () => {};
    try {
      return await fn();
    } finally {
      console.error = avant;
    }
  }

  test("deux boîtes relevées : deux appels, un seul par compte", async () => {
    const appels: string[] = [];
    const bilan = await releverLesComptes(["A", "B"], async (c) => {
      appels.push(c);
    });
    assert.deepEqual(bilan, { relevees: 2, echecs: 0 });
    assert.deepEqual(appels, ["A", "B"]);
  });

  test("⚠️  un échec n'est JAMAIS réessayé — c'est ce qui éviterait la coupure de la boîte", async () => {
    const appels: string[] = [];
    const bilan = await sansBruit(() =>
      releverLesComptes(["A"], async (c) => {
        appels.push(c);
        throw new Error("mot de passe refusé");
      }),
    );
    assert.deepEqual(bilan, { relevees: 0, echecs: 1 });
    assert.equal(appels.length, 1, "un seul essai, jamais deux");
  });

  test("l'échec de la première ne prive pas la seconde de sa relève", async () => {
    const appels: string[] = [];
    const bilan = await sansBruit(() =>
      releverLesComptes(["cassee", "saine"], async (c) => {
        appels.push(c);
        if (c === "cassee") throw new Error("hébergeur muet");
      }),
    );
    assert.deepEqual(bilan, { relevees: 1, echecs: 1 });
    assert.deepEqual(appels, ["cassee", "saine"], "la seconde a bien été tentée");
  });

  test("les boîtes sont relevées l'une APRÈS l'autre, jamais en parallèle", async () => {
    let enVol = 0;
    let maxEnVol = 0;
    await releverLesComptes(["A", "B", "C"], async () => {
      enVol += 1;
      maxEnVol = Math.max(maxEnVol, enVol);
      await new Promise((r) => setTimeout(r, 1));
      enVol -= 1;
    });
    // Trois connexions IMAP simultanées sur un processeur, chez un hébergeur
    // qui n'aime pas les ouvertures groupées : jamais.
    assert.equal(maxEnVol, 1);
  });

  test("aucun compte : aucun appel, et un bilan vide", async () => {
    let appele = false;
    const bilan = await releverLesComptes([], async () => {
      appele = true;
    });
    assert.equal(appele, false);
    assert.deepEqual(bilan, { relevees: 0, echecs: 0 });
  });
});
