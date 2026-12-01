import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { fauxFrappeDeReleve } from "./donnees/faux-frappe-releve";
import { ACCES_REFUSE, INTROUVABLE, JETON_REFUSE, fauxGraph, messageRecu, type PieceFausse } from "./donnees/faux-graph";

const {
  BUDGET,
  BUDGET_A_L_ECRAN,
  FENETRE_DE_RATTRAPAGE_MS,
  LIGNES_MAX,
  LOT_DE_CONNUS,
  OBJET_DE_RENVOI,
  PREFIXE_EN_COURS,
  RECOUVREMENT_MS,
  RefusDefinitif,
  ReleveInterrompue,
  SURVOL_MAX,
  corpsACopier,
  executerRattrapage,
  executerReleve,
  ficheDeRenvoi,
  notesDeCopie,
  phraseDuBilan,
} = await import("@/lib/mail/releve");
const { moyensDeReleve } = await import("@/lib/mail/releve-service");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { PIECES_MAX_PAR_MESSAGE, PIECE_MAX_OCTETS, TEXTE_MAX } = await import("@/lib/microsoft365/reception");
const { ErreurDeFournisseur } = await import("@/lib/comptes-relies/erreurs");
const { FrappeWriteError } = await import("@/lib/frappe-sync/frappe-writer");

/**
 * La relève d'une boîte Microsoft 365 : ce qui est copié, dans quel ordre, et
 * ce qu'une panne ou un refus laissent derrière eux.
 *
 * Tout passe par le VRAI client de Graph et par les vraies adresses
 * (`lib/microsoft365/reception.ts`), devant une fausse boîte de réception ; et
 * par un faux Frappe en mémoire. Ce que Frappe fait d'un vrai message est
 * éprouvé ailleurs, sur un vrai (`./ops/essai-reception-frappe.sh`).
 */

const BOITE = "paul.durand@atelier-essai.fr";
const COMPTE = "paul.durand@atelier-essai.fr";
const T0 = Date.parse("2026-10-06T07:00:00Z");
/** L'instant de réception du n-ième message de la boîte d'essai. */
const T = (n: number) => T0 + n * 60_000;
const idDe = (n: number) => `message-${n}@menuiserie-martin.fr`;

function banc(o: Parameters<typeof fauxGraph>[0] = {}) {
  const graph = fauxGraph({ pageDe: 10, ...o });
  const frappe = fauxFrappeDeReleve();
  const moyens = moyensDeReleve(clientGraph("jeton-valide", graph.transport), frappe.pour(COMPTE), BOITE);
  return {
    graph,
    frappe,
    moyens,
    releve: (curseur = 0, budget = 20) => executerReleve(moyens, { curseur }, budget),
    rattrapage: (o2: { depuis?: number; curseur: number }, budget = 20) => executerRattrapage(moyens, { depuis: o2.depuis ?? 0, curseur: o2.curseur }, budget),
    /** Les messages de la boîte, chez Frappe, dans l'ordre où ils y sont entrés. */
    copies: () => frappe.messages.filter((m) => m.compte === COMPTE),
  };
}

const fichier = (id: string, name: string, plus: Partial<PieceFausse> = {}): PieceFausse => ({
  id,
  name,
  contentType: "application/pdf",
  size: 1200,
  isInline: false,
  contentBytes: Buffer.from(`contenu de ${name}`).toString("base64"),
  ...plus,
});

