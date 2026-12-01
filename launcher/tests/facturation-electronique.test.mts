import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  adresseFacturation,
  normaliserSiren,
  premierSiren,
  sirenDepuisSiret,
  sirenDepuisTva,
  sirenValide,
} from "@/lib/facturation-electronique/identifiants";
import { codeUnite } from "@/lib/facturation-electronique/unites";
import {
  CODE_FRANCHISE,
  MOTIF_FRANCHISE,
  cadreDeFacturation,
  controlerFacture,
  unitesInconnues,
  versEnInvoice,
  type PartieFE,
} from "@/lib/facturation-electronique/en16931";
import {
  depuisSalesInvoice,
  type SalesInvoiceErpnext,
} from "@/lib/facturation-electronique/depuis-erpnext";

/**
 * Les deux documents ci-dessous sont de VRAIES pièces du bac à sable test1,
 * relevées par bench le 17/09/2026 — avec leurs bizarreries : `item_tax_rate`
 * vide parce que la TVA est posée au document, et un avoir tout en négatif.
 */
const FACTURE: SalesInvoiceErpnext = {
  name: "ACC-SINV-2026-00003",
  posting_date: "2026-09-16",
  due_date: "2026-09-16",
  currency: "EUR",
  is_return: 0,
  return_against: null,
  po_no: "",
  net_total: 1200,
  total_taxes_and_charges: 240,
  grand_total: 1440,
  outstanding_amount: 1440,
  items: [
    {
      idx: 1,
      item_code: "TEST-PRESTA",
      item_name: "Prestation test",
      description: "Prestation test",
      qty: 1,
      uom: "Unit",
      rate: 1200,
      amount: 1200,
      net_rate: 1200,
      net_amount: 1200,
      item_tax_rate: "{}",
    },
  ],
  taxes: [{ charge_type: "On Net Total", rate: 20, tax_amount: 240 }],
};

const AVOIR: SalesInvoiceErpnext = {
  name: "ACC-SINV-2026-00002",
  posting_date: "2026-09-16",
  due_date: "2026-09-16",
  currency: "EUR",
  is_return: 1,
  return_against: "ACC-SINV-2026-00001",
  net_total: -1000,
  total_taxes_and_charges: -200,
  grand_total: -1200,
  outstanding_amount: -1200,
  items: [
    {
      idx: 1,
      item_code: "TEST-PRESTA",
      item_name: "Prestation test",
      description: "Prestation test",
      qty: -2,
      uom: "Unit",
      rate: 500,
      amount: -1000,
      net_rate: 500,
      net_amount: -1000,
      item_tax_rate: "{}",
    },
  ],
  taxes: [{ charge_type: "On Net Total", rate: 20, tax_amount: -200 }],
};

// SIREN réels et publics : celui de l'éditeur de la plateforme, cité dans sa
// propre documentation, et celui d'un numéro de TVA d'exemple du dépôt.
const VENDEUR: PartieFE = {
  nom: "Atelier Dupont",
  siren: "853322915",
  tvaIntracom: "FR40303265045",
  adresse: { ligne1: "1 rue des Cuisiniers", codePostal: "14400", ville: "Bayeux", pays: "FR" },
  email: "contact@atelier-dupont.example",
};
const ACHETEUR: PartieFE = {
  nom: "Client Test ERP",
  siren: "303265045",
  adresse: { ligne1: "2 place du Marché", codePostal: "14000", ville: "Caen", pays: "FR" },
};
const CONTEXTE = { vendeur: VENDEUR, acheteur: ACHETEUR, nature: "services" as const };

