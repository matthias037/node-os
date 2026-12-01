import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ADRESSES_MAX, adressesDuDocument, concerne, rechercheParAdresses, reunir } from "@/lib/mail/echanges";

/**
 * « Est-ce que sur le CRM, quand on clique sur une piste, on a le suivi des
 *  mails qui ont déjà été échangés ? » — le propriétaire, 15/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. ⚠️  UNE ADRESSE N'OUVRE JAMAIS UNE BOÎTE. Le filtre par boîtes permises
 *      est en ET ; les adresses en OU. Inversé, la fiche d'un client montrerait
 *      ce qu'il a écrit dans la boîte personnelle du Dirigeant — à tout salarié
 *      qui peut ouvrir la fiche. (Mesuré sur un vrai Frappe : la bonne adresse
 *      dans une boîte non permise ne rend rien.)
 *
 *   2. ⚠️  L'ADRESSE EXACTE. Le motif `LIKE` n'est pas échappé (Frappe double
 *      les antislashs) : « jean_dupont@ » y attrape « jeanXdupont@ ». La
 *      relecture ne garde que l'adresse écrite.
 */

describe("les adresses d'une fiche", () => {
  test("une piste, une affaire et ses interlocuteurs, un contact et toutes ses adresses, un client", () => {
    assert.deepEqual(adressesDuDocument("CRM Lead", { email: " Paul.Leroy@Exemple.fr " }), ["paul.leroy@exemple.fr"]);
    assert.deepEqual(
      adressesDuDocument("CRM Deal", {
        email: "achats@client.fr",
        contacts: [{ email: "paul@client.fr" }, { email: "ACHATS@client.fr" }, { email: "" }, {}],
      }),
      ["achats@client.fr", "paul@client.fr"],
    );
    assert.deepEqual(adressesDuDocument("Contact", { email_id: "a@x.fr", email_ids: [{ email_id: "a@x.fr" }, { email_id: "b@x.fr" }] }), ["a@x.fr", "b@x.fr"]);
    assert.deepEqual(adressesDuDocument("Customer", { email_id: "compta@client.fr" }), ["compta@client.fr"]);
    assert.deepEqual(adressesDuDocument("Supplier", { email_id: "ventes@fournisseur.fr" }), ["ventes@fournisseur.fr"]);
  });

  test("un devis, une facture : aucune adresse — la fiche ne montre que ce qui lui est rattaché", () => {
    assert.deepEqual(adressesDuDocument("Quotation", { contact_email: "a@x.fr" }), []);
    assert.deepEqual(adressesDuDocument("Sales Invoice", { contact_email: "a@x.fr" }), []);
  });

  test("ce qui n'est pas une adresse est écarté ; au-delà de la borne, on s'arrête", () => {
    assert.deepEqual(adressesDuDocument("CRM Lead", { email: "pas une adresse" }), []);
    assert.deepEqual(adressesDuDocument("CRM Lead", { email: 42 }), []);
    assert.deepEqual(adressesDuDocument("CRM Lead", null), []);
    assert.deepEqual(adressesDuDocument("CRM Lead", { email: "Paul <paul@x.fr>" }), []);
    const beaucoup = { email_id: "0@x.fr", email_ids: Array.from({ length: 30 }, (_, i) => ({ email_id: `${i + 1}@x.fr` })) };
    assert.equal(adressesDuDocument("Contact", beaucoup).length, ADRESSES_MAX);
  });
});

describe("la recherche chez Frappe", () => {
  test("⚠️  les boîtes permises en ET, les adresses en OU — jamais l'inverse", () => {
    const { filters, orFilters } = rechercheParAdresses(["Contact", "Paul"], ["a@x.fr", "b@x.fr"]);
    assert.deepEqual(filters, [
      ["communication_type", "=", "Communication"],
      ["communication_medium", "=", "Email"],
      ["email_account", "in", ["Contact", "Paul"]],
      ["email_status", "not in", ["Trash", "Spam"]],
    ]);
    assert.equal(orFilters.length, 6);
    assert.ok(orFilters.every((f) => (f as unknown[])[0] !== "email_account"), "aucune boîte dans le OU");
    assert.deepEqual(orFilters.slice(0, 3), [
      ["sender", "like", "%a@x.fr%"],
      ["recipients", "like", "%a@x.fr%"],
      ["cc", "like", "%a@x.fr%"],
    ]);
  });

  test("⚠️  le code de la messagerie ne cherche pas sans boîte permise, ni sans adresse", () => {
    const source = readFileSync(new URL("../src/lib/mail/messages.ts", import.meta.url), "utf8");
    const corps = source.slice(source.indexOf("export async function messagesDesAdresses"));
    assert.match(corps, /if \(adresses\.length === 0\) return \[\];/);
    assert.match(corps, /const comptes = await comptesAutorises\(tenantId, acces\);\n\s+if \(comptes\.length === 0\) return \[\];/);
    assert.match(corps, /\.filter\(\(l\) => concerne\(l, adresses\)\)/);
  });
});

describe("l'adresse exacte", () => {
  test("dans l'expéditeur, les destinataires ou la copie, sous toutes ses écritures", () => {
    assert.equal(concerne({ sender: "paul@x.fr" }, ["paul@x.fr"]), true);
    assert.equal(concerne({ sender: "PAUL@X.FR" }, ["paul@x.fr"]), true);
    assert.equal(concerne({ recipients: "Marie <marie@y.fr>, Paul Leroy <paul@x.fr>" }, ["paul@x.fr"]), true);
    assert.equal(concerne({ recipients: "marie@y.fr; paul@x.fr." }, ["paul@x.fr"]), true);
    assert.equal(concerne({ cc: '"Leroy, Paul" <paul@x.fr>' }, ["paul@x.fr"]), true);
  });

  test("⚠️  ce que le motif LIKE attrape à tort est écarté", () => {
    // `_` est un joker : « jean_dupont » attrape « jeanXdupont ».
    assert.equal(concerne({ sender: "jeanxdupont@x.fr" }, ["jean_dupont@x.fr"]), false);
    // Une adresse qui en CONTIENT une autre n'est pas elle.
    assert.equal(concerne({ sender: "repaul@x.fr" }, ["paul@x.fr"]), false);
    assert.equal(concerne({ sender: "paul@x.fr.exemple.net" }, ["paul@x.fr"]), false);
    assert.equal(concerne({ sender: null, recipients: undefined, cc: 3 }, ["paul@x.fr"]), false);
  });
});

describe("les deux sources réunies", () => {
  test("sans doublon, les plus récents d'abord, bornées", () => {
    const m = (id: string, date: string) => ({ id, date });
    const rattaches = [m("a", "2026-10-10 09:00:00"), m("b", "2026-10-12 09:00:00")];
    const parAdresse = [m("b", "2026-10-12 09:00:00"), m("c", "2026-10-14 09:00:00"), m("d", "2026-10-01 09:00:00")];
    assert.deepEqual(reunir(rattaches, parAdresse, 30).map((x) => x.id), ["c", "b", "a", "d"]);
    assert.deepEqual(reunir(rattaches, parAdresse, 2).map((x) => x.id), ["c", "b"]);
  });
});