describe("une passe : ce qui est copié, et dans quel ordre", () => {
  test("une boîte vide : rien n'est écrit, le curseur ne bouge pas", async () => {
    const b = banc();
    const bilan = await b.releve(T(5));
    assert.deepEqual(bilan, { copies: 0, dejaLa: 0, ignores: 0, illisibles: 0, pieces: 0, piecesNonCopiees: 0, aLireDansOutlook: 0, encore: false, curseur: T(5) });
    assert.equal(b.frappe.messages.length, 0);
  });

  test("trois messages : copiés dans l'ordre de leur RÉCEPTION, et le curseur est celle du dernier", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(3), messageRecu(1), messageRecu(2));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.dejaLa, bilan.encore, bilan.curseur], [3, 0, false, T(3)]);
    assert.deepEqual(b.copies().map((m) => m.identifiant), [idDe(1), idDe(2), idDe(3)]);
    const [un] = b.copies();
    assert.deepEqual([un.recuLe, un.objet, un.expediteur, un.fini], [T(1), "Message 1", "claire@menuiserie-martin.fr", true]);
    assert.match(un.html ?? "", /Bonjour, message 1/);
  });

  test("⚠️  on ne se fie pas à l'ordre rendu par Microsoft : le curseur n'avance qu'en ordre de réception", async () => {
    const b = banc();
    const desordre = [messageRecu(3), messageRecu(1), messageRecu(2)];
    // Une panne au DEUXIÈME message copié : si l'ordre de Microsoft était suivi, le curseur serait déjà à 3.
    b.frappe.panne("creer", new FrappeWriteError("panne", 503, true), (id) => id === idDe(2));
    const moyens = { ...b.moyens, lister: async () => desordre };
    await assert.rejects(executerReleve(moyens, { curseur: 0 }, 20), (err: unknown) => {
      assert.ok(err instanceof ReleveInterrompue);
      assert.deepEqual([err.bilan.copies, err.bilan.curseur], [1, T(1)], "le message 3 n'a pas été copié avant le 2");
      return true;
    });
  });

  test("⚠️  rejouer la passe ne recopie rien : chaque message est reconnu à son identifiant", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(2), messageRecu(3));
    await b.releve();
    const bilan = await b.releve(0);
    assert.deepEqual([bilan.copies, bilan.dejaLa, bilan.curseur], [0, 3, T(3)]);
    assert.equal(b.copies().length, 3);
  });

  test("⚠️  le même message dans la boîte d'un AUTRE est copié dans la nôtre aussi — comme dans Outlook", async () => {
    const b = banc();
    b.frappe.poser({ identifiant: idDe(1), compte: "marie@atelier-essai.fr" });
    b.graph.recus.push(messageRecu(1));
    const bilan = await b.releve();
    assert.equal(bilan.copies, 1);
    assert.equal(b.copies().length, 1);
  });

  test("le budget borne ce qui est COPIÉ, pas ce qui est déjà là — et dit qu'il en reste", async () => {
    const b = banc();
    for (let n = 1; n <= 25; n++) b.graph.recus.push(messageRecu(n));
    const un = await b.releve(0, 20);
    assert.deepEqual([un.copies, un.encore, un.curseur], [20, true, T(20)]);
    const deux = await b.releve(un.curseur, 20);
    assert.deepEqual([deux.copies, deux.encore, deux.curseur], [5, false, T(25)]);
    assert.ok(deux.dejaLa >= 1, "le dernier message traité revient : il est reconnu");
    assert.equal(b.copies().length, 25);
  });

  test("⚠️  le curseur ne RECULE jamais — même si le message où il s'était arrêté a été supprimé dans Outlook", async () => {
    const b = banc();
    // Le message 10 a été copié, puis supprimé dans Outlook : il ne reste, dans les deux minutes d'avant, que le 9.
    b.graph.recus.push(messageRecu(9));
    b.frappe.poser({ identifiant: idDe(9), compte: COMPTE });
    const bilan = await b.releve(T(10));
    assert.deepEqual([bilan.copies, bilan.dejaLa, bilan.curseur], [0, 1, T(10)]);
  });

  test("une page pleine dont le budget n'est pas atteint : il en reste peut-être, et la passe le dit", async () => {
    const b = banc();
    // Budget 20 → trente lignes par page. Trente-cinq messages, dont les quinze premiers déjà copiés.
    for (let n = 1; n <= 35; n++) b.graph.recus.push(messageRecu(n));
    for (let n = 1; n <= 15; n++) b.frappe.poser({ identifiant: idDe(n), compte: COMPTE });
    const un = await b.releve(0, 20);
    assert.deepEqual([un.copies, un.dejaLa, un.encore, un.curseur], [15, 15, true, T(30)]);
    const deux = await b.releve(un.curseur, 20);
    assert.deepEqual([deux.copies, deux.encore, deux.curseur], [5, false, T(35)]);
  });

  test("un brouillon et un message qu'on s'est envoyé ne sont pas du courrier reçu", async () => {
    const b = banc();
    b.graph.recus.push(
      messageRecu(1, { isDraft: true }),
      messageRecu(2, { from: { emailAddress: { address: "Paul.Durand@Atelier-Essai.fr" } } }),
      messageRecu(3),
    );
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.ignores], [1, 2]);
    assert.deepEqual(b.copies().map((m) => m.identifiant), [idDe(3)]);
    // Le curseur les a passés : ils ne seront pas relus à chaque passe pour rien.
    assert.equal(bilan.curseur, T(3));
    // Et la casse de l'adresse de la boîte n'y change rien.
    const c = banc();
    c.graph.recus.push(messageRecu(1, { from: { emailAddress: { address: BOITE } } }));
    const majuscules = moyensDeReleve(clientGraph("jeton-valide", c.graph.transport), c.frappe.pour(COMPTE), "Paul.Durand@Atelier-Essai.FR");
    assert.deepEqual([(await executerReleve(majuscules, { curseur: 0 }, 20)).ignores, c.copies().length], [1, 0]);
  });

  test("une ligne sans identifiant ou sans date est COMPTÉE, jamais devinée — et n'arrête rien", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(2, { receivedDateTime: "hier" }), messageRecu(3, { id: "" }));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.illisibles], [1, 2]);
  });
});

