import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  adresseNette,
  domaineDEntreprise,
  domaineDe,
  epaisseurDuLien,
  liensDesPistes,
  lienVif,
  resumeDuLien,
} from "@/lib/crm/liens-carte";
import { compterEchanges } from "@/lib/crm/echanges-carte";

describe("les liens de la carte du CRM (19/10/2026)", () => {
  test("adresses et domaines lus proprement ; les messageries grand public ne sont pas des entreprises", () => {
    assert.equal(adresseNette("Jean Dupont <Jean.Dupont@Acier-Normand.FR>"), "jean.dupont@acier-normand.fr");
    assert.equal(adresseNette("pas une adresse"), null);
    assert.equal(domaineDe("https://www.acier-normand.fr/contact"), "acier-normand.fr");
    assert.equal(domaineDe("compta@acier-normand.fr"), "acier-normand.fr");
    assert.equal(domaineDEntreprise("jean@gmail.com"), null);
    assert.equal(domaineDEntreprise("jean@orange.fr"), null);
    assert.equal(domaineDEntreprise("jean@acier-normand.fr"), "acier-normand.fr");
  });

  test("relié par l'adresse exacte, sinon par le domaine de l'adresse ou du site ; jamais par gmail", () => {
    const pistes = [
      { name: "P1", email: "achats@acier-normand.fr" },
      { name: "P2", email: "", website: "https://www.bois-du-bessin.fr" },
      { name: "P3", email: "artisan@gmail.com" },
      { name: "P4", email: "rien@inconnu.fr" },
    ];
    const echanges = [
      { adresse: "achats@acier-normand.fr", recus: 2, envoyes: 1, dernier: "2026-10-15" },
      { adresse: "compta@bois-du-bessin.fr", recus: 1, envoyes: 0, dernier: "2026-09-01" },
      { adresse: "autre@gmail.com", recus: 5, envoyes: 5, dernier: "2026-10-18" },
    ];
    const liens = liensDesPistes(pistes, echanges);
    assert.deepEqual(liens.map((l) => [l.piste, l.par, l.recus, l.envoyes]), [
      ["P1", "adresse", 2, 1],
      ["P2", "domaine", 1, 0],
    ]);
  });

  test("le trait : plus épais avec les échanges, en couleur si la piste a écrit ces trente derniers jours", () => {
    assert.equal(epaisseurDuLien({ recus: 1, envoyes: 0 }), 2);
    assert.equal(epaisseurDuLien({ recus: 3, envoyes: 1 }), 4);
    assert.equal(epaisseurDuLien({ recus: 500, envoyes: 500 }), 6);
    assert.equal(lienVif({ recus: 1, dernier: "2026-10-01" }, "2026-10-19"), true);
    assert.equal(lienVif({ recus: 1, dernier: "2026-08-01" }, "2026-10-19"), false);
    assert.equal(lienVif({ recus: 0, dernier: "2026-10-18" }, "2026-10-19"), false, "vous seul avez écrit : pas un retour");
    assert.equal(resumeDuLien({ recus: 3, envoyes: 1, dernier: "2026-10-12", par: "domaine" }), "3 reçus, 1 envoyé · dernier le 12/10/2026 · par son entreprise");
  });

  test("le décompte du courrier : reçus par l'expéditeur, envoyés par destinataire et copie, sans nos propres adresses", () => {
    const e = compterEchanges(
      [
        { sender: "Jean <jean@acier-normand.fr>", recipients: "contact@node-tech.eu", cc: null, sent_or_received: "Received", communication_date: "2026-10-10 09:00:00" },
        { sender: "contact@node-tech.eu", recipients: "jean@acier-normand.fr, contact@node-tech.eu", cc: "compta@acier-normand.fr", sent_or_received: "Sent", communication_date: "2026-10-12 10:00:00" },
      ],
      new Set(["contact@node-tech.eu"]),
    );
    assert.deepEqual(
      e.map((x) => [x.adresse, x.recus, x.envoyes, x.dernier]).sort(),
      [
        ["compta@acier-normand.fr", 0, 1, "2026-10-12"],
        ["jean@acier-normand.fr", 1, 1, "2026-10-12"],
      ],
    );
  });

  test("au droit des boîtes : le courrier n'est lu que dans les boîtes autorisées", () => {
    const src = readFileSync(new URL("../src/lib/crm/echanges-carte.ts", import.meta.url), "utf8");
    assert.match(src, /const comptes = await comptesAutorises\(tenantId, acces\);/);
    assert.match(src, /\["email_account", "in", comptes\]/);
  });
  test("un message RATTACHÉ à la piste la relie, même sans adresse sur sa fiche (envois du 19/10/2026)", () => {
    const e = compterEchanges(
      [
        { sender: "contact@node-tech.eu", recipients: "nump14@orange.fr", cc: null, sent_or_received: "Sent", communication_date: "2026-10-19 11:40:00", reference_doctype: "CRM Lead", reference_name: "CRM-LEAD-00189" },
        { sender: "nump14@orange.fr", recipients: "contact@node-tech.eu", cc: null, sent_or_received: "Received", communication_date: "2026-10-20 08:00:00", reference_doctype: "CRM Lead", reference_name: "CRM-LEAD-00189" },
        { sender: "contact@node-tech.eu", recipients: "x@ailleurs.fr", cc: null, sent_or_received: "Sent", communication_date: "2026-10-19 11:41:00", reference_doctype: "Quotation", reference_name: "DEV-1" },
      ],
      new Set(["contact@node-tech.eu"]),
    );
    const liens = liensDesPistes(
      [
        { name: "CRM-LEAD-00189", email: "" },
        { name: "DEV-1", email: "" },
        { name: "P-AUTRE", email: "nump14@orange.fr" },
      ],
      e,
    );
    assert.deepEqual(liens.map((l) => [l.piste, l.par, l.recus, l.envoyes, l.dernier]), [
      ["CRM-LEAD-00189", "fiche", 1, 1, "2026-10-20"],
      ["P-AUTRE", "adresse", 1, 1, "2026-10-20"],
    ]);
  });
});