describe("identifiants", () => {
  test("un SIREN se vérifie par sa clé, pas par sa longueur", () => {
    assert.equal(sirenValide("853322915"), true);
    assert.equal(sirenValide("853 322 915"), true);
    // Deux chiffres inversés : neuf chiffres, et pourtant faux.
    assert.equal(sirenValide("853322951"), false);
    assert.equal(sirenValide("12345"), false);
    assert.equal(sirenValide(null), false);
    assert.equal(normaliserSiren("853 322 915"), "853322915");
  });

  test("le SIREN se déduit d'un numéro de TVA français ou d'un SIRET, jamais d'un autre pays", () => {
    assert.equal(sirenDepuisTva("FR 40 303 265 045"), "303265045");
    assert.equal(sirenDepuisTva("DE123456789"), null);
    assert.equal(sirenDepuisSiret("853 322 915 00010"), "853322915");
    assert.equal(sirenDepuisSiret("8533229150001"), null);
  });

  test("un SIREN saisi prime sur un SIREN déduit", () => {
    assert.equal(
      premierSiren({ siren: "853322915", tvaIntracom: "FR40303265045" }),
      "853322915",
    );
    assert.equal(premierSiren({ tvaIntracom: "FR40303265045" }), "303265045");
    assert.equal(premierSiren({}), null);
  });

  test("l'adresse de facturation est le SIREN, avec un suffixe aux règles les plus strictes", () => {
    assert.equal(adresseFacturation("853322915"), "853322915");
    assert.equal(adresseFacturation("853322915", "COMPTA_FOURNISSEURS"), "853322915_COMPTA_FOURNISSEURS");
    assert.throws(() => adresseFacturation("853322915", "service-achats"), /suffixe/);
  });
});

describe("unités", () => {
  test("les unités d'ERPNext se traduisent en codes UN/ECE", () => {
    assert.deepEqual(codeUnite("Unit"), { code: "C62", connue: true });
    assert.deepEqual(codeUnite("Nos"), { code: "C62", connue: true });
    assert.deepEqual(codeUnite("Hour"), { code: "HUR", connue: true });
    assert.deepEqual(codeUnite("Square Meter"), { code: "MTK", connue: true });
    assert.deepEqual(codeUnite("Mètre carré"), { code: "MTK", connue: true });
    assert.deepEqual(codeUnite(null), { code: "C62", connue: true });
  });

  test("une unité exotique retombe sur l'unité, et le dit", () => {
    assert.deepEqual(codeUnite("Barleycorn"), { code: "C62", connue: false });
  });
});

describe("d'un Sales Invoice réel à une facture électronique", () => {
  test("la TVA posée au document devient le taux de chaque ligne", () => {
    const f = depuisSalesInvoice(FACTURE, CONTEXTE);
    assert.equal(f.type, 380);
    assert.equal(f.lignes[0].tauxTva, 20);
    assert.equal(f.lignes[0].categorieTva, "S");
    assert.deepEqual(f.ventilation, [{ categorie: "S", taux: 20, base: 1200, montant: 240 }]);
    assert.deepEqual(controlerFacture(f), []);
  });

  test("le taux porté par la ligne prime sur celui du document", () => {
    const mixte: SalesInvoiceErpnext = {
      ...FACTURE,
      net_total: 1300,
      total_taxes_and_charges: 245.5,
      grand_total: 1545.5,
      outstanding_amount: 1545.5,
      items: [
        FACTURE.items![0],
        {
          item_code: "LIVRE",
          item_name: "Guide",
          qty: 4,
          uom: "Nos",
          net_rate: 25,
          net_amount: 100,
          item_tax_rate: '{"445712 - TVA 5,5% Collectée - X": 5.5}',
        },
      ],
    };
    const f = depuisSalesInvoice(mixte, { ...CONTEXTE, nature: "mixte" });
    assert.equal(f.lignes[1].tauxTva, 5.5);
    assert.equal(f.ventilation.length, 2);
    assert.deepEqual(controlerFacture(f), []);
  });

  test("un avoir d'ERPNext, tout en négatif, devient un 381 tout en positif", () => {
    const f = depuisSalesInvoice(AVOIR, { ...CONTEXTE, dateFactureOrigine: "2026-09-15" });
    assert.equal(f.type, 381);
    assert.equal(f.lignes[0].quantite, 2);
    assert.equal(f.lignes[0].montantHT, 1000);
    assert.equal(f.totalTTC, 1200);
    assert.deepEqual(f.factureOrigine, { numero: "ACC-SINV-2026-00001", date: "2026-09-15" });
    assert.deepEqual(controlerFacture(f), []);
  });

  test("un vendeur en franchise de TVA exonère toute la facture, avec son motif", () => {
    const sansTva: SalesInvoiceErpnext = {
      ...FACTURE,
      total_taxes_and_charges: 0,
      grand_total: 1200,
      outstanding_amount: 1200,
      taxes: [],
    };
    const f = depuisSalesInvoice(sansTva, { ...CONTEXTE, franchiseTva: true });
    assert.equal(f.lignes[0].categorieTva, "E");
    assert.equal(f.ventilation[0].motif, MOTIF_FRANCHISE);
    assert.equal(f.ventilation[0].codeMotif, CODE_FRANCHISE);
    assert.deepEqual(controlerFacture(f), []);
  });

  test("une facture déjà encaissée le dit dans ses totaux", () => {
    const f = depuisSalesInvoice({ ...FACTURE, outstanding_amount: 0 }, CONTEXTE);
    assert.equal(f.dejaPaye, 1440);
    assert.equal(f.netAPayer, 0);
    assert.equal(cadreDeFacturation(f), "S2");
  });
});