describe("⚠️  jamais un message manqué parce qu'il est arrivé dans le désordre", () => {
  test("chaque passe relit les deux minutes d'avant son curseur : un message devenu visible en retard est repris", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(10));
    const un = await b.releve();
    assert.equal(un.curseur, T(10));
    // Reçu à 9 h 09, donc AVANT le curseur — mais Microsoft ne le montre que maintenant.
    b.graph.recus.push(messageRecu(9));
    const deux = await b.releve(un.curseur);
    assert.deepEqual([deux.copies, deux.dejaLa], [1, 1]);
    assert.deepEqual(b.copies().map((m) => m.identifiant).sort(), [idDe(1), idDe(10), idDe(9)].sort());
    assert.equal(RECOUVREMENT_MS, 120_000);
    // Le curseur ne recule pas pour autant.
    assert.equal(deux.curseur, T(10));
  });

  test("⚠️  le recouvrement ne passe pas sous le PLANCHER : rien n'est copié qui ait été reçu avant le départ de la relève", async () => {
    const b = banc();
    for (let n = 1; n <= 12; n++) b.graph.recus.push(messageRecu(n));
    // Mise en service au dixième message : les messages 8 et 9 sont dans les deux minutes d'avant.
    const bilan = await executerReleve(b.moyens, { curseur: T(10), plancher: T(10) }, 20);
    assert.deepEqual(b.copies().map((m) => m.identifiant), [idDe(10), idDe(11), idDe(12)]);
    assert.equal(bilan.copies, 3);
    // Sans plancher, la passe remonte de deux minutes — c'est ce qu'elle doit faire en régime établi.
    const c = banc();
    for (let n = 1; n <= 12; n++) c.graph.recus.push(messageRecu(n));
    await executerReleve(c.moyens, { curseur: T(10) }, 20);
    assert.equal(c.copies()[0].identifiant, idDe(8));
  });

  test("au-delà de deux minutes, c'est au rattrapage de le voir — la passe ne le prend pas", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(10));
    const un = await b.releve();
    b.graph.recus.push(messageRecu(5));
    const deux = await b.releve(un.curseur);
    assert.equal(deux.copies, 0);
  });

  test("deux messages reçus à la même seconde ne se départagent pas par chance", async () => {
    const b = banc();
    const seconde = new Date(T(4)).toISOString().replace(/\.\d{3}Z$/, "Z");
    b.graph.recus.push(messageRecu(1), messageRecu(41, { receivedDateTime: seconde }), messageRecu(42, { receivedDateTime: seconde }));
    const un = await b.releve(0, 2);
    assert.deepEqual([un.copies, un.encore, un.curseur], [2, true, T(4)]);
    const deux = await b.releve(un.curseur, 2);
    assert.deepEqual([deux.copies, deux.curseur], [1, T(4)], "le second message de cette seconde n'a pas été sauté");
    assert.equal(b.copies().length, 3);
  });

  test("⚠️  une rafale : toute la page est déjà copiée sans que rien n'avance — la passe ÉLARGIT, elle ne conclut pas « rien de neuf »", async () => {
    const b = banc();
    // Quarante messages dans la même minute : plus qu'une page (budget 4 → 14 lignes).
    const seconde = (n: number) => new Date(T(1) + n * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    for (let n = 0; n < 40; n++) b.graph.recus.push(messageRecu(100 + n, { receivedDateTime: seconde(n) }));
    let curseur = 0;
    for (let passe = 0; passe < 20 && b.copies().length < 40; passe++) {
      const bilan = await b.releve(curseur, 4);
      assert.ok(bilan.copies > 0 || bilan.curseur > curseur, `passe ${passe} : ni message copié, ni curseur avancé — la relève tournerait en rond`);
      curseur = bilan.curseur;
    }
    assert.equal(b.copies().length, 40, "aucun message de la rafale n'est resté derrière");
  });

  test("⚠️  la page élargie repart du CURSEUR, pas des deux minutes d'avant : une rafale déjà copiée ne cache pas ce qui la suit", async () => {
    const b = banc({ pageDe: 500 });
    // Cinq cents messages dans les deux minutes d'avant le curseur, tous copiés ; puis trois nouveaux.
    const dans = (n: number) => new Date(T(10) - 110_000 + Math.floor(n / 5) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    for (let n = 0; n < 500; n++) {
      b.graph.recus.push(messageRecu(2000 + n, { receivedDateTime: dans(n) }));
      b.frappe.poser({ identifiant: idDe(2000 + n), compte: COMPTE });
    }
    for (const n of [11, 12, 13]) b.graph.recus.push(messageRecu(n));
    const bilan = await b.releve(T(10), 20);
    assert.deepEqual([bilan.copies, bilan.curseur], [3, T(13)], "sans cela, la passe relirait les mêmes cinq cents lignes et avancerait d'une seconde par passe");
  });

  test("le cas d'école — des centaines de messages à la même seconde, tous copiés : le curseur passe à la seconde suivante", async () => {
    const b = banc({ pageDe: 500 });
    const seconde = new Date(T(1)).toISOString().replace(/\.\d{3}Z$/, "Z");
    for (let n = 0; n < LIGNES_MAX + 5; n++) {
      b.graph.recus.push(messageRecu(1000 + n, { receivedDateTime: seconde }));
      b.frappe.poser({ identifiant: idDe(1000 + n), compte: COMPTE });
    }
    const bilan = await b.releve(T(1), 20);
    assert.deepEqual([bilan.copies, bilan.curseur, bilan.encore], [0, T(1) + 1000, true]);
    assert.equal(LIGNES_MAX, 480);
  });
});

