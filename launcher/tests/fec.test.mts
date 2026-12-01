import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  COLONNES_FEC,
  controlerFec,
  lignesFec,
  nomFichierFec,
  numeroCompteFec,
  serialiserFec,
  veille,
  type CompteFec,
  type EntreesFec,
} from "@/lib/erp/fec";

/**
 * Le FEC (article A. 47 A-1 du LPF), relu contre le texte le 21/10/2026.
 *
 * Quatre exigences n'étaient pas tenues : l'ordre de VALIDATION, la
 * numérotation CONTINUE, les écritures de REPRISE des soldes en tête, et une
 * lecture par tranches à l'ordre non total. Chaque test ci-dessous en garde une.
 */

const comptes = new Map<string, CompteFec>([
  ["4111 - Clients - DEMO", { numero: "4111", libelle: "Clients", bilan: true }],
  ["5121 - Banque - DEMO", { numero: "5121", libelle: "Banque", bilan: true }],
  ["445720 - TVA collectée - DEMO", { numero: "445720", libelle: "TVA collectée", bilan: true }],
  ["706 - Prestations - DEMO", { numero: "706", libelle: "Prestations de services", bilan: false }],
  ["37 - Stocks - DEMO", { numero: "37", libelle: "Stocks de marchandises", bilan: true }],
  ["129 - Perte - DEMO", { numero: "129", libelle: "Résultat de l'exercice - perte", bilan: true }],
]);

const gl = (
  voucher_no: string,
  creation: string,
  account: string,
  debit: number,
  credit: number,
  extra: Record<string, unknown> = {},
) => ({
  name: `${voucher_no}-${account}-${debit}-${credit}`,
  voucher_type: voucher_no.startsWith("PE") ? "Payment Entry" : "Sales Invoice",
  voucher_no,
  posting_date: creation.slice(0, 10),
  creation,
  account,
  debit,
  credit,
  remarks: "Aucune Remarque",
  ...extra,
});

/** Une facture : client au débit, produit et TVA au crédit. */
const facture = (no: string, creation: string, ht: number, extra: Record<string, unknown> = {}) => [
  gl(no, creation, "4111 - Clients - DEMO", ht * 1.2, 0, { party: "Atelier du Pont", party_type: "Customer", ...extra }),
  gl(no, creation, "706 - Prestations - DEMO", 0, ht, extra),
  gl(no, creation, "445720 - TVA collectée - DEMO", 0, ht * 0.2, extra),
];

const base = (partiel: Partial<EntreesFec>): EntreesFec => ({
  debut: "2026-01-01",
  fin: "2026-12-31",
  debutPrecedent: "2025-01-01",
  devise: "EUR",
  comptes,
  ecritures: [],
  soldesAnciens: [],
  soldesPrecedent: [],
  ...partiel,
});

describe("FEC : ordre et numérotation", () => {
  test("les écritures suivent l'ordre de VALIDATION, pas la date comptable, et sont numérotées 1, 2, 3", () => {
    const lignes = lignesFec(
      base({
        ecritures: [
          // Saisie le 10 mars, datée du 15 janvier : validée APRÈS celle du 2 mars.
          ...facture("SINV-2", "2026-03-10 09:00:00", 100).map((l) => ({ ...l, posting_date: "2026-01-15" })),
          ...facture("SINV-1", "2026-03-02 08:00:00", 50),
        ],
      }),
    );
    assert.deepEqual(
      lignes.map((l) => [l[2], l[8]]),
      [
        ["1", "SINV-1"],
        ["1", "SINV-1"],
        ["1", "SINV-1"],
        ["2", "SINV-2"],
        ["2", "SINV-2"],
        ["2", "SINV-2"],
      ],
    );
    // ValidDate = jour de validation ; EcritureDate = date comptable.
    assert.equal(lignes[3]![3], "20260115");
    assert.equal(lignes[3]![15], "20260310");
  });

  test("le numéro de la pièce ERPNext va en PieceRef, jamais en EcritureNum", () => {
    const [l] = lignesFec(base({ ecritures: facture("ACC-SINV-2026-00104", "2026-02-01 10:00:00", 10) }));
    assert.equal(l![2], "1");
    assert.equal(l![8], "ACC-SINV-2026-00104");
  });

  test("les lignes d'une même pièce restent ensemble même si leurs créations s'entrecroisent", () => {
    const a = facture("SINV-A", "2026-02-01 10:00:00.000001", 10);
    const b = facture("SINV-B", "2026-02-01 10:00:00.000002", 20);
    const lignes = lignesFec(base({ ecritures: [a[0]!, b[0]!, a[1]!, b[1]!, a[2]!, b[2]!] }));
    assert.deepEqual(lignes.map((l) => l[8]), ["SINV-A", "SINV-A", "SINV-A", "SINV-B", "SINV-B", "SINV-B"]);
    assert.deepEqual(controlerFec(lignes, "2026-01-01", "2026-12-31"), []);
  });
});

