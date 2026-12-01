/**
 * Essai de la GPAO — d'une commande client à la pièce tracée — contre un VRAI
 * ERPNext : celui du poste de développement, et lui seul.
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-gpao-frappe.sh
 *
 * Le parcours, avec le VRAI code du navigateur (`lib/erp/gpao-api.ts`,
 * `lib/erp/api.ts`) et les vraies règles (`lib/erp/gpao.ts`) :
 *
 *   1. une commande client de 5 axes ; l'axe se fait d'un sous-ensemble, d'une
 *      barre achetée et d'une matière suivie par lot ;
 *   2. le calcul des besoins propose de fabriquer 5 axes et 5 sous-ensembles,
 *      et d'acheter les barres chez leur fournisseur habituel ;
 *   3. les deux ordres sont lancés depuis le calcul — l'axe rattaché à la
 *      commande —, la commande fournisseur est créée ; refaire le calcul ne
 *      repropose plus rien ;
 *   4. le pilotage lit les ordres, place leurs opérations, compte la charge ;
 *      un ordre se déplace ;
 *   5. un salarié « Atelier & stock » contrôle une fiche de travail ;
 *   6. les pièces sont faites et déclarées : un lot naît, et se trace dans les
 *      deux sens jusqu'au lot de matière ; les coûts réels se lisent ;
 *   7. la fiche CRM du client trouve sa commande et l'avancement de sa fabrication.
 *
 * Tout tient dans UNE transaction, annulée en sortant (`pont-navigateur.mts`) ;
 * `ops/essai-gpao-frappe.sh` vérifie qu'aucune table n'a changé de taille.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
  creerDocument,
  fichesDeLOrdre,
  lireDocument,
  listerDocuments,
  mettreEnPause,
  pointerSurLaFiche,
  reprendreOrdre,
  soumettreDocument,
  declarerProduction,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { avancementDe, declarationPossible, etatDeLaFiche, ligneDePointage } from "@/lib/erp/fabrication";
import {
  calculerBesoins,
  chargeDesPostes,
  commandesFournisseur,
  coutsDeLOrdre,
  datesDeplacees,
  ordreDepuisDocument,
  placerOrdre,
  posteDepuisDocument,
  retardDe,
} from "@/lib/erp/gpao";
import {
  chargerAtelier,
  commanderAuSousTraitant,
  commandesDeSousTraitance,
  sousTraitanceDuPoste,
  chargerBesoins,
  clientDeLEntreprise,
  commandesDuClient,
  controlerLaFiche,
  controlesDe,
  creerCommandeFournisseur,
  deplacerOrdre,
  donneesDeCout,
  entrepotsParDefaut,
  lancerProposition,
  lotsDeLOrdre,
  nomenclaturesParDefaut,
  ordresDesCommandes,
  tracer,
} from "@/lib/erp/gpao-api";
import { documentsDe, joindreDocument, preremplir, retirerDocument } from "@/lib/erp/documents-api";
import { numeroDeBorne, rendreDocument } from "@/lib/erp/documents";
import { resoudreNumero } from "@/lib/pointage/affaires";
import { acheverSiFini, fermerSurLaFiche, ouvrirSurLaFiche, sessionSurFiche } from "@/lib/pointage/fiches";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { rolesFrappeDe } from "@/lib/tenancy/roles-frappe";

import { administrer, diagnostic, etape, fermer, refus, reussites, SITE } from "./pont-navigateur";

const DIRIGEANT = process.env.ESSAI_DIRIGEANT ?? "test@gmail.com";
const SALARIE = process.env.ESSAI_SALARIE ?? "test1@gmail.com";
const MARQUE = `essai-gpao-${randomBytes(3).toString("hex")}`;

function jourDans(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const AUJOURDHUI = jourDans(0);

async function pointerEtTerminer(fiche: string, pieces: number): Promise<void> {
  const etat = etatDeLaFiche(await lireDocument("Job Card", fiche));
  const lue = ligneDePointage({ date: AUJOURDHUI, debut: "08:00", fin: "09:00", pieces: String(pieces) }, etat.reste);
  if ("erreur" in lue) throw new Error(lue.erreur);
  await pointerSurLaFiche(fiche, lue.ligne);
  await soumettreDocument("Job Card", fiche);
}

let code = 0;
try {
  console.log(`\n═══ La GPAO, contre l'ERPNext du poste (${SITE}) — transaction annulée à la fin ═══\n`);
  for (const compte of [DIRIGEANT, SALARIE]) {
    assert.ok(await administrer<boolean>({ c: "existe", doctype: "User", nom: compte }), `le compte ${compte} existe sur ${SITE}`);
  }
  await administrer({ c: "planification", active: false });

  console.log("── Le Dirigeant décrit sa pièce et reçoit une commande");
  await administrer({ c: "utilisateur", email: DIRIGEANT });

  const TOUR = `Tour ${MARQUE}`;
  const MONTAGE = `Montage ${MARQUE}`;
  const FOURNISSEUR = `Aciers ${MARQUE}`;
  const BARRE = `BARRE-${MARQUE}`;
  const LOTMAT = `INSERT-${MARQUE}`;
  const SOUS = `SOUS-${MARQUE}`;
  const AXE = `AXE-${MARQUE}`;
  let entrepots = { matiere: "", produits: "" };
  let commande = "";
  let client = "";

  await etape("postes (dont un à horaires), gamme, fournisseur, quatre articles, deux nomenclatures", async () => {
    await creerDocument("Workstation", {
      workstation_name: TOUR,
      hour_rate_labour: 60,
      working_hours: [
        // Ce que la personne tape dans le formulaire du poste : « 08:00 ».
        { start_time: "08:00", end_time: "12:00" },
        { start_time: "13:00", end_time: "16:00" },
      ],
    });
    await creerDocument("Workstation", { workstation_name: MONTAGE, hour_rate_labour: 40 });
    await creerDocument("Operation", { name: `Tournage ${MARQUE}`, workstation: TOUR });
    await creerDocument("Operation", { name: `Montage ${MARQUE}`, workstation: MONTAGE });
    const gammeAxe = await creerDocument("Routing", { routing_name: `Axe ${MARQUE}`, operations: [{ operation: `Tournage ${MARQUE}`, workstation: TOUR, time_in_mins: 60 }] });
    const gammeSous = await creerDocument("Routing", { routing_name: `Sous ${MARQUE}`, operations: [{ operation: `Montage ${MARQUE}`, workstation: MONTAGE, time_in_mins: 30 }] });
    const f = await creerDocument("Supplier", { supplier_name: FOURNISSEUR });
    const article = (c: string, extra: Record<string, unknown> = {}) =>
      creerDocument("Item", { item_code: c, item_name: c, item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1, ...extra });
    entrepots = await entrepotsParDefaut();
    assert.ok(entrepots.matiere && entrepots.produits, "les deux entrepôts d'un atelier existent");
    await article(BARRE, { valuation_rate: 5, lead_time_days: 3, min_order_qty: 20, item_defaults: [{ company: (await lireDocument("Warehouse", entrepots.matiere)).company, default_supplier: f.name }] });
    await article(LOTMAT, { valuation_rate: 2, has_batch_no: 1, create_new_batch: 1, batch_number_series: `LM-${MARQUE}-.###` });
    await article(SOUS);
    await article(AXE, { has_batch_no: 1, create_new_batch: 1, batch_number_series: `LOT-${MARQUE}-.###` });
    const bomSous = await creerDocument("BOM", { item: SOUS, quantity: 1, routing: gammeSous.name, with_operations: 1, operations: [], items: [{ item_code: LOTMAT, qty: 1 }] });
    await soumettreDocument("BOM", bomSous.name);
    const bomAxe = await creerDocument("BOM", { item: AXE, quantity: 1, routing: gammeAxe.name, with_operations: 1, operations: [], items: [{ item_code: BARRE, qty: 2 }, { item_code: SOUS, qty: 1 }] });
    await soumettreDocument("BOM", bomAxe.name);
    const parDefaut = await nomenclaturesParDefaut([AXE, SOUS, BARRE]);
    assert.deepEqual([...parDefaut.keys()].sort(), [AXE, SOUS].sort(), "seuls les articles fabriqués ont une nomenclature par défaut");
  });

  await etape("de la matière suivie par lot entre en stock, et une commande client de 5 axes est validée — SANS entrepôt saisi", async () => {
    const entree = await creerDocument("Stock Entry", {
      stock_entry_type: "Material Receipt",
      items: [{ item_code: LOTMAT, qty: 20, t_warehouse: entrepots.matiere, basic_rate: 2 }],
    });
    await soumettreDocument("Stock Entry", entree.name);
    [client] = (await listerDocuments("Customer", { champs: ["name"], limite: 1 })).map((c) => c.name);
    assert.ok(client, "un client existe sur le site");
    const cmd = await creerDocument("Sales Order", {
      customer: client,
      delivery_date: jourDans(20),
      // Sans entrepôt, comme notre écran de commande (17/10/2026) : ERPNext
      // refusait « Source warehouse required » ; l'axe se fabrique, il part
      // donc des produits finis.
      items: [{ item_code: AXE, qty: 5, rate: 100, delivery_date: jourDans(20) }],
    });
    assert.equal((cmd.items as DocumentFrappe[])[0].warehouse, entrepots.produits);
    await soumettreDocument("Sales Order", cmd.name);
    commande = cmd.name;
  });

  console.log("\n── Le calcul des besoins");
  const calculer = async () => {
    const d = await chargerBesoins();
    assert.ok(d.disponibilites, "le stock est lisible");
    return calculerBesoins({ ...d, disponibilites: d.disponibilites!, aujourdhui: AUJOURDHUI });
  };

  let resultat = await calculer();
  await etape("il propose 5 axes et 5 sous-ensembles à fabriquer, et 20 barres à acheter chez le fournisseur habituel", async () => {
    const fab = resultat.aFabriquer.filter((p) => p.article === AXE || p.article === SOUS);
    assert.deepEqual(fab.map((p) => [p.article, p.quantite, p.niveau]).sort(), [[AXE, 5, 0], [SOUS, 5, 1]].sort());
    assert.deepEqual(fab.find((p) => p.article === AXE)!.pourLesCommandes.map((c) => c.commande), [commande]);
    const barre = resultat.aAcheter.find((a) => a.article === BARRE);
    assert.ok(barre, "la barre est à acheter");
    assert.equal(barre.manque, 10);
    assert.equal(barre.quantite, 20, "arrondie au minimum de commande");
    assert.match(barre.fournisseur, new RegExp(`Aciers ${MARQUE}`));
    assert.ok(!resultat.aAcheter.some((a) => a.article === LOTMAT), "la matière en stock n'est pas rachetée");
  });

  const ordres: Record<string, string> = {};
  await etape("lancer depuis le calcul : deux ordres VALIDÉS, l'axe rattaché à la commande et à sa date", async () => {
    for (const p of resultat.aFabriquer.filter((x) => x.article === AXE || x.article === SOUS)) {
      const r = await lancerProposition(p, entrepots);
      assert.equal(r.lance, true, r.motif);
      ordres[p.article] = r.ordre;
    }
    const axe = await lireDocument("Work Order", ordres[AXE]);
    assert.equal(axe.sales_order, commande);
    assert.equal(axe.expected_delivery_date, jourDans(20));
    assert.equal(axe.docstatus, 1);
  });

  await etape("la commande fournisseur est créée en brouillon, une par fournisseur, avec l'entrepôt de matière, le prix connu et la TVA", async () => {
    const groupes = commandesFournisseur(resultat.aAcheter.filter((a) => a.article === BARRE));
    assert.equal(groupes.length, 1);
    const nom = await creerCommandeFournisseur(groupes[0].fournisseur, groupes[0].lignes, entrepots.matiere, AUJOURDHUI);
    const po = await lireDocument("Purchase Order", nom);
    assert.equal(po.docstatus, 0);
    assert.deepEqual((po.items as DocumentFrappe[]).map((i) => [i.item_code, i.qty, i.warehouse]), [[BARRE, 20, entrepots.matiere]]);
    // Le prix connu (coût unitaire 5 €) et la TVA déductible par défaut — la
    // commande partait à 0 € et sans TVA (17/10/2026).
    assert.equal((po.items as DocumentFrappe[])[0].rate, 5);
    assert.ok(po.taxes_and_charges, "le modèle de TVA déductible par défaut est posé");
    assert.ok(Number(po.total_taxes_and_charges) > 0, "la TVA est calculée");
    await soumettreDocument("Purchase Order", nom);
  });

  resultat = await calculer();
  await etape("refait, le calcul ne repropose rien : ce qui est lancé et commandé couvre la commande", async () => {
    assert.ok(!resultat.aFabriquer.some((p) => p.article === AXE || p.article === SOUS), JSON.stringify(resultat.aFabriquer));
    assert.ok(!resultat.aAcheter.some((a) => a.article === BARRE || a.article === LOTMAT), JSON.stringify(resultat.aAcheter));
  });

  console.log("\n── Le pilotage de l'atelier");
  await etape("il lit les ordres et les postes, place les opérations aux horaires du tour, et compte la charge", async () => {
    const d = await chargerAtelier();
    const postes = d.postes.map(posteDepuisDocument);
    const tour = postes.find((p) => p.nom === TOUR);
    assert.ok(tour);
    assert.equal(tour.heuresParJour, 7, "8 h – 12 h et 13 h – 16 h");
    assert.equal(tour.horairesSupposes, false);
    assert.equal(postes.find((p) => p.nom === MONTAGE)?.horairesSupposes, true);
    const axe = d.ordres.find((o) => o.name === ordres[AXE]);
    assert.ok(axe, "l'ordre lancé est lu, avec ses opérations");
    assert.equal(d.clients.get(commande) !== undefined, true, "le client de la commande est lu");
    const o = ordreDepuisDocument(axe);
    assert.equal(o.operations[0].minutes, 300, "60 min × 5 pièces");
    const parNom = new Map(postes.map((p) => [p.nom, p]));
    const p = placerOrdre(o, parNom, AUJOURDHUI);
    assert.equal(p.heuresRestantes, 5);
    assert.notEqual(retardDe(o, p, AUJOURDHUI), "en-retard");
    const charge = chargeDesPostes([p], postes, AUJOURDHUI, 6);
    assert.equal(charge.find((c) => c.poste === TOUR)!.semaines.reduce((s, x) => s + x.charge, 0) + charge.find((c) => c.poste === TOUR)!.auDela, 5);
  });

  await etape("déplacer un ordre lancé : ses deux dates changent, rien d'autre", async () => {
    const avant = await lireDocument("Work Order", ordres[AXE]);
    const dates = datesDeplacees(String(avant.planned_start_date).slice(0, 10), 3, 1);
    await deplacerOrdre(ordres[AXE], dates);
    const apres = await lireDocument("Work Order", ordres[AXE]);
    assert.equal(String(apres.planned_start_date), dates.planned_start_date);
    assert.equal(String(apres.planned_end_date), dates.planned_end_date);
    assert.equal(apres.qty, avant.qty);
  });

  console.log("\n── Un salarié « Atelier & stock » contrôle et fabrique");
  const rolesDAvant = await administrer<string[]>({ c: "roles", email: SALARIE, rendre: true });
  const [ficheSous] = await fichesDeLOrdre(ordres[SOUS]);

  await etape("SANS « Quality Manager » (le rôle d'atelier d'avant), le contrôle qualité est refusé", async () => {
    await administrer({ c: "roles", email: SALARIE, roles: ["Manufacturing User", "Stock User", "Sales User"] });
    await administrer({ c: "utilisateur", email: SALARIE });
    await refus(() => controlerLaFiche(ficheSous, { accepte: true, echantillon: 1, remarques: "" }));
  });

  await etape("avec le rôle d'atelier tel qu'il est calculé aujourd'hui, il contrôle : le contrôle est validé et rattaché à la fiche", async () => {
    await administrer({ c: "utilisateur", email: DIRIGEANT });
    await administrer({ c: "roles", email: SALARIE, roles: rolesFrappeDe(["Sales User", "Manufacturing User"], "employee") });
    await administrer({ c: "utilisateur", email: SALARIE });
    const fiche = await lireDocument("Job Card", ficheSous.name);
    assert.match(await refus(() => controlerLaFiche(fiche, { accepte: false, echantillon: 2, remarques: "  " })), /motif/);
    const qi = await controlerLaFiche(fiche, { accepte: true, echantillon: 2, remarques: "Cotes conformes" });
    const lus = await controlesDe(ficheSous.name);
    assert.deepEqual(lus.map((c) => [c.name, c.status, c.docstatus]), [[qi, "Accepted", 1]]);
    assert.equal((await lireDocument("Job Card", ficheSous.name)).quality_inspection, qi);
  });

  let lotAxe = "";
  let lotMatiere = "";
  await etape("le sous-ensemble est pointé à l'écran, l'axe À LA BORNE, qui termine sa fiche et DÉCLARE seule : un lot d'axes naît", async () => {
    await pointerEtTerminer(ficheSous.name, 5);
    await declarerProduction(ordres[SOUS], 5);
    const [ficheAxe] = await fichesDeLOrdre(ordres[AXE]);
    // Les barres arrivent : la réception de la commande fournisseur n'est pas
    // l'objet de l'essai, une entrée suffit.
    await administrer({ c: "utilisateur", email: DIRIGEANT });
    const entree = await creerDocument("Stock Entry", { stock_entry_type: "Material Receipt", items: [{ item_code: BARRE, qty: 20, t_warehouse: entrepots.matiere, basic_rate: 5 }] });
    await soumettreDocument("Stock Entry", entree.name);
    // ── La BORNE pointe la fiche de l'axe (16/10/2026) : son vrai code
    //    serveur, avec la clé de la personne qui l'a installée (le Dirigeant).
    const cible: FrappeTarget = { baseUrl: "http://bench", site: SITE, apiKey: "sans-objet", apiSecret: "sans-objet", dedicated: true };
    if (!(await administrer<boolean>({ c: "existe", doctype: "Gender", nom: "Male" }))) {
      await creerDocument("Gender", { gender: "Male" });
    }
    const operateur = (await creerDocument("Employee", {
      first_name: `Opérateur ${MARQUE}`,
      gender: "Male",
      date_of_birth: "1990-01-01",
      date_of_joining: "2020-01-01",
      company: (await lireDocument("Work Order", ordres[AXE])).company,
    })).name;
    const numero = ficheAxe.name.match(/(\d+)$/)![1];
    const resolue = await resoudreNumero(cible, numero);
    assert.ok(resolue.ok && resolue.affaire.type === "fiche" && resolue.affaire.id === ficheAxe.name, JSON.stringify(resolue));
    assert.equal(await sessionSurFiche(cible, operateur), null);
    await ouvrirSurLaFiche(cible, ficheAxe.name, operateur, horodatageFrappe());
    const session = await sessionSurFiche(cible, operateur);
    assert.equal(session?.fiche, ficheAxe.name, "la session ouverte est lue sur la fiche");
    assert.equal((await lireDocument("Job Card", ficheAxe.name)).status, "Work In Progress");
    // Refermée dans la seconde, AVEC des pièces : gardée, étirée à une minute.
    assert.equal(await fermerSurLaFiche(cible, session!, horodatageFrappe(), 5), false);
    assert.equal(await sessionSurFiche(cible, operateur), null);
    const fiche = await lireDocument("Job Card", ficheAxe.name);
    assert.equal(fiche.total_completed_qty, 5, "les pièces de la borne sont sur la fiche");
    assert.equal(Math.round(Number(fiche.total_time_in_mins)), 1);
    // La dernière pièce pointée achève (18/10/2026) : fiche terminée, et les
    // 5 axes déclarés par la borne — personne n'a cliqué.
    assert.deepEqual(await acheverSiFini(cible, ficheAxe.name), { ficheTerminee: true, declarees: 5 });
    assert.equal((await lireDocument("Job Card", ficheAxe.name)).docstatus, 1);
    assert.equal((await lireDocument("Work Order", ordres[AXE])).produced_qty, 5);
    // Rejouée, elle ne refait rien.
    assert.deepEqual(await acheverSiFini(cible, ficheAxe.name), { ficheTerminee: false, declarees: 0 });
    await administrer({ c: "utilisateur", email: SALARIE });
    const lots = await lotsDeLOrdre(ordres[AXE]);
    assert.equal(lots.produits.length, 1);
    lotAxe = lots.produits[0].lots[0].lot;
    assert.match(lotAxe, new RegExp(`^LOT-${MARQUE}-`));
    const lotsSous = await lotsDeLOrdre(ordres[SOUS]);
    lotMatiere = lotsSous.consommes.find((m) => m.article === LOTMAT)!.lots[0].lot;
    assert.match(lotMatiere, new RegExp(`^LM-${MARQUE}-`));
  });

  console.log("\n── La traçabilité, par le filtre sur la table enfant des lots");
  await etape("remonter le lot d'axes : sa déclaration, son ordre, et les composants sortis avec lui", async () => {
    const t = await tracer(lotAxe);
    assert.equal(t.genre, "lot");
    assert.equal(t.article, AXE);
    const entree = t.mouvements.find((m) => m.entree);
    assert.ok(entree?.pieceLue?.fabrication);
    assert.equal(entree.pieceLue.ordre, ordres[AXE]);
    assert.deepEqual(entree.lots, [{ lot: lotAxe, serie: "", quantite: 5 }]);
  });

  await etape("descendre le lot de matière : il est entré par une réception, puis a servi à fabriquer", async () => {
    const t = await tracer(lotMatiere);
    assert.equal(t.genre, "lot");
    assert.ok(t.mouvements.some((m) => m.entree && m.pieceLue?.type === "Stock Entry" && !m.pieceLue.fabrication));
    const sortie = t.mouvements.find((m) => !m.entree);
    assert.equal(sortie?.pieceLue?.ordre, ordres[SOUS]);
  });

  await etape("un lot inconnu : rien, sans erreur", async () => {
    const t = await tracer(`INCONNU-${MARQUE}`);
    assert.equal(t.genre, null);
    assert.equal(t.mouvements.length, 0);
  });

  await etape("les coûts réels de l'axe : la matière sortie et le temps pointé à la borne, contre le prévu", async () => {
    const axe = await lireDocument("Work Order", ordres[AXE]);
    const { declarations, nomenclature } = await donneesDeCout(axe);
    const c = coutsDeLOrdre(axe, declarations, nomenclature);
    assert.equal(c.operationsPrevues, 300, "5 h de tour à 60 €");
    assert.equal(Math.round(c.operationsReelles), 1, "1 min pointée à la borne, à 60 € de l'heure");
    assert.ok((c.matiereReelle ?? 0) > 0, "la matière sortie a une valeur");
    assert.ok(c.unitaireReel !== null && c.ecart !== null);
  });

  console.log("\n── Réglage, sous-traitance, documents (16/10/2026)");
  await administrer({ c: "utilisateur", email: DIRIGEANT });
  const TRAITEMENT = `Traitement ${MARQUE}`;
  const PIGNON = `PIGNON-${MARQUE}`;
  let ordrePignon = "";
  let ficheTrempe = "";

  await etape("un poste sous-traité (4 jours), une gamme avec RÉGLAGE : l'ordre compte le réglage une fois", async () => {
    await creerDocument("Workstation", { workstation_name: TRAITEMENT, hour_rate_labour: 0, nodeos_sous_traitance: 1, nodeos_delai_jours: 4 });
    await creerDocument("Operation", { name: `Réglage ${MARQUE}`, workstation: TOUR });
    await creerDocument("Operation", { name: `Trempe ${MARQUE}`, workstation: TRAITEMENT });
    const gamme = await creerDocument("Routing", {
      routing_name: `Pignon ${MARQUE}`,
      operations: [
        { operation: `Réglage ${MARQUE}`, workstation: TOUR, time_in_mins: 60, fixed_time: 1 },
        { operation: `Tournage ${MARQUE}`, workstation: TOUR, time_in_mins: 6 },
        { operation: `Trempe ${MARQUE}`, workstation: TRAITEMENT, time_in_mins: 1 },
      ],
    });
    await creerDocument("Item", { item_code: PIGNON, item_name: PIGNON, item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1 });
    const bom = await creerDocument("BOM", { item: PIGNON, quantity: 1, routing: gamme.name, with_operations: 1, operations: [], items: [{ item_code: BARRE, qty: 1 }] });
    await soumettreDocument("BOM", bom.name);
    const of = await creerDocument("Work Order", {
      production_item: PIGNON,
      bom_no: bom.name,
      qty: 10,
      source_warehouse: entrepots.matiere,
      fg_warehouse: entrepots.produits,
      planned_start_date: `${jourDans(1)} 08:00:00`,
    });
    ordrePignon = of.name;
    await soumettreDocument("Work Order", ordrePignon);
    const doc = await lireDocument("Work Order", ordrePignon);
    assert.deepEqual((doc.operations as DocumentFrappe[]).map((o) => o.time_in_mins), [60, 60, 10], "réglage 60 une fois, 6 × 10, trempe 1 × 10");
    ficheTrempe = (await fichesDeLOrdre(ordrePignon)).find((f) => f.operation === `Trempe ${MARQUE}`)?.name ?? "";
    assert.ok(ficheTrempe);
  });

  await etape("le pilotage lit le réglage sur la nomenclature, et place la trempe chez le sous-traitant", async () => {
    const d = await chargerAtelier();
    const pignon = d.ordres.find((o) => o.name === ordrePignon)!;
    const o = ordreDepuisDocument(pignon, d.reglages.get(String(pignon.bom_no)));
    assert.deepEqual(o.operations.map((x) => x.fixe), [true, false, false]);
    const postes = d.postes.map(posteDepuisDocument);
    const traitement = postes.find((p) => p.nom === TRAITEMENT)!;
    assert.equal(traitement.sousTraite, true);
    assert.equal(traitement.delaiJours, 4);
    const p = placerOrdre(o, new Map(postes.map((x) => [x.nom, x])), AUJOURDHUI);
    assert.equal(p.occupations.filter((x) => x.sousTraite).length, 4, "quatre jours chez le sous-traitant");
    assert.equal(p.heuresRestantes, 2, "2 h de tour ; la trempe ne charge pas l'atelier");
    assert.ok(!chargeDesPostes([p], postes, AUJOURDHUI).some((c) => c.poste === TRAITEMENT));
  });

  await etape("depuis la fiche de trempe : la commande au sous-traitant, en brouillon, retrouvée par la fiche", async () => {
    const fiche = await lireDocument("Job Card", ficheTrempe);
    const st = await sousTraitanceDuPoste(String(fiche.workstation));
    assert.deepEqual(st, { delaiJours: 4 });
    assert.equal(await sousTraitanceDuPoste(TOUR), null, "un poste de l'atelier n'est pas sous-traité");
    const fournisseur = (await listerDocuments("Supplier", { champs: ["name"], filtres: { supplier_name: FOURNISSEUR }, limite: 1 }))[0].name;
    const po = await commanderAuSousTraitant(fiche, fournisseur, st!.delaiJours, AUJOURDHUI);
    const lu = await lireDocument("Purchase Order", po);
    assert.equal(lu.docstatus, 0);
    const [ligne] = lu.items as DocumentFrappe[];
    assert.equal(ligne.item_code, `Sous-traitance Trempe ${MARQUE}`);
    assert.equal(ligne.qty, 10);
    assert.deepEqual((await commandesDeSousTraitance(fiche.name)).map((c) => c.name), [po]);
    // Une deuxième commande réutilise la même prestation.
    await commanderAuSousTraitant(fiche, fournisseur, 4, AUJOURDHUI);
    assert.equal((await listerDocuments("Item", { champs: ["name"], filtres: { name: ["like", `Sous-traitance Trempe ${MARQUE}%`] }, limite: 5 })).length, 1);
  });

  await etape("un salarié d'atelier joint un plan à l'ordre validé, avec sa catégorie ; il le liste, puis le retire", async () => {
    await administrer({ c: "roles", email: SALARIE, roles: rolesFrappeDe(["Sales User", "Manufacturing User"], "employee") });
    await administrer({ c: "utilisateur", email: SALARIE });
    const plan = new Blob([`Plan du pignon ${MARQUE} — cote Ø20 ± 0,02`], { type: "text/plain" });
    const nom = await joindreDocument(plan, `plan-${MARQUE}.txt`, "Work Order", ordrePignon, "plan");
    const docs = await documentsDe("Work Order", ordrePignon);
    assert.deepEqual(docs.map((d) => [d.nom, d.fichier, d.categorie]), [[nom, `plan-${MARQUE}.txt`, "plan"]]);
    assert.match(docs[0].url, /^\/private\/files\//, "privé : il ne s'ouvre qu'avec une session");
    await assert.rejects(() => joindreDocument(new Blob([]), "vide.txt", "Work Order", ordrePignon, "autre"), /vide/);
    await retirerDocument(nom);
    assert.deepEqual(await documentsDe("Work Order", ordrePignon), []);
  });

  await etape("la fiche suiveuse se préremplit depuis l'ordre : ses fiches de travail et le numéro de borne", async () => {
    const doc = await lireDocument("Work Order", ordrePignon);
    const d = await preremplir("fiche-suiveuse", "Work Order", doc, AUJOURDHUI);
    assert.equal(d.reference, ordrePignon);
    assert.equal(d.quantite, "10");
    assert.equal(d.operations.length, 3);
    assert.ok(d.entreprise.length > 0, "le nom de l'entreprise");
    const html = rendreDocument("fiche-suiveuse", d);
    for (const op of d.operations) assert.ok(html.includes(`class="borne">${numeroDeBorne(op.fiche)}<`), op.fiche);
  });

  console.log("\n── Les derniers trous de l'atelier (17/10/2026)");
  await administrer({ c: "utilisateur", email: DIRIGEANT });
  const RONDELLE = `RONDELLE-${MARQUE}`;
  let ordreRondelle = "";

  await etape("une opération « par lots » de 4 : l'ordre de 10 naît avec des fiches de 4, 4 et 2", async () => {
    await creerDocument("Operation", { name: `Découpe ${MARQUE}`, workstation: TOUR, create_job_card_based_on_batch_size: 1 });
    const gamme = await creerDocument("Routing", {
      routing_name: `Rondelle ${MARQUE}`,
      operations: [{ operation: `Découpe ${MARQUE}`, workstation: TOUR, time_in_mins: 3, batch_size: 4 }],
    });
    await creerDocument("Item", { item_code: RONDELLE, item_name: RONDELLE, item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1 });
    const bom = await creerDocument("BOM", { item: RONDELLE, quantity: 1, routing: gamme.name, with_operations: 1, operations: [], items: [{ item_code: BARRE, qty: 1 }] });
    await soumettreDocument("BOM", bom.name);
    const entree = await creerDocument("Stock Entry", { stock_entry_type: "Material Receipt", items: [{ item_code: BARRE, qty: 10, t_warehouse: entrepots.matiere, basic_rate: 5 }] });
    await soumettreDocument("Stock Entry", entree.name);
    ordreRondelle = (await creerDocument("Work Order", {
      production_item: RONDELLE,
      bom_no: bom.name,
      qty: 10,
      source_warehouse: entrepots.matiere,
      fg_warehouse: entrepots.produits,
      planned_start_date: `${jourDans(1)} 08:00:00`,
    })).name;
    await soumettreDocument("Work Order", ordreRondelle);
    assert.deepEqual((await fichesDeLOrdre(ordreRondelle)).map((f) => f.for_quantity), [4, 4, 2]);
  });

  await etape("le premier lot fini se déclare tout de suite, sans perte ; ERPNext refuse d'en déclarer plus", async () => {
    const [premiere] = await fichesDeLOrdre(ordreRondelle);
    const etat = etatDeLaFiche(await lireDocument("Job Card", premiere.name));
    const lue = ligneDePointage({ date: AUJOURDHUI, debut: "13:00", fin: "13:30", pieces: "4" }, etat.reste);
    if ("erreur" in lue) throw new Error(lue.erreur);
    await pointerSurLaFiche(premiere.name, lue.ligne);
    await soumettreDocument("Job Card", premiere.name);
    const d = declarationPossible(avancementDe(await lireDocument("Work Order", ordreRondelle)));
    assert.ok(d.possible && d.partielle, JSON.stringify(d));
    assert.equal(d.possible && d.quantite, 4);
    await declarerProduction(ordreRondelle, 4);
    const apres = await lireDocument("Work Order", ordreRondelle);
    assert.equal(apres.produced_qty, 4);
    assert.equal(apres.process_loss_qty, 0, "aucune perte comptée");
    assert.equal(declarationPossible(avancementDe(apres)).possible, false, "rien d'autre de fini");
    await refus(() => declarerProduction(ordreRondelle, 4));
  });

  await etape("en PAUSE, l'ordre refuse tout pointage (message en français) ; REPRIS, il s'y pointe de nouveau", async () => {
    await mettreEnPause(ordreRondelle);
    assert.equal((await lireDocument("Work Order", ordreRondelle)).status, "Stopped");
    const [, deuxieme] = await fichesDeLOrdre(ordreRondelle);
    const ligne = { from_time: `${AUJOURDHUI} 14:00:00`, to_time: `${AUJOURDHUI} 14:30:00`, completed_qty: 4 };
    assert.match(await refus(() => pointerSurLaFiche(deuxieme.name, ligne)), /en pause ou clos : reprenez-le/);
    await reprendreOrdre(ordreRondelle);
    assert.equal((await lireDocument("Work Order", ordreRondelle)).status, "In Process");
    await pointerSurLaFiche(deuxieme.name, ligne);
    assert.equal((await lireDocument("Job Card", deuxieme.name)).total_completed_qty, 4);
  });

  await etape("la borne achève un LOT : sa fiche se termine, ses 4 pièces seules entrent en stock ; une fiche incomplète attend", async () => {
    const cible: FrappeTarget = { baseUrl: "http://bench", site: SITE, apiKey: "sans-objet", apiSecret: "sans-objet", dedicated: true };
    const [, deuxieme, troisieme] = await fichesDeLOrdre(ordreRondelle);
    assert.deepEqual(await acheverSiFini(cible, deuxieme.name), { ficheTerminee: true, declarees: 4 });
    assert.equal((await lireDocument("Work Order", ordreRondelle)).produced_qty, 8);
    // 1 pièce sur 2 : ni terminée, ni perte devinée.
    await pointerSurLaFiche(troisieme.name, { from_time: `${AUJOURDHUI} 15:00:00`, to_time: `${AUJOURDHUI} 15:10:00`, completed_qty: 1 });
    assert.deepEqual(await acheverSiFini(cible, troisieme.name), { ficheTerminee: false, declarees: 0 });
    const t = await lireDocument("Job Card", troisieme.name);
    assert.equal(t.docstatus, 0);
    assert.equal((await lireDocument("Work Order", ordreRondelle)).process_loss_qty, 0);
  });

  console.log("\n── La fiche CRM du client");
  await etape("sa commande, et l'avancement de la fabrication qui la sert", async () => {
    await administrer({ c: "utilisateur", email: DIRIGEANT });
    // Le panneau de la fiche CRM part du NOM de l'entreprise.
    const nomAffiche = String((await lireDocument("Customer", client)).customer_name);
    assert.equal(await clientDeLEntreprise(nomAffiche), client);
    assert.equal(await clientDeLEntreprise(`Inconnue ${MARQUE}`), null);
    const cmds = await commandesDuClient(client);
    assert.ok(cmds.some((c) => c.name === commande));
    const of = await ordresDesCommandes([commande]);
    assert.deepEqual(of.map((o) => [o.name, o.status, o.produced_qty]), [[ordres[AXE], "Completed", 5]]);
  });

  await administrer({ c: "utilisateur", email: DIRIGEANT });
  await administrer({ c: "roles", email: SALARIE, roles: rolesDAvant });
  console.log(`\n${reussites()} vérifications réussies contre l'ERPNext du poste.`);
} catch (err) {
  code = 1;
  console.error(`\n✘ ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  console.error(diagnostic());
} finally {
  if (!(await fermer())) {
    code = 1;
    console.error("✘ Le pont n'a pas confirmé l'annulation de la transaction.");
  } else {
    console.log("Transaction annulée : rien n'est enregistré sur le site.");
  }
}
process.exit(code);