describe("les pièces jointes", () => {
  test("un message à pièces : enregistré sous un identifiant PROVISOIRE, ses pièces jointes, puis son identifiant définitif", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "bon de commande.pdf"), fichier("p2", "plan.pdf")] }));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.piecesNonCopiees], [1, 2, 0]);
    assert.deepEqual(
      b.frappe.journal.filter((l) => /^(creer|joindre|finir)/.test(l)),
      [`creer ${PREFIXE_EN_COURS}${idDe(1)}`, "joindre bon de commande.pdf", "joindre plan.pdf", `finir ${idDe(1)}`],
    );
    const [m] = b.copies();
    assert.deepEqual([m.identifiant, m.fini, m.pieces], [idDe(1), true, ["bon de commande.pdf", "plan.pdf"]]);
    assert.equal(/NØDE OS/.test(m.html ?? ""), false, "tout a été copié : aucune note");
  });

  test("un message sans pièce n'a pas besoin de ce détour : un seul appel, sous son identifiant définitif", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1));
    await b.releve();
    assert.deepEqual(b.frappe.journal.filter((l) => /^(creer|joindre|finir)/.test(l)), [`creer ${idDe(1)}`]);
    assert.equal(b.graph.journal.some((a) => a.includes("/attachments")), false, "aucune pièce n'est demandée à Microsoft");
  });

  test("l'image posée dans le texte n'est ni copiée ni comptée ; ce qui ne peut pas l'être est DIT dans le message", async () => {
    const b = banc();
    b.graph.recus.push(
      messageRecu(1, {
        hasAttachments: true,
        pieces: [
          fichier("p1", "devis.pdf"),
          fichier("p2", "image001.png", { isInline: true, contentType: "image/png" }),
          fichier("p3", "plans.zip", { size: PIECE_MAX_OCTETS + 1 }),
          { id: "p4", name: "RE: notre échange", size: 4000, "@odata.type": "#microsoft.graph.itemAttachment" },
          { id: "p5", name: "Dossier partagé", size: 0, "@odata.type": "#microsoft.graph.referenceAttachment" },
        ],
      }),
    );
    const bilan = await b.releve();
    assert.deepEqual([bilan.pieces, bilan.piecesNonCopiees], [1, 3]);
    const [m] = b.copies();
    assert.deepEqual(m.pieces, ["devis.pdf"]);
    assert.match(m.html ?? "", /— NØDE OS : 3 pièces jointes de ce message n'ont pas pu être copiées/);
    assert.match(m.html ?? "", /Vous les retrouvez dans Outlook\./);
    // Ni le contenu de la trop lourde, ni celui de l'image n'ont été demandés à Microsoft.
    assert.deepEqual(b.graph.journal.filter((a) => /\/attachments\/p/.test(a)), ["GET /me/messages/AAMk-0001/attachments/p1"]);
  });

  test("⚠️  la taille RÉELLE fait foi : une pièce annoncée petite et qui pèse onze mégaoctets n'est pas remise à Frappe", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "enorme.bin", { size: 10, contentBytes: "A".repeat(14_800_000) })] }));
    const bilan = await b.releve();
    assert.deepEqual([bilan.pieces, bilan.piecesNonCopiees], [0, 1]);
    assert.equal(b.frappe.journal.some((l) => l.startsWith("joindre")), false);
  });

  test("au-delà de vingt pièces, les suivantes restent dans Outlook — et le message le dit", async () => {
    const b = banc();
    const pieces = Array.from({ length: PIECES_MAX_PAR_MESSAGE + 2 }, (_, i) => fichier(`p${i}`, `piece-${i}.pdf`));
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces }));
    const bilan = await b.releve();
    assert.deepEqual([bilan.pieces, bilan.piecesNonCopiees], [PIECES_MAX_PAR_MESSAGE, 2]);
  });

  test("⚠️  une pièce que Frappe REFUSE (un PDF mal formé) ne bloque ni le message, ni la boîte", async () => {
    const b = banc();
    b.frappe.refuseLaPiece.add("facture abîmée.pdf");
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "facture abîmée.pdf"), fichier("p2", "notes.txt")] }), messageRecu(2));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.piecesNonCopiees, bilan.aLireDansOutlook], [2, 1, 1, 0]);
    const [m] = b.copies();
    assert.deepEqual([m.fini, m.pieces], [true, ["notes.txt"]]);
    assert.match(m.html ?? "", /1 pièce jointe de ce message n'a pas pu être copiée\. Vous la retrouvez dans Outlook\./);
  });

  test("⚠️  une PANNE au milieu des pièces : le message provisoire est retiré, le curseur reste devant, et la passe suivante le refait EN ENTIER", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(2, { hasAttachments: true, pieces: [fichier("p1", "a.pdf"), fichier("p2", "b.pdf")] }), messageRecu(3));
    b.frappe.panne("joindre", new FrappeWriteError("Frappe injoignable.", 0, true), (nom) => nom === "b.pdf");
    let partiel = 0;
    await assert.rejects(b.releve(), (err: unknown) => {
      assert.ok(err instanceof ReleveInterrompue);
      assert.ok(err.cause instanceof FrappeWriteError);
      assert.deepEqual([err.bilan.copies, err.bilan.curseur], [1, T(1)], "ce qui était copié le reste, et le curseur s'arrête AVANT le message en panne");
      partiel = err.bilan.curseur;
      return true;
    });
    assert.deepEqual(b.copies().map((m) => m.identifiant), [idDe(1)], "rien ne reste d'une copie à moitié faite");
    const bilan = await b.releve(partiel);
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.curseur], [2, 2, T(3)]);
    assert.deepEqual(b.copies().find((m) => m.identifiant === idDe(2))?.pieces, ["a.pdf", "b.pdf"]);
  });

  test("⚠️  si même le retrait échoue, la copie restée en chemin est reconnue à son identifiant provisoire — retirée, puis refaite", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf"), fichier("p2", "b.pdf")] }));
    const origine = new FrappeWriteError("Frappe a répondu 502", 502, true);
    b.frappe.panne("joindre", origine, (nom) => nom === "b.pdf");
    b.frappe.panne("retirer", new Error("le retrait échoue aussi"));
    // C'est la panne d'ORIGINE qui remonte : celle du retrait ne dit rien de ce qui s'est passé.
    await assert.rejects(b.releve(), (err: unknown) => err instanceof ReleveInterrompue && err.cause === origine);
    assert.deepEqual(b.copies().map((m) => [m.identifiant, m.fini, m.pieces]), [[`${PREFIXE_EN_COURS}${idDe(1)}`, false, ["a.pdf"]]], "le reste est là, et il se voit");
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.dejaLa], [1, 2, 0], "un reste n'est PAS « déjà là »");
    assert.deepEqual(b.copies().map((m) => [m.identifiant, m.fini, m.pieces]), [[idDe(1), true, ["a.pdf", "b.pdf"]]]);
  });

  test("le message a quitté la boîte entre sa lecture et celle de ses pièces : son texte est copié, et il dit qu'il manque quelque chose", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] }));
    b.graph.forcer(INTROUVABLE, (appel) => appel.endsWith("/attachments"));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.piecesNonCopiees], [1, 0, 1]);
    assert.match(b.copies()[0].html ?? "", /1 pièce jointe de ce message n'a pas pu être copiée/);
  });

  test("une seule pièce a disparu : les autres sont jointes", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf"), fichier("p2", "b.pdf")] }));
    b.graph.forcer(INTROUVABLE, (appel) => appel.endsWith("/attachments/p1"));
    const bilan = await b.releve();
    assert.deepEqual([bilan.pieces, bilan.piecesNonCopiees], [1, 1]);
    assert.deepEqual(b.copies()[0].pieces, ["b.pdf"]);
  });

  test("⚠️  une panne de Microsoft sur la LISTE des pièces n'est pas « elles ont disparu » : la passe s'arrête, le message n'est pas copié sans elles", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] }));
    b.graph.forcer({ statut: 503, corps: null, attendreS: null }, (appel) => appel.endsWith("/attachments"));
    await assert.rejects(b.releve(), (err: unknown) => err instanceof ReleveInterrompue && err.cause instanceof ErreurDeFournisseur && err.cause.nature === "panne");
    assert.equal(b.copies().length, 0);
    // La passe suivante le copie, pièce comprise.
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces], [1, 1]);
  });

  test("⚠️  le CONTENU d'une pièce n'arrive pas (délai dépassé) : elle est dite « non copiée », et la boîte n'attend pas derrière elle", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "lourde.zip"), fichier("p2", "b.pdf")] }), messageRecu(2));
    // Statut 0 : notre attente a été coupée, ou la connexion — Microsoft venait pourtant de répondre pour la liste.
    b.graph.forcer({ statut: 0, corps: null, attendreS: null }, (appel) => appel.endsWith("/attachments/p1"));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.pieces, bilan.piecesNonCopiees, bilan.curseur], [2, 1, 1, T(2)]);
    assert.deepEqual(b.copies()[0].pieces, ["b.pdf"]);
    assert.match(b.copies()[0].html ?? "", /1 pièce jointe de ce message n'a pas pu être copiée\. Vous la retrouvez dans Outlook\./);
  });

  test("le contenu d'une pièce se lit par le client PATIENT ; tout le reste, par l'ordinaire", async () => {
    const ordinaire = fauxGraph({ pageDe: 10 });
    const patient = fauxGraph({ pageDe: 10 });
    const m = messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] });
    ordinaire.recus.push(m);
    patient.recus.push(m);
    const frappe = fauxFrappeDeReleve();
    const moyens = moyensDeReleve(clientGraph("jeton-valide", ordinaire.transport), frappe.pour(COMPTE), BOITE, clientGraph("jeton-valide", patient.transport));
    const bilan = await executerReleve(moyens, { curseur: 0 }, 20);
    assert.deepEqual([bilan.copies, bilan.pieces], [1, 1]);
    assert.deepEqual(patient.journal, ["GET /me/messages/AAMk-0001/attachments/p1"]);
    assert.deepEqual(ordinaire.journal, ["GET /me/mailFolders/inbox/messages", "GET /me/messages/AAMk-0001/attachments"]);
    // Le vrai client patient attend quatre-vingt-dix secondes ; l'ordinaire, vingt.
    const graph = readFileSync(path.join(import.meta.dirname, "../src/lib/microsoft365/graph.ts"), "utf8");
    assert.match(graph, /const transportReel: Transport = transportDe\(20_000\);/);
    assert.match(graph, /export const transportPatient: Transport = transportDe\(90_000\);/);
    const service = readFileSync(path.join(import.meta.dirname, "../src/lib/mail/releve-service.ts"), "utf8");
    assert.match(service, /graphPatient: \(jeton\) => clientGraph\(jeton, transportPatient\),/);
    // Et la passe le remet bien à la relève, avec le jeton du titulaire.
    assert.match(service, /moyensDeReleve\(moyens\.graph\(rendu\.jeton\), await moyens\.frappe\(tenantId, c\.compteFrappe\), c\.adresse, moyens\.graphPatient\?\.\(rendu\.jeton\)\)/);
  });

  test("⚠️  une panne de Microsoft sur une pièce n'est PAS « elle a disparu » : la passe s'arrête, rien n'est noté « non copié »", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] }));
    b.graph.forcer({ statut: 503, corps: null, attendreS: null }, (appel) => appel.endsWith("/attachments/p1"));
    await assert.rejects(b.releve(), (err: unknown) => err instanceof ReleveInterrompue && err.cause instanceof ErreurDeFournisseur && err.cause.nature === "panne");
    assert.equal(b.copies().length, 0);
  });
});