describe("contrôle avant envoi", () => {
  test("sans SIREN de l'acheteur, pas d'envoi : c'est son adresse dans l'annuaire", () => {
    const f = depuisSalesInvoice(FACTURE, {
      ...CONTEXTE,
      acheteur: { ...ACHETEUR, siren: null },
    });
    const pb = controlerFacture(f);
    assert.equal(pb.length, 1);
    assert.match(pb[0], /SIREN de Client Test ERP/);
  });

  test("un particulier n'a pas de SIREN à fournir, mais pas de facture mixte", () => {
    const particulier = { ...ACHETEUR, siren: null, email: "jean@example.org" };
    const ok = depuisSalesInvoice(FACTURE, { ...CONTEXTE, acheteur: particulier, acheteurParticulier: true });
    assert.deepEqual(controlerFacture(ok), []);
    const mixte = depuisSalesInvoice(FACTURE, {
      ...CONTEXTE,
      nature: "mixte",
      acheteur: particulier,
      acheteurParticulier: true,
    });
    assert.match(controlerFacture(mixte)[0], /soit des biens, soit des services/);
  });

  test("un client étranger s'envoie sans SIREN", () => {
    const f = depuisSalesInvoice(FACTURE, {
      ...CONTEXTE,
      acheteur: { nom: "Muster GmbH", adresse: { ville: "Berlin", pays: "DE" } },
    });
    assert.deepEqual(controlerFacture(f), []);
  });

  test("des totaux qui ne retombent pas sont refusés, avec les deux chiffres", () => {
    const f = depuisSalesInvoice({ ...FACTURE, total_taxes_and_charges: 250, grand_total: 1450 }, CONTEXTE);
    const pb = controlerFacture(f);
    assert.ok(pb.some((p) => /240\.00/.test(p) && /250\.00/.test(p)), pb.join(" | "));
  });

  test("le SIREN du vendeur manquant renvoie vers les paramètres de l'entreprise", () => {
    const f = depuisSalesInvoice(FACTURE, { ...CONTEXTE, vendeur: { ...VENDEUR, siren: "" } });
    assert.match(controlerFacture(f)[0], /paramètres de l'entreprise/);
  });

  test("un avoir sans facture d'origine est refusé", () => {
    const f = depuisSalesInvoice({ ...AVOIR, return_against: null }, CONTEXTE);
    assert.ok(controlerFacture(f).some((p) => /facture qu'il corrige/.test(p)));
  });
});

describe("le document en_invoice", () => {
  const doc = versEnInvoice(depuisSalesInvoice(FACTURE, { ...CONTEXTE, iban: "FR76 3000 6000 0112 3456 7890 189" })) as {
    [cle: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  test("porte les champs obligatoires du schéma, aux bons types", () => {
    for (const cle of ["number", "issue_date", "type_code", "currency_code", "process_control", "seller", "buyer", "lines", "totals", "vat_break_down"]) {
      assert.ok(cle in doc, `champ obligatoire absent : ${cle}`);
    }
    // `type_code` est un ENTIER dans le schéma, les montants des CHAÎNES.
    assert.equal(doc.type_code, 380);
    assert.equal(doc.totals.total_with_vat, "1440.00");
    assert.deepEqual(doc.totals.total_vat_amount, { value: "240.00", currency_code: "EUR" });
    assert.equal(doc.process_control.specification_identifier, "urn:cen.eu:en16931:2017");
    assert.equal(doc.process_control.business_process_type, "S1");
  });

  test("adresse le vendeur et l'acheteur par leur SIREN dans l'annuaire", () => {
    assert.deepEqual(doc.seller.electronic_address, { scheme: "0225", value: "853322915" });
    assert.deepEqual(doc.buyer.electronic_address, { scheme: "0225", value: "303265045" });
    assert.deepEqual(doc.seller.legal_registration_identifier, { scheme: "0002", value: "853322915" });
    assert.equal(doc.seller.vat_identifier, "FR40303265045");
  });

  test("détaille chaque ligne avec son unité normée et sa TVA", () => {
    assert.deepEqual(doc.lines[0], {
      identifier: "1",
      invoiced_quantity: "1",
      invoiced_quantity_code: "C62",
      net_amount: "1200.00",
      item_information: { name: "Prestation test", seller_identifier: "TEST-PRESTA" },
      price_details: { item_net_price: "1200.00", quantity_unit_code: "C62" },
      vat_information: { invoiced_item_vat_category_code: "S", invoiced_item_vat_rate: "20.00" },
    });
  });

  test("porte les trois mentions que le droit français impose entre professionnels", () => {
    const codes = doc.notes.map((n: { subject_code: string }) => n.subject_code);
    assert.deepEqual(codes, ["PMD", "PMT", "AAB"]);
    assert.match(doc.notes[1].note, /40 euros/);
  });

  test("date la livraison : mention obligatoire, et bloc CII jamais vide", () => {
    assert.deepEqual(doc.delivery_information, { delivery_date: "2026-09-16" });
    const livree = versEnInvoice(
      depuisSalesInvoice(FACTURE, { ...CONTEXTE, dateLivraison: "2026-09-10" }),
    ) as { [cle: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.equal(livree.delivery_information.delivery_date, "2026-09-10");
  });

  test("donne l'IBAN sans espaces, en virement", () => {
    assert.equal(doc.payment_instructions.payment_means_type_code, "30");
    assert.equal(
      doc.payment_instructions.credit_transfers[0].payment_account_identifier.value,
      "FR7630006000011234567890189",
    );
  });

  test("marque une vente à un particulier, que la plateforme déclare sans l'acheminer", () => {
    const b2c = versEnInvoice(
      depuisSalesInvoice(FACTURE, {
        ...CONTEXTE,
        acheteur: { ...ACHETEUR, siren: null, email: "jean@example.org" },
        acheteurParticulier: true,
      }),
    ) as { [cle: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.ok(b2c.notes.some((n: { subject_code: string; note: string }) => n.subject_code === "BAR" && n.note === "B2C"));
    assert.deepEqual(b2c.buyer.electronic_address, { scheme: "EM", value: "jean@example.org" });
  });

  test("un avoir cite la facture qu'il corrige et n'a aucun montant négatif", () => {
    const avoir = versEnInvoice(depuisSalesInvoice(AVOIR, CONTEXTE));
    assert.equal(avoir.type_code, 381);
    assert.deepEqual(avoir.preceding_invoice_references, [{ reference: "ACC-SINV-2026-00001" }]);
    assert.ok(!JSON.stringify(avoir).includes('"-'), "un montant négatif est resté dans l'avoir");
  });

  test("signale les unités non traduites sans bloquer", () => {
    const f = depuisSalesInvoice(
      { ...FACTURE, items: [{ ...FACTURE.items![0], uom: "Barleycorn" }] },
      CONTEXTE,
    );
    assert.deepEqual(unitesInconnues(f), ["Barleycorn"]);
    assert.deepEqual(controlerFacture(f), []);
  });
});

describe("le SIREN saisi et les réglages de la société", () => {
  test("un SIREN saisi se contrôle, et dit pourquoi il est refusé", async () => {
    const { controlerSiren } = await import("@/lib/facturation-electronique/identifiants");
    assert.deepEqual(controlerSiren(""), { normalise: "", erreur: null });
    assert.deepEqual(controlerSiren("853 322 915"), { normalise: "853322915", erreur: null });
    assert.match(controlerSiren("85332291500010").erreur ?? "", /SIRET/);
    assert.match(controlerSiren("12345").erreur ?? "", /9 chiffres/);
    assert.match(controlerSiren("853322951").erreur ?? "", /clé de contrôle/);
  });

  test("le SIREN doit être celui que porte le numéro de TVA de la fiche", async () => {
    const { controlerSiren } = await import("@/lib/facturation-electronique/identifiants");
    assert.equal(controlerSiren("303265045", "FR40303265045").erreur, null);
    assert.match(controlerSiren("853322915", "FR40303265045").erreur ?? "", /303265045/);
    // Un numéro de TVA étranger ne dit rien du SIREN : pas de confrontation.
    assert.equal(controlerSiren("853322915", "DE123456789").erreur, null);
  });

  test("les fiches clients et fournisseurs portent un SIREN contrôlé et normalisé", async () => {
    const { RESSOURCES_ERP } = await import("@/config/erp");
    for (const slug of ["clients", "fournisseurs"]) {
      const r = RESSOURCES_ERP.find((x) => x.slug === slug);
      const champ = r?.champsOptionnels?.find((c) => c.nom === "siren");
      assert.ok(champ, `${slug} : pas de champ SIREN`);
      assert.match(champ.controler?.("853322951", {}) ?? "", /clé de contrôle/);
      assert.equal(champ.controler?.("853 322 915", {}), null);
      assert.match(champ.controler?.("853322915", { tax_id: "FR40303265045" }) ?? "", /numéro de TVA/);
      assert.deepEqual(champ.serialiser?.("853 322 915"), { siren: "853322915" });
    }
  });

  test("le régime et la nature décident de la TVA et du cadre de la facture", async () => {
    const s = await import("@/lib/facturation-electronique/societe");
    assert.equal(s.enFranchise("Franchise en base"), true);
    assert.equal(s.enFranchise("Réel normal mensuel"), false);
    assert.equal(s.natureFacture("Services"), "services");
    assert.equal(s.natureFacture(""), null);
    assert.equal(s.regimeValide("Réel simplifié"), true);
    assert.equal(s.regimeValide("Inventé"), false);
    assert.equal(s.natureValide("Mixte"), true);
  });

  test("les listes de Frappe et celles de l'écran sont les MÊMES", async () => {
    const { readFileSync } = await import("node:fs");
    const s = await import("@/lib/facturation-electronique/societe");
    const source = readFileSync(new URL("../src/lib/frappe-sync/frappe-writer.ts", import.meta.url), "utf8");
    for (const r of s.REGIMES_TVA) assert.ok(source.includes(r.valeur), `régime absent de Frappe : ${r.valeur}`);
    for (const n of s.NATURES_ACTIVITE) assert.ok(source.includes(`\\n${n.valeur}`), `nature absente de Frappe : ${n.valeur}`);
  });
});

describe("le cycle de vie, en français", () => {
  test("un refus l'emporte sur l'avancement, et la frise ne se double pas", async () => {
    const e = await import("@/lib/facturation-electronique/etats");
    const frise = [
      { id: 1, code: "api:uploaded", le: "2026-09-17T15:00:00Z" },
      { id: 2, code: "fr:203", le: "2026-09-17T15:01:00Z" },
    ];
    assert.equal(e.etatDeSynthese(frise), "fr:203");
    const avecRefus = e.fusionnerEvenements(frise, [
      { id: 2, code: "fr:203", le: "x" },
      { id: 3, code: "fr:210", le: "2026-09-17T15:05:00Z" },
    ]);
    assert.equal(avecRefus.length, 3);
    assert.equal(e.etatDeSynthese(avecRefus), "fr:210");
    assert.equal(e.decrireEtat("fr:212").libelle, "Encaissée");
    assert.equal(e.decrireEtat("fr:210").ton, "echec");
    // Un code inconnu garde le texte de la plateforme plutôt que de se taire.
    assert.equal(e.decrireEtat("fr:999", "Statut futur").libelle, "Statut futur");
  });
});

describe("une facture reçue devient une facture d'achat PROPOSÉE", () => {
  // La facture de référence de la plateforme, telle que relevée en bac à sable.
  const RECUE = {
    number: "F20260917_150928_511",
    issue_date: "2026-08-17",
    payment_due_date: "2026-09-17",
    type_code: 380,
    currency_code: "EUR",
    seller: {
      name: "Burger Queen",
      legal_registration_identifier: { value: "853322915", scheme: "0002" },
      vat_identifier: "FR18000000002",
    },
    totals: {
      total_without_vat: "1560.46",
      total_vat_amount: { value: "303.33", currency_code: "EUR" },
      total_with_vat: "1863.79",
    },
    vat_break_down: [
      { vat_category_code: "S", vat_category_rate: "5.5", vat_category_tax_amount: "3.33", vat_category_taxable_amount: "60.46" },
      { vat_category_code: "S", vat_category_rate: "20.0", vat_category_tax_amount: "300.00", vat_category_taxable_amount: "1500.00" },
    ],
    lines: [
      { identifier: "001", invoiced_quantity: "28.520", invoiced_quantity_code: "KGM", net_amount: "60.46", price_details: { item_net_price: "2.12" }, item_information: { name: "Poulet" } },
      { identifier: "002", invoiced_quantity: "1", invoiced_quantity_code: "C62", net_amount: "1500", price_details: { item_net_price: "1500.0" }, item_information: { name: "Conseil en stratégie", description: "Plan de communication" } },
    ],
  };

  test("fournisseur, lignes, TVA par taux et totaux sont repris du document", async () => {
    const { proposerFactureAchat } = await import("@/lib/facturation-electronique/achats");
    const p = proposerFactureAchat(RECUE);
    assert.deepEqual(p.fournisseur, { nom: "Burger Queen", siren: "853322915", tvaIntracom: "FR18000000002" });
    assert.equal(p.numero, "F20260917_150928_511");
    assert.equal(p.echeance, "2026-09-17");
    assert.equal(p.avoir, false);
    assert.equal(p.lignes.length, 2);
    assert.equal(p.lignes[0].uom, "Kg");
    assert.equal(p.lignes[1].rate, 1500);
    assert.deepEqual(p.taxes, [{ taux: 5.5, montant: 3.33 }, { taux: 20, montant: 300 }]);
    assert.equal(p.totalTTC, 1863.79);
  });

  test("le MONTANT fait foi quand le prix unitaire arrondi ne retombe pas dessus", async () => {
    const { proposerFactureAchat } = await import("@/lib/facturation-electronique/achats");
    // 28,520 kg × 2,12 € = 60,4624 : le prix unitaire de la facture est arrondi.
    const p = proposerFactureAchat(RECUE);
    assert.ok(Math.abs(p.lignes[0].rate * p.lignes[0].qty - 60.46) < 0.005);
  });

  test("une échéance antérieure à la facture est ramenée à sa date, et un 381 est un avoir", async () => {
    const { proposerFactureAchat } = await import("@/lib/facturation-electronique/achats");
    const p = proposerFactureAchat({ ...RECUE, type_code: 381, payment_due_date: "2026-01-01" });
    assert.equal(p.echeance, "2026-08-17");
    assert.equal(p.avoir, true);
  });

  test("un immatriculé hors schéma SIREN n'est pas pris pour un SIREN", async () => {
    const { fournisseurDe } = await import("@/lib/facturation-electronique/achats");
    const f = fournisseurDe({ seller: { name: "Muster GmbH", legal_registration_identifier: { value: "853322915", scheme: "9930" }, vat_identifier: "DE123456789" } });
    assert.equal(f.siren, null);
  });
});

describe("un événement posé par nous cède la place à celui de la plateforme", () => {
  test("« Encaissée » signalé localement, puis confirmé : une seule ligne dans la frise", async () => {
    const e = await import("@/lib/facturation-electronique/etats");
    const avecLocal = e.fusionnerEvenements(
      [{ id: 10, code: "fr:203", le: "2026-09-17T10:00:00Z" }],
      [{ id: -622056, code: "fr:212", le: "2026-09-18T09:00:00Z" }],
    );
    assert.equal(avecLocal.length, 2);
    assert.equal(e.porteEvenement(avecLocal, "fr:212"), true);
    assert.equal(e.etatDeSynthese(avecLocal), "fr:212");

    const confirme = e.fusionnerEvenements(avecLocal, [{ id: 14, code: "fr:212", le: "2026-09-18T09:02:00Z" }]);
    assert.deepEqual(confirme.map((x) => x.id), [10, 14]);
  });

  test("une facture refusée est close : plus rien à lui signaler", async () => {
    const e = await import("@/lib/facturation-electronique/etats");
    assert.equal(e.estClose([{ id: 1, code: "fr:210", le: "x" }]), true);
    assert.equal(e.estClose([{ id: 1, code: "fr:203", le: "x" }]), false);
  });
});

describe("l'ouverture progressive de la facturation électronique", async () => {
  const { espaceOuvert } = await import("@/lib/facturation-electronique/ouverture");
  const TEST1 = "e5765fb7-3716-484a-acc1-5a5e09cff872";
  const AUTRE = "ab19c3f1-3a3f-4ee0-9937-65e94e318772";

  test("sans liste, la fonction est ouverte à tous — c'est le forfait qui garde", () => {
    assert.equal(espaceOuvert(TEST1, ""), true);
    assert.equal(espaceOuvert(TEST1, undefined), true);
    assert.equal(espaceOuvert(TEST1, " , "), true);
  });

  test("avec une liste, seuls les espaces désignés passent", () => {
    assert.equal(espaceOuvert(TEST1, TEST1), true);
    assert.equal(espaceOuvert(AUTRE, TEST1), false);
    assert.equal(espaceOuvert(AUTRE, `${TEST1}, ${AUTRE}`), true);
  });

  test("la casse et les espaces d'un collage ne ferment pas un espace désigné", () => {
    assert.equal(espaceOuvert(TEST1, `  ${TEST1.toUpperCase()} `), true);
  });
});

describe("l'ordre de la frise", async () => {
  const { fusionnerEvenements, etatDeSynthese } = await import("@/lib/facturation-electronique/etats");

  test("un événement provisoire se range APRÈS les confirmés, jamais en tête", () => {
    // Les identifiants de la plateforme (2 016 777…) dépassent de loin celui de
    // la facture (626 579), dont le provisoire prend l'opposé.
    const frise = fusionnerEvenements(
      [
        { id: 2016777, code: "api:uploaded", le: "2026-09-17T21:05:10Z" },
        { id: 2016781, code: "fr:202", le: "2026-09-17T21:05:12Z" },
      ],
      [{ id: -626579, code: "fr:212", le: "2026-09-17T21:12:37Z" }],
    );
    assert.deepEqual(frise.map((e) => e.code), ["api:uploaded", "fr:202", "fr:212"]);
    assert.equal(etatDeSynthese(frise), "fr:212");
  });

  test("le confirmé prend la place du provisoire, sans doublon", () => {
    const frise = fusionnerEvenements(
      [
        { id: 2016781, code: "fr:202", le: "2026-09-17T21:05:12Z" },
        { id: -626579, code: "fr:212", le: "2026-09-17T21:12:37Z" },
      ],
      [{ id: 2016937, code: "fr:212", le: "2026-09-17T21:12:37Z" }],
    );
    assert.deepEqual(frise.map((e) => e.id), [2016781, 2016937]);
  });
});

describe("qui a accès à la facturation électronique", async () => {
  const { decisionAcces } = await import("@/lib/facturation-electronique/ouverture");
  const { planAllows } = await import("@/config/plans");
  const ESPACE = "e5765fb7-3716-484a-acc1-5a5e09cff872";
  const AUTRE = "ab19c3f1-3a3f-4ee0-9937-65e94e318772";

  test("un espace Freemium n'y a JAMAIS accès — ni liste vide, ni liste qui le nomme", () => {
    assert.equal(planAllows("freemium", "erp"), false);
    assert.equal(decisionAcces("freemium", ESPACE, ""), "forfait");
    assert.equal(decisionAcces("freemium", ESPACE, ESPACE), "forfait");
    assert.equal(decisionAcces("freemium", ESPACE, undefined), "forfait");
  });

  test("un forfait avec la gestion passe, sauf s'il est hors de l'ouverture progressive", () => {
    assert.equal(decisionAcces("pro_business", ESPACE, ""), "ouvert");
    assert.equal(decisionAcces("pro_business", ESPACE, ESPACE), "ouvert");
    assert.equal(decisionAcces("pro_business", AUTRE, ESPACE), "ferme");
  });

  test("la décision suit la fonctionnalité `erp` de CHAQUE forfait, sans liste écrite à la main", () => {
    for (const plan of ["freemium", "starter", "pro_business", "enterprise"] as const) {
      const attendu = planAllows(plan, "erp") ? "ouvert" : "forfait";
      assert.equal(decisionAcces(plan, ESPACE, ""), attendu, plan);
    }
  });
});

describe("les valeurs d'une facture venue d'un tiers", async () => {
  const { dateSure, montantSur, sansOctetNul } = await import(
    "@/lib/facturation-electronique/valeurs-tierces"
  );

  test("une date impossible est écartée, une date vraie est gardée", () => {
    assert.equal(dateSure("2026-09-17"), "2026-09-17");
    assert.equal(dateSure("2026-13-45"), null);
    // Passe la forme, mais n'existe pas : ce serait le 3 mars.
    assert.equal(dateSure("2026-02-31"), null);
    assert.equal(dateSure("17/09/2026"), null);
    assert.equal(dateSure(""), null);
    assert.equal(dateSure(null), null);
  });

  test("un montant hors de la colonne est écarté, pas arrondi", () => {
    assert.equal(montantSur(1440.55), 1440.55);
    assert.equal(montantSur(-1440.55), -1440.55);
    assert.equal(montantSur(1e12), null);
    assert.equal(montantSur(Number.POSITIVE_INFINITY), null);
    assert.equal(montantSur(Number.NaN), null);
  });

  test("un octet nul est retiré, le reste du contenu est intact", () => {
    const contenu = { number: "F-1\u0000", seller: { name: "Ti\u0000ers" }, lignes: [1, 2] };
    const propre = sansOctetNul(contenu);
    assert.equal(propre.number, "F-1");
    assert.equal(propre.seller.name, "Tiers");
    assert.deepEqual(propre.lignes, [1, 2]);
  });
});

describe("le témoin du consentement", async () => {
  const { poserTemoin, retirerTemoin, NOM_TEMOIN } = await import(
    "@/lib/facturation-electronique/temoin"
  );

  test("posé sur le domaine PARENT, pour être vu du retour sur la racine", () => {
    // Le départ est sur `client.node-os.fr`, le retour sur `node-os.fr` : un
    // cookie d'hôte ne traverserait pas, et aucune connexion n'aboutirait.
    process.env.TENANT_DOMAIN = "node-os.fr";
    process.env.NODE_OS_PUBLIC_URL = "https://node-os.fr";
    const c = poserTemoin("abc");
    assert.match(c, new RegExp(`^${NOM_TEMOIN}=abc; `));
    assert.match(c, /; Domain=node-os\.fr(;|$)/);
    assert.match(c, /; Path=\/api\/facturation-electronique(;|$)/);
    assert.match(c, /; HttpOnly(;|$)/);
    assert.match(c, /; Secure(;|$)/);
    // `Lax`, pas `Strict` : le retour est une navigation de premier niveau
    // DEPUIS la plateforme, et `Strict` retiendrait le cookie.
    assert.match(c, /; SameSite=Lax(;|$)/);
    // Une heure : la durée de l'état, et celle du parcours d'inscription.
    assert.match(c, /; Max-Age=3600(;|$)/);
  });

  test("retiré avec les mêmes attributs, sinon le navigateur garde l'ancien", () => {
    process.env.TENANT_DOMAIN = "node-os.fr";
    process.env.NODE_OS_PUBLIC_URL = "https://node-os.fr";
    const r = retirerTemoin();
    assert.match(r, new RegExp(`^${NOM_TEMOIN}=; `));
    assert.match(r, /; Max-Age=0(;|$)/);
    assert.match(r, /; Domain=node-os\.fr(;|$)/);
    assert.match(r, /; Path=\/api\/facturation-electronique(;|$)/);
  });

  test("sans https, pas de Secure — sinon le cookie ne serait jamais posé en local", () => {
    process.env.TENANT_DOMAIN = "localhost";
    process.env.NODE_OS_PUBLIC_URL = "http://localhost:8899";
    const c = poserTemoin("abc");
    assert.doesNotMatch(c, /Secure/);
    assert.match(c, /; Domain=localhost(;|$)/);
  });
});

describe("l'espace qui détient l'application", async () => {
  const { espaceProprietaire } = await import("@/lib/facturation-electronique/ouverture");
  const NODE_TECH = "ab19c3f1-3a3f-4ee0-9937-65e94e318772";
  const CLIENT = "e5765fb7-3716-484a-acc1-5a5e09cff872";

  test("sans réglage, PERSONNE ne l'est — l'accès ouvre l'entreprise de l'exploitant", () => {
    assert.equal(espaceProprietaire(NODE_TECH, ""), false);
    assert.equal(espaceProprietaire(NODE_TECH, undefined), false);
    assert.equal(espaceProprietaire(NODE_TECH, "   "), false);
  });

  test("seul l'espace désigné passe, jamais un autre", () => {
    assert.equal(espaceProprietaire(NODE_TECH, NODE_TECH), true);
    assert.equal(espaceProprietaire(CLIENT, NODE_TECH), false);
    assert.equal(espaceProprietaire(NODE_TECH, ` ${NODE_TECH.toUpperCase()} `), true);
  });

  test("une liste n'est pas un propriétaire : le réglage ne désigne qu'UN espace", () => {
    // Accepter « a,b » ouvrirait l'entreprise de l'exploitant à un second espace.
    assert.equal(espaceProprietaire(NODE_TECH, `${NODE_TECH},${CLIENT}`), false);
    assert.equal(espaceProprietaire(CLIENT, `${NODE_TECH},${CLIENT}`), false);
  });
});
