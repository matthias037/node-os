import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  basculerChoix,
  etendreChoix,
  toutOuRien,
  conserverExistants,
  executerEnSerie,
  resumerBilan,
  accorder,
} from "@/lib/selection";
import {
  actionsGroupees,
  champsModifiables,
  enCsv,
  nomFichierExport,
} from "@/lib/erp/actions-groupees";
import { RESSOURCES_ERP } from "@/config/erp";
import { RESSOURCES_CRM } from "@/config/crm";
import { genreDoctype } from "@/lib/erp/liens";

/**
 * La sélection multiple et les gestes groupés (16/09/2026) : cocher plusieurs
 * lignes, puis supprimer, valider, annuler, changer l'état ou un champ,
 * exporter — sur toutes les listes du kit.
 *
 * Ce que ces tests fixent : la case d'en-tête ne porte que sur le visible, un
 * refus n'arrête pas les autres, le bilan nomme chaque refus, et les règles de
 * Frappe (un document validé s'annule avant de se supprimer) sont dites AVANT
 * de confirmer.
 */

const S = (...ids: string[]) => new Set(ids);
const tousDroits = { ecrire: true, supprimer: true, valider: true, annuler: true };

describe("cocher, étendre, tout ou rien", () => {
  test("un clic bascule une ligne", () => {
    assert.deepEqual([...basculerChoix(S("a"), "b")], ["a", "b"]);
    assert.deepEqual([...basculerChoix(S("a", "b"), "a")], ["b"]);
  });

  test("Maj+clic étend entre deux lignes, dans l'ordre affiché, dans les deux sens", () => {
    const ordre = ["a", "b", "c", "d", "e"];
    assert.deepEqual([...etendreChoix(S("b"), ordre, "b", "d")].sort(), ["b", "c", "d"]);
    assert.deepEqual([...etendreChoix(S("d"), ordre, "d", "a")].sort(), ["a", "b", "c", "d"]);
    // Sans point de départ : un clic ordinaire.
    assert.deepEqual([...etendreChoix(S(), ordre, null, "c")], ["c"]);
  });

  test("⚠️  la case d'en-tête ne porte que sur le VISIBLE", () => {
    // « x » est coché mais filtré hors de l'écran : il ne bouge pas.
    const tout = toutOuRien(S("x"), ["a", "b"]);
    assert.deepEqual([...tout].sort(), ["a", "b", "x"]);
    const rien = toutOuRien(tout, ["a", "b"]);
    assert.deepEqual([...rien], ["x"]);
    assert.deepEqual([...toutOuRien(S(), [])], []);
  });

  test("après rechargement, ce qui n'existe plus n'est plus coché", () => {
    assert.deepEqual([...conserverExistants(S("a", "b", "c"), ["b", "z"])], ["b"]);
  });
});

describe("exécuter en série", () => {
  test("⚠️  un refus n'arrête pas les suivants, et l'avancement est annoncé à chaque pas", async () => {
    const pas: string[] = [];
    const bilan = await executerEnSerie(
      ["a", "b", "c"],
      async (id) => {
        if (id === "b") throw new Error("Impossible de supprimer : une affaire s'y rattache.");
      },
      (fait, total) => pas.push(`${fait}/${total}`),
    );
    assert.deepEqual(bilan.reussis, ["a", "c"]);
    assert.deepEqual(bilan.refus, [{ id: "b", message: "Impossible de supprimer : une affaire s'y rattache." }]);
    assert.deepEqual(pas, ["1/3", "2/3", "3/3"]);
  });

  test("un refus sans message a tout de même un mot", async () => {
    const bilan = await executerEnSerie(["a"], async () => {
      throw new Error("");
    });
    assert.equal(bilan.refus[0].message, "Le geste a échoué.");
  });
});

describe("le bilan, en français", () => {
  const piste = { un: "piste", des: "pistes", feminin: true };
  const devis = { un: "devis", des: "devis", feminin: false };

  test("s'accorde en genre et en nombre", () => {
    assert.equal(accorder(1, piste, "supprimé"), "1 piste supprimée");
    assert.equal(accorder(3, piste, "supprimé"), "3 pistes supprimées");
    assert.equal(accorder(2, devis, "validé"), "2 devis validés");
  });

  test("dit combien sont passés, combien sont refusés, et pourquoi chacun", () => {
    assert.equal(resumerBilan({ reussis: ["a", "b"], refus: [] }, piste, "supprimé"), "2 pistes supprimées.");
    assert.equal(
      resumerBilan({ reussis: ["a"], refus: [{ id: "CRM-LEAD-2", message: "une affaire s'y rattache" }] }, piste, "supprimé"),
      "1 piste supprimée · 1 refusée : CRM-LEAD-2 — une affaire s'y rattache.",
    );
    assert.equal(
      resumerBilan({ reussis: [], refus: [{ id: "D-1", message: "brouillon vide" }] }, devis, "validé"),
      "Aucun devis validé : D-1 — brouillon vide.",
    );
    assert.equal(
      resumerBilan({ reussis: ["a"], refus: [] }, piste, "passé", "en « Qualifiée »"),
      "1 piste passée en « Qualifiée ».",
    );
  });

  test("au-delà de cinq refus, le reste est compté", () => {
    const refus = Array.from({ length: 7 }, (_, i) => ({ id: `P${i}`, message: "m" }));
    const texte = resumerBilan({ reussis: [], refus }, piste, "supprimé");
    assert.match(texte, /P4 — m ; et 2 de plus\.$/);
    assert.ok(!texte.includes("P5"));
  });

  test("chaque ressource des registres a un nom français accordable", () => {
    for (const r of [...RESSOURCES_ERP, ...RESSOURCES_CRM]) {
      if (["plan-comptable", "produits"].includes(r.slug)) continue;
      assert.ok(genreDoctype(r.doctype), `${r.doctype} sans nom`);
    }
    assert.deepEqual(genreDoctype("Purchase Receipt"), { un: "réception", des: "réceptions", feminin: true });
  });
});