describe("⚠️  jamais une boîte bloquée par UN message", () => {
  test("Frappe refuse un message pour de bon : une fiche de renvoi prend sa place, et la suite passe", async () => {
    const b = banc();
    b.frappe.refuseLeMessage.add(idDe(2));
    b.graph.recus.push(messageRecu(1), messageRecu(2, { subject: "Objet que Frappe refuse" }), messageRecu(3));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.aLireDansOutlook, bilan.curseur], [2, 1, T(3)]);
    const renvoi = b.copies().find((m) => m.identifiant === idDe(2))!;
    assert.equal(renvoi.objet, OBJET_DE_RENVOI);
    assert.equal(renvoi.recuLe, T(2), "à l'heure de sa réception : on sait lequel chercher dans Outlook");
    // RIEN du message n'entre dans la fiche : c'est peut-être son contenu que Frappe refuse.
    assert.equal(/Objet que Frappe refuse|claire@/.test(JSON.stringify(renvoi)), false);
    // Et elle porte l'identifiant du message : la passe suivante ne s'y arrête plus.
    const encore = await b.releve(0);
    assert.deepEqual([encore.copies, encore.aLireDansOutlook, encore.dejaLa], [0, 0, 3]);
  });

  test("un message à pièces que Frappe refuse en entier : même sort, et aucune pièce n'est remise à Frappe", async () => {
    const b = banc();
    b.frappe.refuseLeMessage.add(idDe(1));
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] }));
    const bilan = await b.releve();
    assert.deepEqual([bilan.copies, bilan.aLireDansOutlook, bilan.pieces], [0, 1, 0]);
    assert.equal(b.frappe.journal.some((l) => l.startsWith("joindre")), false);
  });

  test("⚠️  si la fiche de renvoi est refusée elle aussi, ce n'est plus le message qui est en cause : la passe S'ARRÊTE, devant lui", async () => {
    const b = banc();
    b.frappe.refuseLeMessage.add(idDe(2));
    b.frappe.refuseLeRenvoi = true;
    b.graph.recus.push(messageRecu(1), messageRecu(2), messageRecu(3));
    await assert.rejects(b.releve(), (err: unknown) => {
      assert.ok(err instanceof ReleveInterrompue);
      assert.ok(err.cause instanceof RefusDefinitif);
      assert.deepEqual([err.bilan.copies, err.bilan.curseur], [1, T(1)]);
      return true;
    });
    assert.equal(b.copies().length, 1, "le message 3 n'a pas été copié par-dessus un site qui refuse tout");
  });

  test("une fiche de renvoi compte dans le budget : c'est du travail fait", async () => {
    const b = banc();
    for (let n = 1; n <= 5; n++) {
      b.graph.recus.push(messageRecu(n));
      b.frappe.refuseLeMessage.add(idDe(n));
    }
    const bilan = await b.releve(0, 3);
    assert.deepEqual([bilan.aLireDansOutlook, bilan.encore], [3, true]);
  });
});