describe("FEC : reprise des soldes (à-nouveaux)", () => {
  test("sans historique, pas d'écriture de reprise", () => {
    const lignes = lignesFec(base({ ecritures: facture("SINV-1", "2026-02-01 10:00:00", 10) }));
    assert.ok(lignes.every((l) => l[0] !== "AN"));
  });

  test("les comptes de bilan reprennent leur solde, tiers par tiers, sous le numéro 1, équilibrés", () => {
    const lignes = lignesFec(
      base({
        soldesAnciens: [
          { name: "", account: "4111 - Clients - DEMO", party: "Atelier du Pont", debit: 1200, credit: 0 },
          { name: "", account: "706 - Prestations - DEMO", party: null, debit: 0, credit: 1000 },
          { name: "", account: "445720 - TVA collectée - DEMO", party: null, debit: 0, credit: 200 },
        ],
        soldesPrecedent: [
          { name: "", account: "5121 - Banque - DEMO", party: null, debit: 600, credit: 0 },
          { name: "", account: "4111 - Clients - DEMO", party: "Atelier du Pont", debit: 0, credit: 600 },
          { name: "", account: "706 - Prestations - DEMO", party: null, debit: 0, credit: 0.1 },
          { name: "", account: "5121 - Banque - DEMO", party: null, debit: 0.1, credit: 0 },
        ],
        ecritures: facture("SINV-1", "2026-02-01 10:00:00", 10),
      }),
    );
    const an = lignes.filter((l) => l[0] === "AN");
    assert.ok(an.length >= 3);
    assert.ok(an.every((l) => l[2] === "1" && l[3] === "20260101" && l[15] === "20260101"));
    // Le client garde ce qu'il doit, à son nom.
    assert.ok(an.some((l) => l[4] === "4111" && l[6] === "Atelier du Pont" && l[11] === "600,00"));
    // Le résultat de l'exercice précédent (0,10 de produit) : un bénéfice, en 120.
    assert.ok(an.some((l) => l[4] === "120" && l[12] === "0,10"));
    // Les plus anciens : report à nouveau créditeur, 110.
    assert.ok(an.some((l) => l[4] === "110" && l[12] === "1000,00"));
    // Les écritures de l'exercice viennent après, à partir de 2.
    assert.equal(lignes.find((l) => l[0] === "VE")![2], "2");
    assert.deepEqual(controlerFec(lignes, "2026-01-01", "2026-12-31"), []);
  });

  test("une perte prend le libellé du compte 129 du plan du client", () => {
    const lignes = lignesFec(
      base({
        soldesPrecedent: [
          { name: "", account: "706 - Prestations - DEMO", party: null, debit: 50, credit: 0 },
          { name: "", account: "5121 - Banque - DEMO", party: null, debit: 0, credit: 50 },
        ],
      }),
    );
    const perte = lignes.find((l) => l[4] === "129");
    assert.equal(perte![5], "Résultat de l'exercice - perte");
    assert.equal(perte![11], "50,00");
  });

  test("une pièce d'ouverture saisie dans ERPNext va au journal des à-nouveaux", () => {
    const [l] = lignesFec(base({ ecritures: facture("SINV-O", "2026-01-01 08:00:00", 10, { is_opening: "Yes" }) }));
    assert.equal(l![0], "AN");
  });
});