describe("⚠️  ce qu'un geste groupé accepte, et ce qu'il écarte en le disant", () => {
  const factures = RESSOURCES_ERP.find((r) => r.slug === "factures-vente")!;
  const pistes = RESSOURCES_CRM.find((r) => r.slug === "pistes")!;
  const clients = RESSOURCES_ERP.find((r) => r.slug === "clients")!;
  const docs = [
    { name: "F1", docstatus: 0 },
    { name: "F2", docstatus: 1 },
    { name: "F3", docstatus: 2 },
  ];

  test("une facture validée s'annule avant de se supprimer, un brouillon se valide", () => {
    const actions = actionsGroupees(factures, docs, tousDroits);
    const par = (cle: string) => actions.find((a) => a.cle === cle)!;
    assert.deepEqual(par("supprimer").applicables, ["F1", "F3"]);
    assert.deepEqual(par("supprimer").ecartes, ["F2"]);
    assert.match(par("supprimer").motifEcart ?? "", /s'annule avant/);
    assert.deepEqual(par("valider").applicables, ["F1"]);
    assert.deepEqual(par("annuler").applicables, ["F2"]);
    assert.deepEqual(par("modifier").applicables, ["F1"]);
    assert.deepEqual(par("exporter").applicables, ["F1", "F2", "F3"]);
    assert.equal(par("supprimer").danger, true);
    // Le geste le plus dangereux ferme la liste.
    assert.equal(actions[actions.length - 1].cle, "supprimer");
  });

  test("sans droit, pas de bouton — et un geste sans cible n'apparaît pas", () => {
    const actions = actionsGroupees(factures, [docs[1]], { ...tousDroits, supprimer: false });
    assert.ok(!actions.some((a) => a.cle === "supprimer"));
    assert.ok(!actions.some((a) => a.cle === "valider"), "aucun brouillon → pas de « Valider »");
    assert.ok(actions.some((a) => a.cle === "annuler"));
  });

  test("les pistes changent d'état d'un coup, et ne se valident pas", () => {
    const actions = actionsGroupees(pistes, [{ name: "P1" }, { name: "P2" }], tousDroits);
    assert.deepEqual(actions.find((a) => a.cle === "etat")?.applicables, ["P1", "P2"]);
    assert.ok(!actions.some((a) => a.cle === "valider"));
    assert.deepEqual(actions.find((a) => a.cle === "supprimer")?.applicables, ["P1", "P2"]);
  });

  test("un client se désactive s'il est actif, se réactive sinon", () => {
    const actions = actionsGroupees(
      clients,
      [{ name: "C1", disabled: 0 }, { name: "C2", disabled: 1 }],
      tousDroits,
    );
    assert.deepEqual(actions.find((a) => a.cle === "desactiver")?.applicables, ["C1"]);
    assert.deepEqual(actions.find((a) => a.cle === "reactiver")?.applicables, ["C2"]);
  });

  test("les champs modifiables en masse excluent ce qui identifie ou se sérialise", () => {
    const noms = champsModifiables(pistes).map((c) => c.nom);
    assert.ok(noms.includes("status"), "l'état se pose en masse");
    assert.ok(noms.includes("lead_owner"), "le commercial se pose en masse");
    assert.ok(!noms.includes("lead_name"), "dix pistes ne portent pas le même nom");
    const interlocuteurs = RESSOURCES_CRM.find((r) => r.slug === "interlocuteurs")!;
    assert.ok(!champsModifiables(interlocuteurs).some((c) => c.nom === "email_id"), "un e-mail se sérialise en table");
  });
});

describe("l'export", () => {
  const factures = RESSOURCES_ERP.find((r) => r.slug === "factures-vente")!;

  test("point-virgule, virgule décimale, dates françaises, et la marque d'ordre d'octets", () => {
    const csv = enCsv(
      [
        { nom: "name", libelle: "Numéro", type: "texte" },
        { nom: "customer", libelle: "Client", type: "texte" },
        { nom: "posting_date", libelle: "Date", type: "date" },
        { nom: "grand_total", libelle: "Montant TTC", type: "montant" },
        { nom: "status", libelle: "État", type: "etat" },
        { nom: "is_return", libelle: "Avoir", type: "booleen" },
      ],
      [
        { name: "F1", customer: 'Voisin; "S.A"', posting_date: "2026-09-16", grand_total: 1440.5, status: "Unpaid", is_return: 0 },
        { name: "F2", customer: "Fabrex", posting_date: null, grand_total: 0, status: "Paid", is_return: 1 },
      ],
    );
    const lignes = csv.split("\r\n");
    assert.equal(lignes[0], "﻿Numéro;Client;Date;Montant TTC;État;Avoir");
    // Les mêmes mots que la pastille de l'écran : « À encaisser », pas « Unpaid ».
    assert.equal(lignes[1], 'F1;"Voisin; ""S.A""";16/09/2026;1440,5;À encaisser;Non');
    assert.equal(lignes[2], "F2;Fabrex;;0;Payée;Oui");
  });

  test("sans colonne « name », l'identifiant ouvre chaque ligne", () => {
    const csv = enCsv([{ nom: "title", libelle: "Titre", type: "texte" }], [{ name: "T1", title: "x" }]);
    assert.equal(csv.split("\r\n")[1], "T1;x");
  });

  test("le fichier porte l'écran et le jour", () => {
    assert.equal(nomFichierExport(factures, new Date("2026-09-16T10:00:00Z")), "factures-vente-2026-09-16.csv");
  });
});