describe("les pannes : ce qui a été fait reste fait", () => {
  test("Microsoft ne répond pas : la passe s'interrompt sans rien avoir écrit, et dit pourquoi", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1));
    b.graph.forcer({ statut: 503, corps: null, attendreS: null });
    await assert.rejects(b.releve(T(1)), (err: unknown) => {
      assert.ok(err instanceof ReleveInterrompue);
      assert.ok(err.cause instanceof ErreurDeFournisseur && err.cause.nature === "panne");
      assert.deepEqual([err.bilan.copies, err.bilan.curseur], [0, T(1)]);
      return true;
    });
  });

  test("la nature du refus de Microsoft arrive intacte à qui décide : l'autorisation retirée, le jeton refusé", async () => {
    for (const [reponse, nature] of [[ACCES_REFUSE, "droit"], [JETON_REFUSE, "jeton"]] as const) {
      const b = banc();
      b.graph.forcer(reponse);
      await assert.rejects(b.releve(), (err: unknown) => err instanceof ReleveInterrompue && err.cause instanceof ErreurDeFournisseur && err.cause.nature === nature, nature);
    }
  });

  test("Frappe tombe au troisième message : deux sont copiés, le curseur est au deuxième", async () => {
    const b = banc();
    for (let n = 1; n <= 5; n++) b.graph.recus.push(messageRecu(n));
    b.frappe.panne("creer", new FrappeWriteError("Frappe a répondu 502", 502, true), (id) => id === idDe(3));
    await assert.rejects(b.releve(), (err: unknown) => {
      assert.ok(err instanceof ReleveInterrompue);
      assert.deepEqual([err.bilan.copies, err.bilan.curseur], [2, T(2)]);
      return true;
    });
  });
});

describe("le fil : une réponse retrouve le message auquel elle répond", () => {
  const reponse = (n: number, enTetes: Array<{ name: string; value: string }>) => messageRecu(n, { subject: "RE: Votre devis", internetMessageHeaders: enTetes });

  test("⚠️  la réponse à un message parti de NØDE OS se range sur le même document", async () => {
    const b = banc();
    const envoye = b.frappe.poser({ identifiant: "devis-42@atelier-essai.fr", doctype: "Quotation", document: "SAL-QTN-2026-00042" });
    b.graph.recus.push(reponse(1, [{ name: "In-Reply-To", value: "<devis-42@atelier-essai.fr>" }]));
    await b.releve();
    assert.deepEqual(b.copies()[0].parent, { nom: envoye, doctype: "Quotation", document: "SAL-QTN-2026-00042" });
  });

  test("celui que nomme « In-Reply-To » d'abord ; à défaut, le plus RÉCENT de « References »", async () => {
    const b = banc();
    const ancien = b.frappe.poser({ identifiant: "ancien@atelier-essai.fr", doctype: "Quotation", document: "Q-1" });
    const recent = b.frappe.poser({ identifiant: "recent@atelier-essai.fr", doctype: "Quotation", document: "Q-2" });
    b.graph.recus.push(
      reponse(1, [{ name: "References", value: "<ancien@atelier-essai.fr> <recent@atelier-essai.fr> <inconnu@ailleurs.example>" }]),
      reponse(2, [
        { name: "references", value: "<recent@atelier-essai.fr>" },
        { name: "IN-REPLY-TO", value: "<ancien@atelier-essai.fr>" },
      ]),
    );
    await b.releve();
    const [un, deux] = b.copies();
    assert.equal(un.parent?.nom, recent);
    assert.equal(deux.parent?.nom, ancien);
  });

  test("une réponse à un message que le site ne connaît pas arrive quand même, sans fil — et un message ordinaire ne demande rien à Frappe", async () => {
    const b = banc();
    b.graph.recus.push(reponse(1, [{ name: "In-Reply-To", value: "<jamais-vu@ailleurs.example>" }]), messageRecu(2));
    const bilan = await b.releve();
    assert.equal(bilan.copies, 2);
    assert.deepEqual(b.copies().map((m) => m.parent), [null, null]);
    assert.equal(b.frappe.journal.filter((l) => l.startsWith("parent")).length, 1, "une seule recherche : celle du message qui cite quelque chose");
  });
});