describe("FEC : zones", () => {
  test("montants en centimes : ni flottant, ni séparateur de milliers, virgule décimale", () => {
    const lignes = lignesFec(
      base({
        ecritures: [
          gl("PE-1", "2026-02-01 10:00:00", "5121 - Banque - DEMO", 0.1 + 0.2, 0),
          gl("PE-1", "2026-02-01 10:00:00", "4111 - Clients - DEMO", 0, 0.3),
          gl("PE-2", "2026-02-02 10:00:00", "5121 - Banque - DEMO", 1234567.5, 0),
          gl("PE-2", "2026-02-02 10:00:00", "4111 - Clients - DEMO", 0, 1234567.5),
        ],
      }),
    );
    assert.equal(lignes[0]![11], "0,30");
    assert.equal(lignes[2]![11], "1234567,50");
    assert.deepEqual(controlerFec(lignes, "2026-01-01", "2026-12-31"), []);
  });

  test("un montant négatif change de colonne", () => {
    const [l] = lignesFec(base({ ecritures: [gl("PE-1", "2026-02-01 10:00:00", "5121 - Banque - DEMO", -40, 0)] }));
    assert.equal(l![11], "0,00");
    assert.equal(l![12], "40,00");
  });

  test("le montant en devise est celui de la TRANSACTION, seulement hors de la devise de la société", () => {
    const [eur, usd] = lignesFec(
      base({
        ecritures: [
          gl("PE-1", "2026-02-01 10:00:00", "5121 - Banque - DEMO", 92, 0, { transaction_currency: "EUR", debit_in_transaction_currency: 92 }),
          gl("PE-2", "2026-02-02 10:00:00", "5121 - Banque - DEMO", 92, 0, { transaction_currency: "USD", debit_in_transaction_currency: 100 }),
        ],
      }),
    );
    assert.deepEqual([eur![16], eur![17]], ["", ""]);
    assert.deepEqual([usd![16], usd![17]], ["100,00", "USD"]);
  });

  test("un compte de deux chiffres est complété dans sa classe : 37 → 370", () => {
    assert.equal(numeroCompteFec("37"), "370");
    assert.equal(numeroCompteFec("4111"), "4111");
    assert.equal(numeroCompteFec(""), "");
  });

  test("« Aucune Remarque » n'est pas un libellé ; une tabulation ne décale rien", () => {
    const [a, b] = lignesFec(
      base({
        ecritures: [
          gl("SINV-1", "2026-02-01 10:00:00", "4111 - Clients - DEMO", 12, 0, { party: "Atelier du Pont" }),
          gl("SINV-1", "2026-02-01 10:00:00", "706 - Prestations - DEMO", 0, 12, { remarks: "Pose\tporte\nentrée" }),
        ],
      }),
    );
    assert.equal(a![10], "Ventes — Atelier du Pont");
    assert.equal(b![10], "Pose porte entrée");
    assert.equal(serialiserFec([a!, b!]).split("\r\n")[2]!.split("\t").length, 18);
  });

  test("en-tête des dix-huit zones, tabulations, fin de ligne finale", () => {
    const texte = serialiserFec([]);
    assert.equal(texte, COLONNES_FEC.join("\t") + "\r\n");
  });
});

describe("FEC : le contrôle refuse ce que l'administration rejetterait", () => {
  test("compte sans numéro, écriture déséquilibrée, date hors exercice", () => {
    const lignes = lignesFec(
      base({
        ecritures: [
          gl("SINV-1", "2026-02-01 10:00:00", "Compte inconnu", 10, 0),
          gl("SINV-1", "2026-02-01 10:00:00", "706 - Prestations - DEMO", 0, 9.99),
          gl("SINV-2", "2027-01-02 10:00:00", "5121 - Banque - DEMO", 5, 0),
          gl("SINV-2", "2027-01-02 10:00:00", "706 - Prestations - DEMO", 0, 5),
        ],
      }),
    );
    const messages = controlerFec(lignes, "2026-01-01", "2026-12-31").map((a) => a.message);
    assert.ok(messages.some((m) => m.includes("sans numéro")));
    assert.ok(messages.some((m) => m.includes("déséquilibrée de 0,01")));
    assert.ok(messages.some((m) => m.includes("hors de l'exercice")));
  });
});

describe("FEC : nom du fichier", () => {
  test("SIREN de la fiche, à défaut celui du numéro de TVA, à défaut « SIREN »", () => {
    assert.equal(nomFichierFec({ siren: "303265045" }, "2026-12-31"), "303265045FEC20261231.txt");
    assert.equal(nomFichierFec({ siren: "30326504500017" }, "2026-12-31"), "303265045FEC20261231.txt");
    assert.equal(nomFichierFec({ tvaIntracom: "FR40303265045" }, "2026-12-31"), "303265045FEC20261231.txt");
    assert.equal(nomFichierFec({}, "2026-12-31"), "SIRENFEC20261231.txt");
  });

  test("la veille d'un premier janvier est le 31 décembre", () => {
    assert.equal(veille("2026-01-01"), "2025-12-31");
    assert.equal(veille("2024-03-01"), "2024-02-29");
  });
});
