import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_ERP } from "@/config/erp";
import { reprisDUneFiche, trierPrefill } from "@/lib/agents/prefill";
import { traduireTerme } from "@/lib/erp/lexique";
import { ressourceParSlug } from "@/config/ressources";
import { avancementCommande, originesDesLignes, peutEncaisser, peutFaireAvoir, resteAEncaisser, libelleMode } from "@/lib/erp/fiche";

/**
 * L'ERP revu le 16/09/2026 : les documents se suivent (devis → commande →
 * livraison → facture → paiement), les tiers se créent depuis les champs, et la
 * fiche d'une facture sait ce qu'il reste à encaisser.
 */

const par = (slug: string) => RESSOURCES_ERP.find((r) => r.slug === slug)!;
const doc = (d: Record<string, unknown>) => ({ name: "X", ...d });

describe("le registre de l'ERP", () => {
  test("les commandes existent, côté vente et côté achat", () => {
    assert.equal(par("commandes").doctype, "Sales Order");
    assert.equal(par("commandes-fournisseur").doctype, "Purchase Order");
  });

  test("⚠️  chaque conversion mène à un écran qui existe, par une méthode d'ERPNext", () => {
    for (const r of RESSOURCES_ERP) {
      for (const c of r.conversions ?? []) {
        assert.match(c.methode, /^erpnext\.[a-z_.]+\.make_[a-z_]+$/, `${r.slug} : ${c.methode}`);
        const cible = ressourceParSlug(c.cible);
        assert.ok(cible && cible.base === "erp", `${r.slug} → ${c.cible} inconnu`);
      }
    }
  });

  test("le cycle de vente est complet", () => {
    const cibles = (slug: string) => (par(slug).conversions ?? []).map((c) => c.cible);
    assert.deepEqual(cibles("devis"), ["factures-vente", "commandes"]);
    assert.deepEqual(cibles("commandes"), ["bons-livraison", "factures-vente"]);
    assert.deepEqual(cibles("bons-livraison"), ["factures-vente"]);
    assert.deepEqual(cibles("commandes-fournisseur"), ["receptions", "factures-achat"]);
    assert.deepEqual(cibles("receptions"), ["factures-achat"]);
  });

  test("⚠️  devis → commande fournit la date de livraison qu'ERPNext exige", () => {
    const conv = par("devis").conversions!.find((c) => c.cible === "commandes")!;
    const complement = conv.complement!({ name: "SAL-QTN-1" });
    assert.match(String(complement.delivery_date), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(String(complement.delivery_date) > new Date().toISOString().slice(0, 10));
  });

  test("un client, un fournisseur, un article se créent depuis le champ qui les cherche", () => {
    const client = par("factures-vente").champs.find((c) => c.nom === "customer")!.creationRapide!;
    assert.deepEqual(client.construire!("Dupont SA"), { customer_name: "Dupont SA", customer_type: "Company" });
    const fournisseur = par("factures-achat").champs.find((c) => c.nom === "supplier")!.creationRapide!;
    assert.deepEqual(fournisseur.construire!("Martin"), { supplier_name: "Martin", supplier_type: "Company" });
    const article = par("devis").lignes!.colonnes.find((c) => c.nom === "item_code")!.creationRapide!;
    assert.deepEqual(article.construire!("Audit"), {
      item_code: "Audit", item_name: "Audit", item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 0,
    });
    // Le devis cherche un client OU un prospect : la création n'existe que pour le client.
    assert.equal(par("devis").champs.find((c) => c.nom === "party_name")!.lienDepuis, "quotation_to");
  });

  test("les factures ont leurs onglets, et la TVA déductible côté achat", () => {
    assert.ok(par("factures-vente").filtreEtat!.onglets.some((o) => o.cle === "retard"));
    const tva = par("factures-achat").champs.find((c) => c.nom === "taxes_and_charges")!;
    assert.equal(tva.lien, "Purchase Taxes and Charges Template");
    assert.equal(tva.lignesTaxe, true);
  });

  test("un paiement porte sa référence — sans elle, un virement ne se valide pas", () => {
    const noms = (par("paiements").champsOptionnels ?? []).map((c) => c.nom);
    assert.deepEqual(noms, ["mode_of_payment", "reference_no", "reference_date"]);
  });

  test("les fiches des tiers et des articles se nomment par leur nom", () => {
    assert.equal(par("clients").champTitre, "customer_name");
    assert.equal(par("fournisseurs").champTitre, "supplier_name");
    assert.equal(par("articles").champTitre, "item_name");
  });
});

describe("ce qu'une fiche de facture déduit", () => {
  test("le reste à encaisser ne vaut que sur une facture validée", () => {
    assert.equal(resteAEncaisser(doc({ docstatus: 1, outstanding_amount: 1200 })), 1200);
    assert.equal(resteAEncaisser(doc({ docstatus: 0, outstanding_amount: 1200 })), 0);
    assert.equal(resteAEncaisser(doc({ docstatus: 1, outstanding_amount: -30 })), 0);
  });

  test("un avoir ne s'encaisse pas et ne se re-fait pas", () => {
    assert.equal(peutEncaisser(doc({ docstatus: 1, outstanding_amount: 100, is_return: 1 })), false);
    assert.equal(peutFaireAvoir(doc({ docstatus: 1, is_return: 1 })), false);
    assert.equal(peutFaireAvoir(doc({ docstatus: 1, is_return: 0 })), true);
    assert.equal(peutFaireAvoir(doc({ docstatus: 0 })), false);
  });

  test("les origines viennent des lignes, dédoublonnées", () => {
    const facture = doc({ items: [{ sales_order: "SAL-ORD-1" }, { sales_order: "SAL-ORD-1" }, { sales_order: "SAL-ORD-2" }, {}] });
    assert.deepEqual(originesDesLignes(facture, "sales_order"), ["SAL-ORD-1", "SAL-ORD-2"]);
  });

  test("l'avancement d'une commande se lit en une ligne", () => {
    assert.equal(avancementCommande(doc({ docstatus: 1, per_delivered: 40, per_billed: 0 }), true), "livré 40 % · facturé 0 %");
    assert.equal(avancementCommande(doc({ docstatus: 1, per_received: 100, per_billed: 50 }), false), "reçu 100 % · facturé 50 %");
    assert.equal(avancementCommande(doc({ docstatus: 0 }), true), null);
  });

  test("les modes de paiement parlent français", () => {
    assert.equal(libelleMode("Wire Transfer"), "Virement");
    assert.equal(libelleMode("Prélèvement"), "Prélèvement");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Ce que la liste de contrôle du 13/10/2026 a relevé dans un vrai espace
 * ══════════════════════════════════════════════════════════════════════════ */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

describe("un mouvement de stock se choisit en français", () => {
  const mouvements = par("mouvements-stock");
  const type = mouvements.champs!.find((c) => c.nom === "stock_entry_type")!;

  test("⚠️  le type est une LISTE : taper « Réception » ne trouvait rien, il fallait écrire « Material Receipt »", () => {
    assert.equal(type.type, "liste");
    assert.equal(type.lien, undefined, "plus de recherche dans ERPNext, où les types sont en anglais");
    assert.deepEqual(type.choix!.map((c) => c.valeur), ["Material Receipt", "Material Issue", "Material Transfer"]);
    for (const c of type.choix!) assert.match(c.libelle, /^(Réception|Sortie de matière|Transfert) — /);
    for (const c of type.choix!) assert.doesNotMatch(c.libelle, /Material|Receipt|Issue|Transfer\b/);
  });

  test("obligatoire, avec un choix posé d'office : la réception, le mouvement qu'on saisit le plus", () => {
    assert.equal(type.requis, true);
    assert.equal(type.defaut, "Material Receipt");
    // Une liste obligatoire sans valeur par défaut afficherait son premier choix sans l'avoir posé.
    assert.ok(type.choix!.some((c) => c.valeur === type.defaut));
  });

  test("la liste et la fiche le disent en français, y compris pour un mouvement né d'une fabrication", () => {
    assert.equal(mouvements.colonnes.find((c) => c.nom === "stock_entry_type")!.type, "terme");
    assert.deepEqual(
      ["Material Receipt", "Material Issue", "Material Transfer", "Material Transfer for Manufacture", "Material Consumption for Manufacture", "Manufacture", "Repack", "Disassemble", "Send to Subcontractor"].map((v) => traduireTerme(v)),
      ["Réception", "Sortie de matière", "Transfert entre entrepôts", "Transfert pour fabrication", "Consommation en fabrication", "Production", "Reconditionnement", "Démontage", "Envoi au sous-traitant"],
    );
    // Une valeur que le lexique ne connaît pas est rendue telle quelle, jamais devinée.
    assert.equal(traduireTerme("Un type inventé"), "Un type inventé");
    // La fiche d'un document passe par le lexique quand la valeur n'est pas un choix de la liste.
    assert.match(lire("src/components/erp/document-view.tsx"), /champ\.choix\?\.find\(\(c\) => c\.valeur === valeur\)\?\.libelle \?\?\s+traduireTerme\(String\(valeur\)\);/);
  });
});

describe("envoyer un devis : l'écran ne promet pas une adresse qui n'existe pas", () => {
  const dialogue = lire("src/components/erp/envoi-email.tsx");
  const reglage = lire("src/components/settings/messagerie.tsx");

  test("⚠️  plus aucune « adresse générale de votre espace » : le serveur refuse tout envoi sans boîte", () => {
    for (const source of [dialogue, reglage]) assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""), /adresse générale/);
    assert.match(lire("src/app/api/mail/envoi/route.ts"), /if \(!boiteId\) \{\s+return NextResponse\.json\(\s+\{ error: "Choisissez l'adresse depuis laquelle envoyer\." \},\s+\{ status: 400 \},/);
    assert.doesNotMatch(lire("src/app/api/mail/expediteurs/route.ts"), /replisurDefaut:/);
  });

  test("sans boîte raccordée : c'est dit AVANT le clic, avec le chemin du réglage", () => {
    assert.match(dialogue, /Aucune boîte d&apos;envoi n&apos;est raccordée : ce message ne peut pas partir d&apos;ici\./);
    assert.match(dialogue, /<Link\s+href="\/settings\/messagerie"/);
    assert.match(dialogue, /Raccorder une boîte/);
    // Le bouton ne promet rien non plus.
    assert.match(dialogue, /disabled=\{envoi \|\| expediteurs\?\.length === 0\}/);
    assert.match(reglage, /Tant qu&apos;aucune ne l&apos;est, vos devis\s+et vos factures ne peuvent pas partir par e-mail depuis NØDE OS\./);
  });
});

describe("la fiche d'une facture relit ses paiements quand elle change", () => {
  const fiche = lire("src/components/erp/fiche-erp.tsx");

  test("⚠️  après un encaissement, « Paiements reçus » ne reste plus sur « Aucun paiement imputé »", () => {
    assert.match(fiche, /version=\{`\$\{ctx\.doc\.modified \?\? ""\}\|\$\{ctx\.doc\.outstanding_amount \?\? ""\}\|\$\{ctx\.doc\.status \?\? ""\}`\}/);
    assert.match(fiche, /\}, \[doctype, nom, version\]\);\s+return \(\s+<Section title=\{vente \? "Paiements reçus" : "Règlements"\}/);
  });
});

describe("un formulaire prérempli dit QUI l'a rempli", () => {
  const formulaire = lire("src/components/erp/formulaire-view.tsx");
  const devis = par("devis");

  test("« depuis » n'est pas un champ : la marque ne s'affiche pas comme une valeur écartée", () => {
    const tri = trierPrefill(devis, new URLSearchParams("quotation_to=Customer&party_name=Client%20A&depuis=fiche"));
    assert.deepEqual(tri.ignores, []);
    assert.deepEqual(Object.keys(tri.retenus).sort(), ["party_name", "quotation_to"]);
  });

  test("⚠️  la marque ne relâche aucun contrôle : une valeur inventée est écartée, d'où qu'elle vienne", () => {
    const tri = trierPrefill(devis, new URLSearchParams("champ_invente=1&quotation_to=Fournisseur&depuis=fiche"));
    assert.deepEqual(tri.ignores.map((i) => i.cle).sort(), ["champ_invente", "quotation_to"]);
  });

  test("seul « depuis=fiche » dit « repris de la fiche »", () => {
    assert.equal(reprisDUneFiche(new URLSearchParams("depuis=fiche")), true);
    for (const autre of ["", "depuis=", "depuis=assistant", "depuis=FICHE", "customer=fiche"]) assert.equal(reprisDUneFiche(new URLSearchParams(autre)), false, autre);
  });

  test("l'écran ne prête plus à node IA ce qu'un bouton de fiche a rempli", () => {
    assert.match(formulaire, /reprisDUneFiche\(parametres\) \? "Repris de la fiche :" : "node IA a prérempli"/);
    assert.match(formulaire, /"Aucun champ de cet écran n'a pu être repris de la fiche\."/);
  });

  test("chaque bouton d'une fiche qui ouvre un formulaire prérempli porte la marque", () => {
    const boutons = [
      ...lire("src/components/erp/fiche-erp.tsx").matchAll(/router\.push\(`(\/(?:erp|crm)\/[a-z-]+\/nouveau\?[^`]+)`\)/g),
      ...lire("src/components/erp/fiche-atelier.tsx").matchAll(/`(\/erp\/[a-z-]+\/nouveau\?[^`]+)`/g),
      ...lire("src/components/crm/fiche.tsx").matchAll(/router\.push\(`(\/(?:erp|crm)\/[a-z-]+\/nouveau\?[^`]+)`\)/g),
    ].map((m) => m[1]);
    assert.equal(boutons.length, 9);
    // « affaire » a son propre mécanisme, côté serveur : il n'est pas un préremplissage par l'adresse.
    const parAdresse = boutons.filter((b) => !b.includes("?affaire="));
    assert.equal(parAdresse.length, 8);
    for (const b of parAdresse) assert.match(b, /&depuis=fiche$/, b);
  });
});