describe("⚠️  le rattrapage : ce qui est ENTRÉ dans la boîte sans être neuf", () => {
  test("un message sorti du courrier indésirable, daté d'avant le curseur : aucune passe ne le voit, le rattrapage le copie", async () => {
    const b = banc();
    for (const n of [1, 2, 30]) b.graph.recus.push(messageRecu(n));
    const passe = await b.releve();
    // Reçu à 9 h 10, classé indésirable ; la personne vient de le remettre dans sa boîte de réception.
    b.graph.recus.push(messageRecu(10, { subject: "RE: Votre devis" }));
    assert.equal((await b.releve(passe.curseur)).copies, 0, "la passe ordinaire ne le voit pas : il est loin derrière le curseur");
    const bilan = await b.rattrapage({ curseur: passe.curseur });
    assert.deepEqual([bilan.copies, bilan.dejaLa, bilan.encore, bilan.curseur], [1, 3, false, passe.curseur]);
    const repeche = b.copies().find((m) => m.identifiant === idDe(10))!;
    assert.deepEqual([repeche.objet, repeche.recuLe], ["RE: Votre devis", T(10)], "copié EN ENTIER, à sa date d'origine");
    assert.match(repeche.html ?? "", /Bonjour, message 10/);
  });

  test("il survole SANS les textes, et ne lit en entier que ce qui manque", async () => {
    const b = banc({ pageDe: 100 });
    for (let n = 1; n <= 12; n++) b.graph.recus.push(messageRecu(n));
    const passe = await b.releve();
    b.graph.recus.push(messageRecu(5 + 0.5));
    b.graph.journal.length = 0;
    b.frappe.journal.length = 0;
    await b.rattrapage({ curseur: passe.curseur });
    assert.deepEqual(b.graph.journal, ["GET /me/mailFolders/inbox/messages", "GET /me/messages/AAMk-05.5"], "un survol, puis LE message qui manquait");
    assert.deepEqual(b.frappe.journal.filter((l) => l.startsWith("connus")), ["connus 13"], "une seule question à Frappe pour treize messages");
    assert.equal(LOT_DE_CONNUS, 50);
  });

  test("ce que la passe n'a pas encore atteint n'est pas « manquant » : le rattrapage ne regarde que DERRIÈRE le curseur", async () => {
    const b = banc();
    for (let n = 1; n <= 6; n++) b.graph.recus.push(messageRecu(n));
    const passe = await b.releve(0, 3);
    assert.equal(passe.curseur, T(3));
    const bilan = await b.rattrapage({ curseur: passe.curseur });
    assert.equal(bilan.copies, 0, "les messages 4 à 6 attendent la passe, dans l'ordre");
    assert.equal(b.copies().length, 3);
  });

  test("il ne remonte pas plus loin que son point de départ, et son budget borne ce qu'il copie", async () => {
    const b = banc();
    for (const n of [1, 2, 3, 4, 5, 60]) b.graph.recus.push(messageRecu(n));
    b.frappe.poser({ identifiant: idDe(60), compte: COMPTE });
    const borne = await b.rattrapage({ depuis: T(4), curseur: T(60) });
    assert.deepEqual(b.copies().map((m) => m.identifiant).sort(), [idDe(4), idDe(5), idDe(60)].sort(), "rien d'antérieur au départ");
    assert.equal(borne.copies, 2);

    const c = banc();
    for (const n of [1, 2, 3, 4, 5, 60]) c.graph.recus.push(messageRecu(n));
    const serre = await c.rattrapage({ curseur: T(60) }, 2);
    assert.deepEqual([serre.copies, serre.encore], [2, true]);
    assert.deepEqual(c.copies().map((m) => m.identifiant), [idDe(1), idDe(2)], "les plus anciens d'abord");
  });

  test("un message reparti entre le survol et sa lecture : rien à copier, et rien ne casse", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(2));
    b.graph.forcer(INTROUVABLE, (appel) => appel === "GET /me/messages/AAMk-0001");
    const bilan = await b.rattrapage({ curseur: T(5) });
    assert.deepEqual([bilan.copies, b.copies().map((m) => m.identifiant)], [1, [idDe(2)]]);
  });

  test("ni un brouillon, ni un message qu'on s'est envoyé : les mêmes gardes que la passe", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { isDraft: true }), messageRecu(2, { from: { emailAddress: { address: BOITE } } }), messageRecu(3));
    const bilan = await b.rattrapage({ curseur: T(5) });
    assert.deepEqual([bilan.copies, b.copies().map((m) => m.identifiant)], [1, [idDe(3)]]);
  });

  test("une copie restée en chemin n'est pas « connue » : le rattrapage la refait", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { hasAttachments: true, pieces: [fichier("p1", "a.pdf")] }));
    b.frappe.poser({ identifiant: `${PREFIXE_EN_COURS}${idDe(1)}`, compte: COMPTE });
    const bilan = await b.rattrapage({ curseur: T(5) });
    assert.deepEqual([bilan.copies, bilan.pieces], [1, 1]);
    assert.deepEqual(b.copies().map((m) => m.identifiant), [idDe(1)]);
  });

  test("une panne l'interrompt comme une passe : ce qui est copié le reste", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1), messageRecu(2));
    b.frappe.panne("creer", new FrappeWriteError("panne", 503, true), (id) => id === idDe(2));
    await assert.rejects(b.rattrapage({ curseur: T(5) }), (err: unknown) => err instanceof ReleveInterrompue && err.bilan.copies === 1);
  });

  test("ses bornes : trois jours, cinq cents messages", () => {
    assert.equal(FENETRE_DE_RATTRAPAGE_MS, 72 * 3_600_000);
    assert.equal(SURVOL_MAX, 500);
  });
});

describe("ce qui est dit — dans le message, et à l'écran", () => {
  test("les notes sont SIGNÉES, et accordées", () => {
    assert.deepEqual(notesDeCopie({ tronque: false, nonCopiees: 0 }), []);
    // Sans dire pourquoi — trop lourde, refusée, pas arrivée à temps : la phrase reste vraie dans tous les cas.
    assert.equal(notesDeCopie({ tronque: false, nonCopiees: 1 })[0], "1 pièce jointe de ce message n'a pas pu être copiée. Vous la retrouvez dans Outlook.");
    assert.equal(notesDeCopie({ tronque: false, nonCopiees: 2 })[0], "2 pièces jointes de ce message n'ont pas pu être copiées. Vous les retrouvez dans Outlook.");
    assert.equal(notesDeCopie({ tronque: true, nonCopiees: 2 }).length, 2);
    const html = corpsACopier({ html: "<p>Bonjour</p>", texte: null, tronque: true }, 0).html!;
    assert.ok(html.startsWith("<p>Bonjour</p><hr>"));
    assert.match(html, /— NØDE OS : ce message était trop long, sa fin n'a pas été copiée\. Il est entier dans Outlook\./);
  });

  test("un message en texte brut reçoit sa note en texte ; sans rien à dire, rien n'est ajouté", () => {
    assert.deepEqual(corpsACopier({ html: null, texte: "Bonjour", tronque: false }, 0), { html: null, texte: "Bonjour" });
    const avec = corpsACopier({ html: null, texte: "Bonjour", tronque: false }, 1);
    assert.equal(avec.html, null);
    assert.match(avec.texte ?? "", /^Bonjour\n\n— NØDE OS : 1 pièce jointe/);
    // Un message sans aucun texte, dont une pièce manque : la note tient lieu de texte.
    assert.match(corpsACopier({ html: null, texte: null, tronque: false }, 1).texte ?? "", /^\n\n— NØDE OS/);
  });

  test("un texte démesuré est coupé à la relève, et le message le dit", async () => {
    const b = banc();
    b.graph.recus.push(messageRecu(1, { body: { contentType: "html", content: `<p>${"a".repeat(TEXTE_MAX + 50)}</p>` } }));
    await b.releve();
    const [m] = b.copies();
    assert.match(m.html ?? "", /trop long/);
    assert.ok((m.html ?? "").length < TEXTE_MAX + 400);
  });

  test("⚠️  la fiche de renvoi ne porte RIEN du message, sinon l'heure de sa réception", () => {
    const f = ficheDeRenvoi({ identifiant: "x@y", recuLe: T(7) });
    assert.deepEqual([f.objet, f.expediteur, f.expediteurNom, f.destinataires, f.copies, f.texte, f.parent, f.recuLe], [OBJET_DE_RENVOI, "", null, [], [], null, null, T(7)]);
    assert.match(f.html ?? "", /n'a pas pu être copié ici\. Il est dans Outlook\./);
  });

  test("la phrase de l'écran : ce qui a été fait, puis ce qui ne l'a pas été", () => {
    const base = { copies: 0, piecesNonCopiees: 0, illisibles: 0, aLireDansOutlook: 0, encore: false };
    assert.equal(phraseDuBilan(base), "Aucun nouveau message.");
    assert.equal(phraseDuBilan({ ...base, copies: 1 }), "1 message copié.");
    assert.equal(phraseDuBilan({ ...base, copies: 8, encore: true }), "8 messages copiés ; la relève continue.");
    assert.equal(
      phraseDuBilan({ copies: 3, piecesNonCopiees: 1, aLireDansOutlook: 2, illisibles: 1, encore: false }),
      "3 messages copiés. 1 pièce jointe non copiée, 2 messages à lire dans Outlook, 1 message illisible.",
    );
    // Elle tient dans la colonne qui la garde.
    assert.ok(phraseDuBilan({ copies: 99999, piecesNonCopiees: 99999, aLireDansOutlook: 99999, illisibles: 99999, encore: true }).length <= 300);
  });

  test("les budgets : vingt messages par tour en fond, huit quand la personne attend", () => {
    assert.deepEqual([BUDGET, BUDGET_A_L_ECRAN], [20, 8]);
  });
});
