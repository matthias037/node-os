import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_ERP, ongletSansFiltre, type ChampErp, type RessourceErp } from "@/config/erp";
import { TOUTES_RESSOURCES } from "@/config/ressources";
import { actionsGroupees, enCsv, type DroitsListe } from "@/lib/erp/actions-groupees";
import {
  annulerDocument,
  cloreOrdre,
  creerDocument,
  declarerProduction,
  ficheQuiRemplace,
  pointerSurLaFiche,
  recreerLaFiche,
  retirerPointage,
  rouvrirLaFiche,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { ETATS, ETATS_PAR_DOCTYPE, etatDe, libelleEtat } from "@/lib/erp/etats";
import {
  METHODES_DE_FABRICATION,
  argumentsDePreparation,
  avancementDe,
  avertissementDeFin,
  besoinsDeMatiere,
  cleDeStock,
  copieAmendee,
  declarationPossible,
  dureeLisible,
  etatDeLaFiche,
  ligneDePointage,
  messageDAtelier,
  nombreLisible,
  ordreAEnregistrer,
  ordreIncomplet,
  plageLisible,
  prochaineFiche,
  quantiteDeclaree,
} from "@/lib/erp/fabrication";

/**
 * Lancer et suivre une fabrication (13/10/2026).
 *
 * Constat de départ, mesuré sur un vrai ERPNext : un ordre de fabrication créé
 * depuis nos écrans ne se validait pas, et ses fiches de travail n'existaient
 * pas. Ces essais fixent :
 *
 *   • ce que l'écran d'un ordre envoie — un ordre PRÉPARÉ par ERPNext, sans
 *     entrepôt d'en-cours, avec l'entrepôt de matière sur chaque ligne ;
 *   • ce qu'on peut y déclarer, et quand : en plusieurs fois sans opérations,
 *     en UNE fois avec ;
 *   • la fiche de travail : un temps a un début et une fin, terminer avant la
 *     fin compte des pièces en perte et le dit, rouvrir annule ET recrée ;
 *   • les gestes génériques retirés de ces deux écrans, sur la fiche comme
 *     dans les listes ;
 *   • un état dit dans les mots de SON type de document ;
 *   • les refus d'ERPNext, recopiés tels qu'il les a rendus, et leur traduction.
 *
 * Les rôles — qui peut lancer, pointer, déclarer — ont leurs essais à part :
 * `tests/roles-frappe.test.mts`.
 *
 * Aucun de ces essais ne parle à ERPNext : les charges qu'ils fixent ont été
 * rejouées à part, sur un vrai site.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ecran = (slug: string): RessourceErp => {
  const r = RESSOURCES_ERP.find((x) => x.slug === slug);
  assert.ok(r, `l'ERP a un écran « ${slug} »`);
  return r;
};
const champ = (r: RessourceErp, nom: string): ChampErp => {
  const c = [...r.champs, ...(r.champsOptionnels ?? [])].find((x) => x.nom === nom);
  assert.ok(c, `« ${r.slug} » déclare le champ ${nom}`);
  return c;
};

const ordres = ecran("ordres-fabrication");
const fiches = ecran("fiches-travail");
const devis = ecran("devis");

const TOUS_LES_DROITS: DroitsListe = { ecrire: true, supprimer: true, valider: true, annuler: true };

// ── L'écran d'un ordre ────────────────────────────────────────────────────

describe("l'écran d'un ordre de fabrication", () => {
  test("il demande la pièce, la nomenclature, la quantité, deux entrepôts et une date", () => {
    assert.deepEqual(
      ordres.champs.map((c) => c.nom),
      ["production_item", "bom_no", "qty", "source_warehouse", "fg_warehouse", "planned_start_date"],
    );
    assert.ok(ordres.champs.every((c) => c.requis), "tous obligatoires : aucun n'a de repli chez ERPNext");
    assert.equal(ordres.champsOptionnels, undefined);
  });

  test("seules les nomenclatures VALIDÉES et actives sont proposées : un brouillon fait refuser la préparation", () => {
    assert.deepEqual(champ(ordres, "bom_no").filtresLien, { docstatus: 1, is_active: 1 });
  });

  test("une quantité nulle est refusée ICI : ERPNext l'accepte, et l'ordre naît vide", () => {
    const controler = champ(ordres, "qty").controler;
    assert.ok(controler);
    assert.equal(controler(1, {}), null);
    assert.equal(controler(0.5, {}), null);
    assert.equal(controler("12", {}), null);
    for (const refuse of [0, -3, "0", "abc"]) {
      assert.equal(controler(refuse, {}), "La quantité doit être supérieure à zéro.");
    }
  });

  test("les deux entrepôts sont proposés d'office, sous leur nom anglais OU français, et jamais un regroupement", () => {
    const matiere = champ(ordres, "source_warehouse");
    const finis = champ(ordres, "fg_warehouse");
    for (const c of [matiere, finis]) {
      assert.equal(c.lien, "Warehouse");
      assert.equal(c.requis, true);
      assert.deepEqual(c.filtresLien, { is_group: 0 });
      assert.equal(c.sansSuffixeSociete, true);
      assert.equal(c.defautServeur?.doctype, "Warehouse");
      assert.equal(c.defautServeur?.filtres.is_group, 0);
    }
    assert.deepEqual(matiere.defautServeur?.filtres.warehouse_name, ["in", ["Stores", "Magasins"]]);
    assert.deepEqual(finis.defautServeur?.filtres.warehouse_name, ["in", ["Finished Goods", "Produits finis"]]);
  });

  test("aucun champ d'entrepôt d'en-cours : c'est lui qui bloquait le lancement", () => {
    assert.ok(!ordres.champs.some((c) => c.nom === "wip_warehouse"));
    // Et l'ordre envoyé n'en pose aucun : celui du brouillon d'ERPNext (vide) reste.
    assert.equal(ordreAEnregistrer(BROUILLON, SAISIE).wip_warehouse, null);
    assert.ok(!("wip_warehouse" in ordreAEnregistrer({ doctype: "Work Order" }, SAISIE)));
  });

  test("valider un ordre, c'est le LANCER — sur la fiche comme dans la liste", () => {
    assert.deepEqual(ordres.motValider, {
      libelle: "Lancer la fabrication",
      enCours: "Lancement…",
      groupe: "Lancer",
      participe: "lancé",
    });
    // Le mot n'est donné qu'à lui : partout ailleurs « Valider » dit vrai.
    assert.deepEqual(
      TOUTES_RESSOURCES.filter((r) => r.motValider).map((r) => r.slug),
      ["ordres-fabrication"],
    );
  });

  test("ce qu'ERPNext calcule — pièces produites, perdues, coût prévu et réel — est montré, jamais saisi", () => {
    assert.deepEqual(
      ordres.champsCalcules?.map((c) => c.nom),
      ["produced_qty", "process_loss_qty", "planned_operating_cost", "actual_operating_cost"],
    );
    const saisis = new Set(ordres.champs.map((c) => c.nom));
    assert.ok(ordres.champsCalcules?.every((c) => !saisis.has(c.nom)));
  });
});

// ── L'écran des fiches de travail ─────────────────────────────────────────

describe("l'écran des fiches de travail", () => {
  test("aucun champ de saisie : une fiche naît du lancement d'un ordre, jamais d'un formulaire", () => {
    assert.deepEqual(fiches.champs, []);
    assert.equal(fiches.champsOptionnels, undefined);
    // Les deux pages refusent une ressource sans champ : ni « Nouvelle fiche »,
    // ni « Modifier », même par l'adresse.
    for (const page of ["src/app/erp/[ressource]/nouveau/page.tsx", "src/app/erp/[ressource]/[id]/modifier/page.tsx"]) {
      assert.match(lire(page), /if \(!ressource \|\| ressource\.champs\.length === 0\) notFound\(\);/);
    }
  });

  test("la fiche montre l'ordre, la pièce, l'opération, le poste et les quantités", () => {
    assert.deepEqual(
      fiches.champsCalcules?.map((c) => c.nom),
      ["work_order", "production_item", "operation", "workstation", "for_quantity", "total_completed_qty", "process_loss_qty"],
    );
  });

  test("la liste s'ouvre sur « À faire », avec son propre message quand il n'y a rien", () => {
    const [premier, , dernier] = fiches.filtreEtat!.onglets;
    assert.equal(premier.cle, "a-faire");
    assert.deepEqual(premier.valeurs, ["Open", "Work In Progress", "Material Transferred", "On Hold"]);
    assert.equal(premier.vide?.titre, "Rien à faire pour l'instant");
    assert.match(premier.vide?.description ?? "", /naissent quand un ordre de fabrication est lancé/);
    assert.equal(dernier.libelle, "Toutes");
    assert.equal(dernier.valeurs, undefined);
  });

  test("l'onglet qui montre TOUT est trouvé où qu'il soit rangé", () => {
    assert.equal(ongletSansFiltre(fiches.filtreEtat)?.libelle, "Toutes");
    assert.equal(ongletSansFiltre(ordres.filtreEtat)?.libelle, "Tous");
    assert.equal(ongletSansFiltre(undefined), undefined);
    assert.equal(ongletSansFiltre({ champ: "status", onglets: [{ cle: "a", libelle: "A", valeurs: ["X"] }] }), undefined);
    // La liste s'en sert pour dire où revenir — plus « le premier onglet », qui
    // serait ici celui qu'on regarde déjà.
    const liste = lire("src/components/erp/liste-view.tsx");
    assert.match(liste, /Revenez à « \$\{ongletSansFiltre\(ressource\.filtreEtat\)\?\.libelle \?\? "Tous"\} »/);
    assert.doesNotMatch(liste, /Revenez à « \$\{ressource\.filtreEtat\?\.onglets\[0\]/);
    assert.match(liste, /ongletFiltrant\.vide\?\.description \?\?/);
  });

  test("deux listes s'ouvrent sur ce qui est À FAIRE — les fiches de travail et les relances —, toutes les autres sur « Tous »", () => {
    const ouvertesSurUnFiltre = TOUTES_RESSOURCES.filter((r) => (r.filtreEtat?.onglets[0].valeurs?.length ?? 0) > 0);
    assert.deepEqual(ouvertesSurUnFiltre.map((r) => `${r.base}/${r.slug}`).sort(), ["crm/relances", "erp/fiches-travail"]);
  });

  test("chaque liste à onglets en a UN qui montre tout : « Revenez à … » a toujours où renvoyer", () => {
    for (const r of TOUTES_RESSOURCES) {
      if (!r.filtreEtat) continue;
      const sansFiltre = r.filtreEtat.onglets.filter((o) => (o.valeurs?.length ?? 0) === 0);
      assert.equal(sansFiltre.length, 1, `${r.base}/${r.slug}`);
      assert.equal(ongletSansFiltre(r.filtreEtat), sansFiltre[0]);
    }
  });
});

// ── Les gestes génériques retirés ─────────────────────────────────────────

describe("les gestes que ces deux écrans ne confient pas à la fiche générique", () => {
  test("un ordre ne se modifie pas ; une fiche de travail ne se valide, ne s'annule ni ne se supprime « à la générique »", () => {
    assert.deepEqual(ordres.gestesRetires, ["modifier"]);
    assert.deepEqual([...(fiches.gestesRetires ?? [])].sort(), ["annuler", "supprimer", "valider"]);
  });

  test("eux seuls : rien d'autre ne se durcit", () => {
    assert.deepEqual(
      TOUTES_RESSOURCES.filter((r) => r.gestesRetires?.length).map((r) => `${r.base}/${r.slug}`).sort(),
      ["erp/fiches-travail", "erp/ordres-fabrication"],
    );
  });

  test("la fiche générique n'offre aucun des gestes retirés", () => {
    const fiche = lire("src/components/erp/document-view.tsx");
    // `retire` : le réglage de la ressource, OU celui de l'état du document (essai suivant).
    assert.match(fiche, /const retire = \(geste: GesteErp\) =>\s*Boolean\(ressource\.gestesRetires\?\.includes\(geste\)\)/);
    assert.match(fiche, /ressource\.champs\.length > 0 && docstatus === 0 && Boolean\(droits\?\.ecrire\) && !retire\("modifier"\);/);
    assert.match(fiche, /const peutSupprimer = Boolean\(droits\?\.supprimer\) && docstatus !== 1 && !retire\("supprimer"\);/);
    assert.match(fiche, /\{ressource\.soumettable && docstatus === 0 && !retire\("valider"\) \? \(/);
    assert.match(fiche, /\{ressource\.soumettable && docstatus === 1 && !retire\("annuler"\) \? \(/);
  });

  test("le bouton de validation prend le mot de la ressource, pendant l'appel aussi", () => {
    const fiche = lire("src/components/erp/document-view.tsx");
    assert.match(fiche, /\? \(ressource\.motValider\?\.enCours \?\? "Validation…"\)\s*: \(ressource\.motValider\?\.libelle \?\? "Valider"\)/);
  });

  test("l'adresse de modification d'un ordre est introuvable, pas seulement son bouton", () => {
    const page = lire("src/app/erp/[ressource]/[id]/modifier/page.tsx");
    assert.match(page, /if \(ressource\.gestesRetires\?\.includes\("modifier"\)\) notFound\(\);/);
  });

  test("dans une liste d'ordres : « Lancer », et pas de modification en groupe", () => {
    const docs: DocumentFrappe[] = [
      { name: "MFG-WO-1", docstatus: 0 },
      { name: "MFG-WO-2", docstatus: 1 },
    ];
    const actions = actionsGroupees(ordres, docs, TOUS_LES_DROITS);
    assert.deepEqual(actions.map((a) => a.cle), ["valider", "annuler", "exporter", "supprimer"]);
    const lancer = actions.find((a) => a.cle === "valider")!;
    assert.equal(lancer.libelle, "Lancer");
    assert.deepEqual(lancer.applicables, ["MFG-WO-1"]);
  });

  test("dans une liste de fiches de travail : exporter, et rien d'autre — même avec tous les droits", () => {
    const docs: DocumentFrappe[] = [
      { name: "PO-JOB-1", docstatus: 0 },
      { name: "PO-JOB-2", docstatus: 1 },
      { name: "PO-JOB-3", docstatus: 2 },
    ];
    assert.deepEqual(actionsGroupees(fiches, docs, TOUS_LES_DROITS).map((a) => a.cle), ["exporter"]);
  });

  test("un devis garde tous ses gestes, sous leurs noms d'avant", () => {
    const docs: DocumentFrappe[] = [
      { name: "DEV-1", docstatus: 0 },
      { name: "DEV-2", docstatus: 1 },
    ];
    const actions = actionsGroupees(devis, docs, TOUS_LES_DROITS);
    assert.deepEqual(actions.map((a) => a.cle), ["valider", "modifier", "annuler", "exporter", "supprimer"]);
    assert.equal(actions[0].libelle, "Valider");
  });

  test("la confirmation groupée reprend le mot du geste, et son bilan le participe de la ressource", () => {
    const barre = lire("src/components/erp/actions-groupees.tsx");
    assert.match(barre, /question=\{`\$\{a\.libelle\} \$\{compte\(a\)\} \?`\}/);
    assert.match(barre, /libelleConfirmer=\{`\$\{a\.libelle\} \$\{compte\(a\)\}`\}/);
    assert.match(barre, /ressource\.motValider\?\.participe \?\? "validé"/);
    assert.doesNotMatch(barre, /question=\{`Valider /);
  });

  test("la fiche générique laisse aussi le DOCUMENT décider : un geste peut être retiré selon son état", () => {
    const fiche = lire("src/components/erp/document-view.tsx");
    assert.match(fiche, /sansGestes\?: \(ctx: ContexteFiche\) => readonly GesteErp\[\];/);
    assert.match(fiche, /const gestesDeLEtat: readonly GesteErp\[\] = sansGestes && contexte \? sansGestes\(contexte\) : \[\];/);
    assert.match(fiche, /Boolean\(ressource\.gestesRetires\?\.includes\(geste\)\) \|\| gestesDeLEtat\.includes\(geste\);/);
  });

  test("un ordre ENTAMÉ ne propose plus de l'annuler, et un ordre lancé ne propose pas de le supprimer", () => {
    const code = sansCommentaires(lire("src/components/erp/fiche-atelier.tsx"));
    // ERPNext refuse d'annuler un ordre dont une fiche est terminée ou des pièces déclarées :
    // le bouton serait un bouton qui échoue à tous les coups. Il se clôt, alors.
    assert.match(code, /sansGestes=\{\(ctx\) => \[\s*\.\.\.\(avancementDe\(ctx\.doc\)\.entame \? \(\["annuler"\] as const\) : \[\]\),\s*\.\.\.\(ctx\.doc\.docstatus === 1 \? \(\["supprimer"\] as const\) : \[\]\),\s*\]\}/);
    // Et « Clore » n'est offert qu'à lui : l'un OU l'autre chemin de sortie, jamais les deux.
    assert.match(code, /\{a\.lance && a\.entame && peutEcrire && !cloture \? \(/);
  });

  test("le formulaire d'un ordre dit « avant de le lancer », pas « avant de le valider »", () => {
    const formulaire = lire("src/components/erp/formulaire-view.tsx");
    assert.match(formulaire, /avant de le \$\{\(ressource\.motValider\?\.groupe \?\? "Valider"\)\.toLowerCase\(\)\}\./);
  });

  test("les panneaux des fiches de l'atelier tiennent dans la largeur d'un téléphone", () => {
    const code = lire("src/components/erp/fiche-atelier.tsx");
    // Sans colonne déclarée, la piste s'élargit au contenu : les panneaux dépassaient de seize points.
    assert.equal((code.match(/className="grid grid-cols-1 gap-6 lg:grid-cols-2"/g) ?? []).length, 2);
    assert.doesNotMatch(code, /className="grid gap-6 lg:grid-cols-2"/);
  });

  test("la carte de déclaration accorde la perte : « sa matière » pour une pièce, « leur matière » pour plusieurs", () => {
    const code = lire("src/components/erp/fiche-atelier.tsx");
    assert.match(code, /"sont comptées perdues : leur matière est consommée quand même\."/);
    assert.match(code, /"est comptée perdue : sa matière est consommée quand même\."/);
  });

  test("chacune des trois fiches de l'atelier est servie par son écran, pas par la fiche générique", () => {
    const aiguillage = lire("src/components/erp/fiche-erp.tsx");
    assert.match(aiguillage, /case "nomenclatures":\s*return <FicheNomenclature nom=\{nom\} \/>;/);
    assert.match(aiguillage, /case "ordres-fabrication":\s*return <FicheOrdreDeFabrication nom=\{nom\} \/>;/);
    assert.match(aiguillage, /case "fiches-travail":\s*return <FicheDeTravail nom=\{nom\} \/>;/);
  });
});

// ── Un état, dans les mots de son type ────────────────────────────────────

describe("un état se dit dans les mots de son type de document", () => {
  test("« Open » : un devis envoyé, une fiche de travail à faire", () => {
    assert.equal(libelleEtat("Open"), "Envoyé");
    assert.equal(libelleEtat("Open", "Quotation"), "Envoyé");
    assert.equal(libelleEtat("Open", "Job Card"), "À faire");
    assert.deepEqual(etatDe("Work In Progress", "Job Card"), { label: "En cours", tone: "warn" });
    assert.equal(libelleEtat("Completed", "Job Card"), "Terminée");
    assert.equal(libelleEtat("Completed", "Work Order"), "Terminé");
  });

  test("un ordre en brouillon est « À lancer » ; une facture en brouillon reste un brouillon", () => {
    assert.equal(libelleEtat("Draft", "Work Order"), "À lancer");
    assert.equal(libelleEtat("Draft", "Sales Invoice"), "Brouillon");
    assert.equal(libelleEtat("Draft"), "Brouillon");
  });

  test("un état inconnu est rendu tel quel, avec ou sans type", () => {
    assert.equal(etatDe("Quelque chose", "Job Card"), undefined);
    assert.equal(libelleEtat("Quelque chose", "Job Card"), "Quelque chose");
    assert.equal(libelleEtat("Quelque chose"), "Quelque chose");
  });

  test("chaque état que les onglets de l'atelier filtrent a un libellé français", () => {
    for (const [r, doctype] of [[ordres, "Work Order"], [fiches, "Job Card"]] as const) {
      for (const onglet of r.filtreEtat!.onglets) {
        for (const valeur of onglet.valeurs ?? []) {
          assert.ok(etatDe(valeur, doctype), `${doctype} · ${valeur}`);
        }
      }
    }
  });

  test("la table par type ne redit pas ce que la table générale dit déjà pareil", () => {
    for (const [doctype, etats] of Object.entries(ETATS_PAR_DOCTYPE)) {
      for (const [etat, description] of Object.entries(etats)) {
        assert.notDeepEqual(description, ETATS[etat], `${doctype} · ${etat} : inutile ici`);
      }
    }
  });

  test("la liste, la fiche et l'export donnent le type du document", () => {
    const liste = lire("src/components/erp/liste-view.tsx");
    assert.match(liste, /rendreCellule\(c, doc, ressource\.doctype\)/);
    assert.doesNotMatch(liste, /rendreCellule\(c, doc\)/);
    assert.match(lire("src/components/erp/document-view.tsx"), /<StatusPill status=\{etat\} doctype=\{ressource\.doctype\} \/>/);
    assert.match(lire("src/components/erp/actions-groupees.tsx"), /enCsv\(ressource\.colonnes, lignes, ressource\.doctype\)/);
    assert.match(lire("src/components/erp/status-pill.tsx"), /const connu = etatDe\(status, doctype\);/);
  });

  test("le fichier exporté dit « À faire » là où l'écran le dit", () => {
    const doc: DocumentFrappe = { name: "PO-JOB-1", status: "Open" };
    const colonnes = fiches.colonnes.filter((c) => c.nom === "name" || c.nom === "status");
    assert.match(enCsv(colonnes, [doc], "Job Card"), /PO-JOB-1;À faire$/);
    assert.match(enCsv(colonnes, [doc]), /PO-JOB-1;Envoyé$/);
  });
});

// ── De la saisie à l'ordre enregistré ─────────────────────────────────────

const SAISIE = {
  production_item: "AXE-20",
  bom_no: "BOM-AXE-20-001",
  qty: 10,
  source_warehouse: "Stores - NT",
  fg_warehouse: "Finished Goods - NT",
  planned_start_date: "2026-10-14",
};

/** Ce que `make_work_order` a rendu sur un vrai ERPNext 15.118, réduit à ce qui compte. */
const BROUILLON = {
  doctype: "Work Order",
  name: null,
  docstatus: 0,
  __islocal: 1,
  company: "NODE-TECH",
  production_item: "AXE-20",
  bom_no: "BOM-AXE-20-001",
  qty: 10,
  wip_warehouse: null,
  fg_warehouse: null,
  source_warehouse: null,
  skip_transfer: 0,
  planned_start_date: "2026-10-13 00:08:29.805848",
  operations: [
    { operation: "Tournage", workstation: "Tour CN", time_in_mins: 300, sequence_id: 1, bom: "BOM-AXE-20-001" },
    { operation: "Fraisage", workstation: "Fraiseuse", time_in_mins: 120, sequence_id: 2, bom: "BOM-AXE-20-001" },
  ],
  required_items: [
    { item_code: "BARRE-INOX", required_qty: 20, source_warehouse: null },
    { item_code: "VIS-M6", required_qty: 40, source_warehouse: null },
  ],
};

describe("de la saisie à l'ordre enregistré", () => {
  test("les quatre fonctions d'ERPNext sont nommées en dur, dans le module de fabrication d'ERPNext", () => {
    assert.deepEqual(METHODES_DE_FABRICATION, {
      preparer: "erpnext.manufacturing.doctype.work_order.work_order.make_work_order",
      declarer: "erpnext.manufacturing.doctype.work_order.work_order.make_stock_entry",
      clore: "erpnext.manufacturing.doctype.work_order.work_order.close_work_order",
      // La pause et la reprise (17/10/2026).
      pause: "erpnext.manufacturing.doctype.work_order.work_order.stop_unstop",
    });
  });

  test("une saisie complète n'a rien à redire", () => {
    assert.equal(ordreIncomplet(SAISIE), null);
    assert.equal(ordreIncomplet({ ...SAISIE, qty: "2,5", planned_start_date: "" }), null);
  });

  test("ce qui manque est dit avant d'appeler ERPNext, dans l'ordre de l'écran", () => {
    assert.match(ordreIncomplet({}) ?? "", /l'article à fabriquer/);
    assert.match(ordreIncomplet({ ...SAISIE, bom_no: " " }) ?? "", /la nomenclature/);
    assert.match(ordreIncomplet({ ...SAISIE, source_warehouse: "" }) ?? "", /l'entrepôt de la matière/);
    assert.match(ordreIncomplet({ ...SAISIE, fg_warehouse: undefined }) ?? "", /les pièces finies/);
    for (const qty of [0, -1, "0", "", "abc", null]) {
      assert.match(ordreIncomplet({ ...SAISIE, qty }) ?? "", /supérieure à zéro/, `quantité ${String(qty)}`);
    }
  });

  test("la préparation reçoit la SOCIÉTÉ : sans elle, ERPNext rend une société vide et refuse l'entrepôt", () => {
    assert.deepEqual(argumentsDePreparation(SAISIE, "NODE-TECH"), {
      bom_no: "BOM-AXE-20-001",
      item: "AXE-20",
      qty: 10,
      company: "NODE-TECH",
    });
    assert.equal(argumentsDePreparation({ ...SAISIE, qty: "2,5" }, "X").qty, 2.5);
  });

  test("l'ordre enregistré : le brouillon d'ERPNext, sans en-cours, la matière prise à l'entrepôt choisi", () => {
    const ordre = ordreAEnregistrer(BROUILLON, SAISIE);
    assert.equal(ordre.skip_transfer, 1);
    assert.equal(ordre.from_wip_warehouse, 0);
    assert.equal(ordre.source_warehouse, "Stores - NT");
    assert.equal(ordre.fg_warehouse, "Finished Goods - NT");
    assert.equal(ordre.planned_start_date, "2026-10-14");
    // Sur CHAQUE ligne : c'est la ligne qui décide d'où la matière sort.
    assert.deepEqual(ordre.required_items, [
      { item_code: "BARRE-INOX", required_qty: 20, source_warehouse: "Stores - NT" },
      { item_code: "VIS-M6", required_qty: 40, source_warehouse: "Stores - NT" },
    ]);
  });

  test("les opérations, la société et tout ce qu'ERPNext a calculé partent TELS QUELS", () => {
    const ordre = ordreAEnregistrer(BROUILLON, SAISIE);
    assert.equal(ordre.operations, BROUILLON.operations);
    assert.equal(ordre.company, "NODE-TECH");
    assert.equal(ordre.qty, 10);
    assert.equal(ordre.bom_no, "BOM-AXE-20-001");
    assert.equal(ordre.doctype, "Work Order");
  });

  test("le brouillon reçu n'est pas modifié", () => {
    const avant = JSON.stringify(BROUILLON);
    ordreAEnregistrer(BROUILLON, SAISIE);
    assert.equal(JSON.stringify(BROUILLON), avant);
  });

  test("sans date choisie, celle d'ERPNext reste ; une clé inconnue de la saisie ne passe pas", () => {
    const ordre = ordreAEnregistrer(BROUILLON, { ...SAISIE, planned_start_date: "", docstatus: 1, status: "Completed", owner: "x" });
    assert.equal(ordre.planned_start_date, BROUILLON.planned_start_date);
    assert.equal(ordre.docstatus, 0);
    assert.equal(ordre.status, undefined);
    assert.equal(ordre.owner, undefined);
  });

  test("un brouillon sans matière ni opérations ne casse rien", () => {
    const ordre = ordreAEnregistrer({ doctype: "Work Order" }, SAISIE);
    assert.deepEqual(ordre.required_items, []);
    assert.equal(ordre.operations, undefined);
  });
});

// ── Où en est un ordre ────────────────────────────────────────────────────

const ordre = (extra: Record<string, unknown>): DocumentFrappe => ({
  name: "MFG-WO-2026-00001",
  docstatus: 1,
  status: "In Process",
  qty: 10,
  produced_qty: 0,
  process_loss_qty: 0,
  operations: [],
  ...extra,
});
const op = (operation: string, completed_qty: number, process_loss_qty: number, status: string, minutes = 0) => ({
  operation,
  workstation: `Poste ${operation}`,
  completed_qty,
  process_loss_qty,
  actual_operation_time: minutes,
  status,
});

describe("où en est un ordre", () => {
  test("un brouillon, un ordre terminé, arrêté, clos ou annulé ne sont pas « lancés »", () => {
    assert.equal(avancementDe(ordre({ docstatus: 0, status: "Draft" })).lance, false);
    for (const status of ["Completed", "Stopped", "Closed", "Cancelled"]) {
      assert.equal(avancementDe(ordre({ status })).lance, false, status);
    }
    assert.equal(avancementDe(ordre({})).lance, true);
    assert.equal(avancementDe(ordre({ status: "Not Started" })).lance, true);
    assert.equal(avancementDe(ordre({ docstatus: 2, status: "In Process" })).lance, false);
  });

  test("le reste : ce qui a été lancé et n'a donné ni pièce ni perte", () => {
    assert.equal(avancementDe(ordre({})).reste, 10);
    assert.equal(avancementDe(ordre({ produced_qty: 4 })).reste, 6);
    assert.equal(avancementDe(ordre({ produced_qty: 9, process_loss_qty: 1 })).reste, 0);
    assert.equal(avancementDe(ordre({ produced_qty: 12 })).reste, 0);
  });

  test("les opérations se lisent sur l'ordre : faites, perdues, temps, terminées", () => {
    const a = avancementDe(ordre({ operations: [op("Tournage", 9, 1, "Completed", 240), op("Fraisage", 0, 0, "Pending")] }));
    assert.deepEqual(a.operations, [
      { nom: "Tournage", poste: "Poste Tournage", fait: 9, perdu: 1, minutes: 240, terminee: true },
      { nom: "Fraisage", poste: "Poste Fraisage", fait: 0, perdu: 0, minutes: 0, terminee: false },
    ]);
    assert.equal(a.operationsFinies, false);
  });

  test("sans opération, « toutes les opérations sont finies » est vrai", () => {
    assert.equal(avancementDe(ordre({})).operationsFinies, true);
    assert.equal(avancementDe(ordre({ operations: null })).operationsFinies, true);
  });

  test("entamé : dès qu'une pièce est produite, perdue, ou qu'une opération a avancé", () => {
    assert.equal(avancementDe(ordre({})).entame, false);
    assert.equal(avancementDe(ordre({ operations: [op("Tournage", 0, 0, "Pending")] })).entame, false);
    assert.equal(avancementDe(ordre({ produced_qty: 1 })).entame, true);
    assert.equal(avancementDe(ordre({ process_loss_qty: 1 })).entame, true);
    assert.equal(avancementDe(ordre({ operations: [op("Tournage", 0, 10, "Completed")] })).entame, true);
    assert.equal(avancementDe(ordre({ operations: [op("Tournage", 3, 0, "Work in Progress")] })).entame, true);
  });
});

describe("ce qu'on peut déclarer, et quand", () => {
  test("rien sur un ordre qui n'est pas lancé, ni quand tout est déjà déclaré — et sans reproche", () => {
    assert.deepEqual(declarationPossible(avancementDe(ordre({ docstatus: 0, status: "Draft" }))), { possible: false, motif: null });
    assert.deepEqual(declarationPossible(avancementDe(ordre({ produced_qty: 10, status: "Completed" }))), { possible: false, motif: null });
    assert.deepEqual(declarationPossible(avancementDe(ordre({ produced_qty: 9, process_loss_qty: 1 }))), { possible: false, motif: null });
  });

  test("SANS opérations : en plusieurs fois, jusqu'à la quantité lancée", () => {
    assert.deepEqual(declarationPossible(avancementDe(ordre({ qty: 5, produced_qty: 2 }))), {
      possible: true,
      libre: true,
      quantite: 3,
      bonnes: 3,
      perdues: 0,
    });
  });

  test("AVEC opérations : pas avant que toutes les fiches soient terminées — et le motif nomme ce qui reste", () => {
    const une = declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 10, 0, "Completed"), op("Fraisage", 0, 0, "Pending")] })));
    assert.equal(une.possible, false);
    assert.match((une as { motif: string }).motif, /Reste à terminer l.opération « Fraisage »/);
    const deux = declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 4, 0, "Work in Progress"), op("Fraisage", 0, 0, "Pending")] })));
    assert.match((deux as { motif: string }).motif, /Restent 2 opérations à terminer \(/);
  });

  test("AVEC opérations, toutes terminées : UNE déclaration, pour toute la quantité lancée", () => {
    assert.deepEqual(declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 10, 0, "Completed"), op("Fraisage", 10, 0, "Completed")] }))), {
      possible: true,
      libre: false,
      quantite: 10,
      bonnes: 10,
      perdues: 0,
    });
  });

  test("une pièce perdue en route : on déclare 10, il en entre 9 — mesuré sur un vrai ERPNext", () => {
    assert.deepEqual(declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 9, 1, "Completed"), op("Fraisage", 9, 1, "Completed")] }))), {
      possible: true,
      libre: false,
      quantite: 10,
      bonnes: 9,
      perdues: 1,
    });
  });

  test("la perte de la dernière opération seule : c'est la moins avancée qui compte", () => {
    const d = declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 10, 0, "Completed"), op("Fraisage", 6, 4, "Completed")] })));
    assert.deepEqual(d, { possible: true, libre: false, quantite: 10, bonnes: 6, perdues: 4 });
  });

  test("tout est perdu : rien à entrer en stock, et l'écran dit de clore", () => {
    const d = declarationPossible(avancementDe(ordre({ operations: [op("Tournage", 0, 10, "Completed")] })));
    assert.equal(d.possible, false);
    assert.match((d as { motif: string }).motif, /Aucune pièce bonne.*Clôturez l'ordre/);
  });

  test("la quantité d'un ordre sans opérations est contrôlée avant l'envoi", () => {
    assert.deepEqual(quantiteDeclaree("3", 5), { quantite: 3 });
    assert.deepEqual(quantiteDeclaree("2,5", 5), { quantite: 2.5 });
    assert.deepEqual(quantiteDeclaree(5, 5), { quantite: 5 });
    assert.deepEqual(quantiteDeclaree("", 5), { erreur: "Indiquez le nombre de pièces faites." });
    assert.deepEqual(quantiteDeclaree("0", 5), { erreur: "Indiquez le nombre de pièces faites." });
    assert.deepEqual(quantiteDeclaree("-2", 5), { erreur: "Indiquez le nombre de pièces faites." });
    assert.deepEqual(quantiteDeclaree("6", 5), { erreur: "Il ne reste que 5 pièces à déclarer sur cet ordre." });
    assert.deepEqual(quantiteDeclaree("2", 1), { erreur: "Il ne reste que 1 pièce à déclarer sur cet ordre." });
  });

  test("la fiche d'un ordre ne déclare jamais une quantité partielle quand il a des opérations", () => {
    const fiche = sansCommentaires(lire("src/components/erp/fiche-atelier.tsx"));
    // La saisie n'est lue que pour un ordre « libre » ; sinon c'est la quantité calculée qui part.
    assert.match(fiche, /let quantite = declaration\.quantite;[\s\S]*?if \(declaration\.libre\) \{[\s\S]*?quantite = lue\.quantite;/);
    assert.match(fiche, /declarerProduction\(ctx\.doc\.name, quantite\)/);
  });
});

describe("la matière d'un ordre", () => {
  const avecMatiere = ordre({
    required_items: [
      { item_code: "BARRE-INOX", item_name: "Barre inox Ø20", required_qty: 20, consumed_qty: 0, source_warehouse: "Stores - NT" },
      { item_code: "VIS-M6", required_qty: 40, consumed_qty: 40, source_warehouse: "Stores - NT" },
    ],
  });

  test("ce qu'il faut encore sortir, et ce qui manque en stock", () => {
    const stock = new Map([[cleDeStock("BARRE-INOX", "Stores - NT"), 12]]);
    assert.deepEqual(besoinsDeMatiere(avecMatiere, stock), [
      { article: "BARRE-INOX", designation: "Barre inox Ø20", entrepot: "Stores - NT", besoin: 20, consomme: 0, enStock: 12, manque: 8 },
      { article: "VIS-M6", designation: "VIS-M6", entrepot: "Stores - NT", besoin: 0, consomme: 40, enStock: 0, manque: 0 },
    ]);
  });

  test("le stock d'un AUTRE entrepôt ne compte pas", () => {
    const stock = new Map([[cleDeStock("BARRE-INOX", "Finished Goods - NT"), 500]]);
    assert.equal(besoinsDeMatiere(avecMatiere, stock)[0].manque, 20);
  });

  test("un stock ILLISIBLE n'est pas un stock nul : aucun manque n'est annoncé", () => {
    const [barre] = besoinsDeMatiere(avecMatiere, null);
    assert.equal(barre.enStock, null);
    assert.equal(barre.manque, 0);
    assert.equal(barre.besoin, 20);
  });

  test("un ordre sans matière rend une liste vide", () => {
    assert.deepEqual(besoinsDeMatiere(ordre({}), null), []);
  });
});

// ── La fiche de travail ───────────────────────────────────────────────────

const fiche = (extra: Record<string, unknown>): DocumentFrappe => ({
  name: "PO-JOB00001",
  docstatus: 0,
  status: "Open",
  work_order: "MFG-WO-2026-00001",
  operation: "Tournage",
  operation_id: "1ta804mrmp",
  workstation: "Tour CN",
  for_quantity: 10,
  total_completed_qty: 0,
  total_time_in_mins: 0,
  time_logs: [],
  ...extra,
});
const temps = (name: string, de: string, a: string | null, pieces: number, minutes = 0) => ({
  name,
  parent: "PO-JOB00001",
  from_time: de,
  to_time: a,
  completed_qty: pieces,
  time_in_mins: minutes,
});

describe("l'état d'une fiche de travail", () => {
  test("ce qui est fait, ce qui reste, le temps passé", () => {
    const e = etatDeLaFiche(
      fiche({
        status: "Work In Progress",
        total_completed_qty: 4,
        total_time_in_mins: 90,
        time_logs: [temps("abc", "2026-10-13 08:00:00", "2026-10-13 09:30:00", 4, 90)],
      }),
    );
    assert.equal(e.quantite, 10);
    assert.equal(e.fait, 4);
    assert.equal(e.reste, 6);
    assert.equal(e.minutes, 90);
    assert.deepEqual(e.temps, [{ nom: "abc", debut: "2026-10-13 08:00:00", fin: "2026-10-13 09:30:00", minutes: 90, pieces: 4 }]);
    assert.deepEqual([e.brouillon, e.terminee, e.annulee], [true, false, false]);
  });

  test("brouillon, terminée, annulée : un seul des trois", () => {
    assert.deepEqual(Object.values(etatDeLaFiche(fiche({ docstatus: 1 }))).slice(-3), [false, true, false]);
    assert.deepEqual(Object.values(etatDeLaFiche(fiche({ docstatus: 2 }))).slice(-3), [false, false, true]);
  });

  test("le reste ne descend pas sous zéro, même si l'on a trop pointé", () => {
    assert.equal(etatDeLaFiche(fiche({ total_completed_qty: 13 })).reste, 0);
  });
});

describe("pointer un temps", () => {
  const saisie = { date: "2026-10-13", debut: "08:00", fin: "09:30", pieces: "4" };

  test("un jour, deux heures, des pièces : la ligne part avec ses deux horodatages", () => {
    assert.deepEqual(ligneDePointage(saisie, 10), {
      ligne: { from_time: "2026-10-13 08:00:00", to_time: "2026-10-13 09:30:00", completed_qty: 4 },
    });
  });

  test("zéro pièce est un temps de réglage ; un champ vide vaut zéro", () => {
    assert.deepEqual(ligneDePointage({ ...saisie, pieces: "0" }, 10), {
      ligne: { from_time: "2026-10-13 08:00:00", to_time: "2026-10-13 09:30:00", completed_qty: 0 },
    });
    assert.equal((ligneDePointage({ ...saisie, pieces: "" }, 10) as { ligne: { completed_qty: number } }).ligne.completed_qty, 0);
    assert.equal((ligneDePointage({ ...saisie, pieces: "2,5" }, 10) as { ligne: { completed_qty: number } }).ligne.completed_qty, 2.5);
  });

  test("ni début ni fin ne se devine : ERPNext ignore du total un temps sans ses deux heures", () => {
    assert.deepEqual(ligneDePointage({ ...saisie, debut: "" }, 10), { erreur: "Indiquez l'heure de début et l'heure de fin." });
    assert.deepEqual(ligneDePointage({ ...saisie, fin: "" }, 10), { erreur: "Indiquez l'heure de début et l'heure de fin." });
    assert.deepEqual(ligneDePointage({ ...saisie, fin: "25:00" }, 10), { erreur: "Indiquez l'heure de début et l'heure de fin." });
    assert.deepEqual(ligneDePointage({ ...saisie, date: "13/10/2026" }, 10), { erreur: "Indiquez le jour du travail." });
  });

  test("la fin suit le début — égale ou antérieure, c'est refusé avant ERPNext", () => {
    for (const fin of ["08:00", "07:59", "00:00"]) {
      assert.match((ligneDePointage({ ...saisie, fin }, 10) as { erreur: string }).erreur, /L'heure de fin doit suivre l'heure de début/);
    }
  });

  test("les pièces sont plafonnées à ce qui reste : ERPNext en accepterait davantage, puis refuserait de terminer", () => {
    assert.deepEqual(ligneDePointage({ ...saisie, pieces: "7" }, 6), { erreur: "Il ne reste que 6 pièces à faire sur cette fiche." });
    assert.deepEqual(ligneDePointage({ ...saisie, pieces: "2" }, 1), { erreur: "Il ne reste que 1 pièce à faire sur cette fiche." });
    assert.match((ligneDePointage({ ...saisie, pieces: "1" }, 0) as { erreur: string }).erreur, /Toutes les pièces de cette fiche sont déjà pointées/);
    assert.ok("ligne" in ligneDePointage({ ...saisie, pieces: "6" }, 6));
    assert.ok("ligne" in ligneDePointage({ ...saisie, pieces: "0" }, 0));
  });

  test("un nombre de pièces illisible ou négatif est refusé", () => {
    for (const pieces of ["abc", "-1", "1e999"]) {
      assert.deepEqual(ligneDePointage({ ...saisie, pieces }, 10), { erreur: "Le nombre de pièces faites n'est pas lisible." });
    }
  });

  test("la carte de pointage part de la date et de l'heure de l'ATELIER, pas de Greenwich", () => {
    const code = sansCommentaires(lire("src/components/erp/fiche-atelier.tsx"));
    const date = code.slice(code.indexOf("function aujourdhuiIci"), code.indexOf("function heureIci"));
    assert.match(date, /d\.getFullYear\(\)/);
    assert.match(date, /d\.getMonth\(\) \+ 1/);
    assert.match(date, /d\.getDate\(\)/);
    assert.doesNotMatch(date, /toISOString/);
  });
});

describe("les durées et les plages se lisent", () => {
  test("des minutes aux heures", () => {
    assert.equal(dureeLisible(0), "0 min");
    assert.equal(dureeLisible(45), "45 min");
    assert.equal(dureeLisible(60), "1 h");
    assert.equal(dureeLisible(90), "1 h 30");
    assert.equal(dureeLisible(125), "2 h 05");
    assert.equal(dureeLisible(10.00002), "10 min");
    assert.equal(dureeLisible(-5), "0 min");
  });

  test("une plage : le jour, puis les deux heures", () => {
    assert.equal(plageLisible("2026-10-13 08:00:00", "2026-10-13 09:30:00"), "13/10 · 08:00 – 09:30");
    assert.equal(plageLisible("2026-10-13T08:00", "2026-10-13T09:30"), "13/10 · 08:00 – 09:30");
    assert.equal(plageLisible("2026-10-13 22:00:00", "2026-10-14 02:00:00"), "13/10 22:00 – 14/10 02:00");
    assert.equal(plageLisible("2026-10-13 11:00:00", ""), "13/10 · 11:00 – en cours");
    assert.equal(plageLisible("", ""), "—");
  });

  test("les nombres perdent le « .0 » d'ERPNext et prennent la virgule", () => {
    assert.equal(nombreLisible(10), "10");
    assert.equal(nombreLisible(2.5), "2,5");
  });
});

describe("terminer une fiche avant la fin", () => {
  test("rien à dire quand toutes les pièces sont pointées", () => {
    assert.equal(avertissementDeFin(etatDeLaFiche(fiche({ total_completed_qty: 10, time_logs: [temps("a", "x", "y", 10)] }))), null);
  });

  test("ni quand aucun temps n'est pointé : la fiche ne se termine pas du tout, ERPNext le refuse", () => {
    assert.equal(avertissementDeFin(etatDeLaFiche(fiche({}))), null);
  });

  test("4 sur 10 : les 6 autres seront comptées perdues — c'est ce qu'ERPNext fait, sans le dire", () => {
    const e = etatDeLaFiche(fiche({ total_completed_qty: 4, time_logs: [temps("a", "x", "y", 4)] }));
    assert.equal(
      avertissementDeFin(e),
      "4 pièces sur 10 : en terminant maintenant, les 6 autres seront comptées perdues, et l'ordre ne pourra pas en livrer davantage.",
    );
  });

  test("9 sur 10 : au singulier", () => {
    const e = etatDeLaFiche(fiche({ total_completed_qty: 9, time_logs: [temps("a", "x", "y", 9)] }));
    assert.match(avertissementDeFin(e) ?? "", /^9 pièces sur 10 : en terminant maintenant, l'autre sera comptée perdue,/);
  });

  test("du temps mais aucune pièce : toute la quantité part en perte", () => {
    const e = etatDeLaFiche(fiche({ time_logs: [temps("a", "x", "y", 0)] }));
    assert.match(avertissementDeFin(e) ?? "", /Aucune pièce n'est pointée.*toute la quantité de la fiche \(10\) sera comptée perdue/);
  });

  test("la fiche confirme AVANT d'écrire, et ne termine d'un clic que s'il n'y a rien à perdre", () => {
    const code = sansCommentaires(lire("src/components/erp/fiche-atelier.tsx"));
    assert.match(code, /if \(avertissementDeFin\(e\)\) setFin\(true\);\s*else terminer\(ctx\);/);
    assert.match(code, /\{fin && e\.brouillon && avertissement \? \(/);
    assert.match(code, /Terminer quand même/);
  });
});

describe("rouvrir une fiche terminée", () => {
  const terminee = fiche({
    docstatus: 1,
    status: "Completed",
    total_completed_qty: 4,
    process_loss_qty: 6,
    total_time_in_mins: 90,
    wip_warehouse: "Stores - NT",
    sequence_id: 1,
    hour_rate: 40,
    company: "NODE-TECH",
    bom_no: "BOM-AXE-20-001",
    production_item: "AXE-20",
    posting_date: "2026-10-13",
    time_logs: [
      temps("abc", "2026-10-13 08:00:00", "2026-10-13 09:30:00", 4, 90),
      temps("def", "2026-10-13 11:00:00", null, 0),
    ],
  });

  test("la copie garde l'ordre, l'opération, le poste, la quantité — et SA ligne d'opération", () => {
    const copie = copieAmendee(terminee);
    assert.equal(copie.amended_from, "PO-JOB00001");
    assert.equal(copie.operation_id, "1ta804mrmp");
    assert.equal(copie.work_order, "MFG-WO-2026-00001");
    assert.equal(copie.operation, "Tournage");
    assert.equal(copie.workstation, "Tour CN");
    assert.equal(copie.for_quantity, 10);
    assert.equal(copie.wip_warehouse, "Stores - NT");
    assert.equal(copie.sequence_id, 1);
    assert.equal(copie.hour_rate, 40);
    assert.equal(copie.company, "NODE-TECH");
  });

  test("les temps sont repris SANS leur nom ; un temps resté ouvert ne l'est pas", () => {
    assert.deepEqual(copieAmendee(terminee).time_logs, [
      { from_time: "2026-10-13 08:00:00", to_time: "2026-10-13 09:30:00", completed_qty: 4 },
    ]);
  });

  test("ni son nom, ni son état, ni ses compteurs ne passent : ERPNext les recalcule", () => {
    const copie = copieAmendee(terminee);
    for (const cle of ["name", "docstatus", "status", "total_completed_qty", "process_loss_qty", "total_time_in_mins"]) {
      assert.ok(!(cle in copie), cle);
    }
  });

  test("un champ vide de l'ancienne fiche n'est pas recopié vide", () => {
    const copie = copieAmendee(fiche({ docstatus: 1, hour_rate: null, bom_no: "" }));
    assert.ok(!("hour_rate" in copie));
    assert.ok(!("bom_no" in copie));
  });

  test("la fiche à faire maintenant : la première, dans l'ordre de la gamme, qui n'est pas terminée", () => {
    assert.equal(prochaineFiche([{ name: "A", docstatus: 1 }, { name: "B", docstatus: 0 }, { name: "C", docstatus: 0 }]), "B");
    assert.equal(prochaineFiche([{ name: "A", docstatus: 1 }]), null);
    assert.equal(prochaineFiche([]), null);
  });
});

// ── Les refus d'ERPNext ───────────────────────────────────────────────────

describe("les refus d'ERPNext, tels qu'il les a rendus le 13/10/2026", () => {
  const cas: [string, string][] = [
    [
      "Row #2: Operation Fraisage essai is not completed for 10.0 qty of finished goods in Work Order MFG-WO-2026-00001. Please update operation status via Job Card PO-JOB00002.",
      "L'opération « Fraisage essai » n'est pas terminée : terminez sa fiche de travail avant de déclarer la production.",
    ],
    [
      "Job Card PO-JOB00002: As per the sequence of the operations in the work order MFG-WO-2026-00001, complete the operation Tournage essai before the operation Fraisage essai.",
      "Les opérations se font dans l'ordre de la gamme : terminez d'abord la fiche « Tournage essai », puis pointez « Fraisage essai ».",
    ],
    [
      "The completed quantity 5.0 of an operation Fraisage essai cannot be greater than the completed quantity 4.0 of a previous operation Tournage essai.",
      "« Tournage essai » n'a rendu que 4 pièces : « Fraisage essai » ne peut pas en compter 5.",
    ],
    ["Time logs are required for Job Card PO-JOB00001", "Pointez au moins un temps avant de terminer cette fiche."],
    [
      "Row 1: From Time and To Time of PO-JOB00003 is overlapping with PO-JOB00001",
      "Ce poste est déjà occupé à ces heures par la fiche PO-JOB00001. Changez les heures — ou, si le poste mène plusieurs fabrications de front, augmentez « Fabrications en parallèle » sur sa fiche.",
    ],
    ["Row 2: From time must be less than to time", "L'heure de fin doit suivre l'heure de début."],
    [
      "Not allowed to change Time Logs after submission from 2 to 3",
      "Cette fiche est terminée : rouvrez-la pour corriger ses temps.",
    ],
    [
      "You can't make any changes to Job Card since Work Order is closed.",
      "L'ordre de fabrication est en pause ou clos : reprenez-le pour y pointer (une pause se reprend, un ordre clos non).",
    ],
    [
      "Work-in-Progress Warehouse is required before Submit",
      "Cet ordre date d'avant le lancement des fabrications depuis cet écran, et ne peut pas être lancé tel quel : supprimez-le, puis recréez-le.",
    ],
    [
      "20.0 units of Item BARRE-ESSAI needed in Warehouse Stores - NT to complete this transaction.",
      "Stock insuffisant : il manque 20 × « BARRE-ESSAI » dans l'entrepôt « Stores - NT ». Entrez la matière en stock (une réception, ou un mouvement de stock), puis recommencez.",
    ],
    [
      "Default BOM for BARRE-ESSAI not found",
      "« BARRE-ESSAI » n'a pas de nomenclature validée : validez sa nomenclature avant de lancer une fabrication.",
    ],
    [
      "BOM BOM-BRIDE-ESSAI-001 does not belong to Item AXE-ESSAI",
      "La nomenclature BOM-BRIDE-ESSAI-001 n'est pas celle de l'article « AXE-ESSAI ».",
    ],
    [
      "Unable to find the time slot in the next 30 days for the operation Tournage essai. Please increase the 'Capacity Planning For (Days)' in the Manufacturing Settings.",
      "Plus de créneau libre sur 30 jours pour « Tournage essai » : terminez ou clôturez les ordres en attente sur ce poste.",
    ],
    [
      "Cannot cancel because submitted Stock Entry MAT-STE-2026-00002 exists",
      "Des pièces sont déclarées sur cet ordre (MAT-STE-2026-00002) : il ne s'annule plus. Clôturez-le s'il ne doit pas aller plus loin.",
    ],
    [
      "There must be atleast 1 Finished Good in this Stock Entry",
      "Aucune pièce bonne à entrer en stock : toutes sont comptées perdues. Clôturez l'ordre.",
    ],
    ["For Quantity (Manufactured Qty) is mandatory", "Indiquez un nombre de pièces supérieur à zéro."],
    [
      "The Job Card PO-JOB00006 is used to calculate the valuation cost for the finished good AXE-ESSAI. Kindly cancel the Manufacturing Entries first against the work order MFG-WO-2026-00003",
      "Des pièces sont déjà déclarées sur cet ordre, et leur coût vient de cette fiche : annulez d'abord la déclaration (sur l'ordre, « Déclarations »).",
    ],
    [
      "The Total Completed Qty (13.0) must be equal to Qty to Manufacture (10.0)",
      "Les pièces pointées dépassent la quantité de la fiche : retirez un temps, ou corrigez ses pièces, avant de terminer.",
    ],
    [
      "Stock Entries already created for Work Order MFG-WO-2026-00002: MAT-STE-2026-00002",
      "Une déclaration existe déjà pour toute la quantité de cet ordre : voyez « Déclarations », sur sa fiche.",
    ],
  ];

  for (const [refus, attendu] of cas) {
    test(attendu.slice(0, 70), () => {
      assert.equal(messageDAtelier(refus), attendu);
    });
  }

  test("une pièce seule s'accorde : « n'a rendu que 1 pièce »", () => {
    assert.match(
      messageDAtelier("The completed quantity 2.0 of an operation B cannot be greater than the completed quantity 1.0 of a previous operation A.") ?? "",
      /« A » n'a rendu que 1 pièce : « B » ne peut pas en compter 2\./,
    );
  });

  test("ce qui n'est pas un refus d'atelier n'est pas touché", () => {
    for (const autre of ["", "Customer is mandatory", "Not permitted", "Row #1: Accepted Warehouse is mandatory for stock Item"]) {
      assert.equal(messageDAtelier(autre), null);
    }
  });

  test("ils passent AVANT les traductions générales, qui rendraient un conseil faux", () => {
    const api = lire("src/lib/erp/api.ts");
    const corps = api.slice(api.indexOf("function messageErreur"), api.indexOf("// ── Jeton CSRF"));
    const atelier = corps.indexOf("messageDAtelier(texte)");
    assert.ok(atelier > 0);
    assert.ok(atelier < corps.indexOf("messageLienExistant(texte)"));
    assert.ok(atelier < corps.indexOf("for (const t of TRADUCTIONS)"));
  });
});

// ── Ce que le navigateur envoie ───────────────────────────────────────────

interface Appel {
  adresse: string;
  methode: string;
  corps: Record<string, unknown> | null;
}

type Reponse = { statut?: number; corps: unknown };

/** Le réseau, doublé : chaque appel est noté, et `repondre` dit ce que Frappe rend. */
function doublerLeReseau(repondre: (a: Appel) => Reponse | undefined) {
  const appels: Appel[] = [];
  globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
    const adresse = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const corps = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    const appel = { adresse: decodeURIComponent(adresse), methode: init?.method ?? "GET", corps };
    if (adresse === "/app") return new Response('<script>frappe.csrf_token = "jeton-d-essai";</script>');
    appels.push(appel);
    const reponse = repondre(appel);
    if (!reponse) throw new Error(`appel inattendu : ${appel.methode} ${appel.adresse}`);
    return Response.json(reponse.corps, { status: reponse.statut ?? 200 });
  }) as typeof fetch;
  return appels;
}

const resume = (appels: Appel[]) => appels.map((a) => `${a.methode} ${a.adresse.split("?")[0]}`);

describe("ce que le navigateur envoie à ERPNext", () => {
  const fetchDOrigine = globalThis.fetch;
  const stockageDOrigine = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const analyseurDOrigine = Object.getOwnPropertyDescriptor(globalThis, "DOMParser");

  beforeEach(() => {
    const garde = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: { getItem: (k: string) => garde.get(k) ?? null, setItem: (k: string, v: string) => void garde.set(k, v) },
    });
    // Le navigateur retire les balises d'un refus de Frappe : ici, à la main.
    Object.defineProperty(globalThis, "DOMParser", {
      configurable: true,
      value: class {
        parseFromString(html: string) {
          return { body: { textContent: html.replace(/<[^>]*>/g, "") } };
        }
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
    if (stockageDOrigine) Object.defineProperty(globalThis, "sessionStorage", stockageDOrigine);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    if (analyseurDOrigine) Object.defineProperty(globalThis, "DOMParser", analyseurDOrigine);
    else Reflect.deleteProperty(globalThis, "DOMParser");
  });

  test("créer un ordre : lire la nomenclature, faire PRÉPARER l'ordre, enregistrer le brouillon complété", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse === "/api/resource/BOM/BOM-AXE-20-001") return { corps: { data: { name: "BOM-AXE-20-001", company: "NODE-TECH" } } };
      if (a.adresse === `/api/method/${METHODES_DE_FABRICATION.preparer}`) return { corps: { message: BROUILLON } };
      if (a.adresse === "/api/resource/Work Order" && a.methode === "POST") return { corps: { data: { name: "MFG-WO-2026-00007" } } };
      return undefined;
    });
    const cree = await creerDocument("Work Order", SAISIE);

    assert.equal(cree.name, "MFG-WO-2026-00007");
    assert.deepEqual(resume(appels), [
      "GET /api/resource/BOM/BOM-AXE-20-001",
      `POST /api/method/${METHODES_DE_FABRICATION.preparer}`,
      "POST /api/resource/Work Order",
    ]);
    assert.deepEqual(appels[1].corps, { bom_no: "BOM-AXE-20-001", item: "AXE-20", qty: 10, company: "NODE-TECH" });
    const envoye = appels[2].corps!;
    assert.equal(envoye.skip_transfer, 1);
    assert.equal(envoye.source_warehouse, "Stores - NT");
    assert.equal(envoye.company, "NODE-TECH");
    assert.deepEqual(envoye.operations, BROUILLON.operations);
    assert.ok((envoye.required_items as { source_warehouse: string }[]).every((l) => l.source_warehouse === "Stores - NT"));
  });

  test("une saisie incomplète ne part pas : aucun appel, et la raison en clair", async () => {
    const appels = doublerLeReseau(() => undefined);
    await assert.rejects(
      () => creerDocument("Work Order", { ...SAISIE, source_warehouse: "" }),
      (e: unknown) => e instanceof FrappeError && e.status === 400 && /l'entrepôt de la matière/.test(e.message),
    );
    assert.deepEqual(appels, []);
  });

  test("si ERPNext ne prépare pas l'ordre, rien n'est enregistré", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse.startsWith("/api/resource/BOM/")) return { corps: { data: { name: "B", company: "S" } } };
      if (a.adresse.startsWith("/api/method/")) return { corps: { message: null } };
      return undefined;
    });
    await assert.rejects(() => creerDocument("Work Order", SAISIE), /n'a pas préparé l'ordre/);
    assert.equal(appels.filter((a) => a.adresse === "/api/resource/Work Order").length, 0);
  });

  test("si ERPNext rend autre chose qu'un ordre, rien n'est enregistré non plus", async () => {
    // Ce qui part ensuite est enregistré SOUS le type « Work Order » : un brouillon
    // d'un autre type y deviendrait un ordre fait de champs qui ne sont pas les siens.
    const appels = doublerLeReseau((a) => {
      if (a.adresse.startsWith("/api/resource/BOM/")) return { corps: { data: { name: "B", company: "S" } } };
      if (a.adresse.startsWith("/api/method/")) return { corps: { message: { doctype: "BOM", item: "AXE-20" } } };
      return undefined;
    });
    await assert.rejects(() => creerDocument("Work Order", SAISIE), /n'a pas préparé l'ordre/);
    assert.equal(appels.filter((a) => a.adresse === "/api/resource/Work Order").length, 0);
  });

  test("un refus d'ERPNext à la préparation est rendu dans les mots de l'atelier", async () => {
    doublerLeReseau((a) => {
      if (a.adresse.startsWith("/api/resource/BOM/")) return { corps: { data: { name: "B", company: "S" } } };
      return {
        statut: 417,
        corps: { _server_messages: JSON.stringify([JSON.stringify({ message: "Default BOM for <strong>AXE-20</strong> not found" })]) },
      };
    });
    await assert.rejects(
      () => creerDocument("Work Order", SAISIE),
      (e: unknown) => e instanceof FrappeError && e.message === "« AXE-20 » n'a pas de nomenclature validée : validez sa nomenclature avant de lancer une fabrication.",
    );
  });

  test("sans le rôle, la lecture de la nomenclature est refusée — en français, sans l'adresse de la personne", async () => {
    // Le refus tel que Frappe 15 le rend à qui n'a pas le rôle (relevé sur un vrai site).
    doublerLeReseau(() => ({
      statut: 403,
      corps: {
        exc_type: "PermissionError",
        _server_messages: JSON.stringify([
          JSON.stringify({
            message:
              "User salarie@exemple.fr does not have doctype access via role permission for document BOM<br>User salarie@exemple.fr does not have access to this document",
          }),
        ]),
      },
    }));
    await assert.rejects(
      () => creerDocument("Work Order", SAISIE),
      (e: unknown) =>
        e instanceof FrappeError &&
        e.message === "Votre rôle ne permet pas cette action. Demandez-la au responsable de votre espace." &&
        !e.message.includes("@"),
    );
  });

  test("tout autre document se crée comme avant : un seul appel, la saisie telle quelle", async () => {
    const appels = doublerLeReseau((a) => (a.methode === "POST" ? { corps: { data: { name: "POSTE-1" } } } : undefined));
    await creerDocument("Workstation", { workstation_name: "Tour CN" });
    assert.deepEqual(resume(appels), ["POST /api/resource/Workstation"]);
    assert.deepEqual(appels[0].corps, { workstation_name: "Tour CN" });
  });

  test("déclarer : ERPNext prépare le mouvement, on l'enregistre, on le valide", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse === `/api/method/${METHODES_DE_FABRICATION.declarer}`) return { corps: { message: { doctype: "Stock Entry", purpose: "Manufacture" } } };
      if (a.adresse === "/api/resource/Stock Entry" && a.methode === "POST") return { corps: { data: { name: "MAT-STE-2026-00009" } } };
      if (a.adresse === "/api/resource/Stock Entry/MAT-STE-2026-00009") return { corps: { data: { name: "MAT-STE-2026-00009", docstatus: 0 } } };
      if (a.adresse === "/api/method/frappe.client.submit") return { corps: { message: {} } };
      return undefined;
    });
    assert.deepEqual(await declarerProduction("MFG-WO-2026-00007", 10), { mouvement: "MAT-STE-2026-00009" });
    assert.deepEqual(appels[0].corps, { work_order_id: "MFG-WO-2026-00007", purpose: "Manufacture", qty: 10 });
    assert.deepEqual(resume(appels), [
      `POST /api/method/${METHODES_DE_FABRICATION.declarer}`,
      "POST /api/resource/Stock Entry",
      "GET /api/resource/Stock Entry/MAT-STE-2026-00009",
      "POST /api/method/frappe.client.submit",
    ]);
  });

  test("la matière manque : le brouillon est RETIRÉ, et le refus rendu dit combien il manque et où", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse.startsWith(`/api/method/${METHODES_DE_FABRICATION.declarer}`)) return { corps: { message: { doctype: "Stock Entry" } } };
      if (a.adresse === "/api/resource/Stock Entry" && a.methode === "POST") return { corps: { data: { name: "MAT-STE-2026-00009" } } };
      if (a.adresse === "/api/resource/Stock Entry/MAT-STE-2026-00009" && a.methode === "GET") return { corps: { data: { name: "MAT-STE-2026-00009" } } };
      if (a.adresse === "/api/method/frappe.client.submit") {
        return {
          statut: 417,
          corps: {
            _server_messages: JSON.stringify([
              JSON.stringify({
                message:
                  '<strong>20.0</strong> units of <a href="/app/Form/Item/BARRE">Item BARRE</a> needed in <a href="/app/Form/Warehouse/Stores">Warehouse Stores - NT</a> to complete this transaction.',
              }),
            ]),
          },
        };
      }
      if (a.adresse === "/api/resource/Stock Entry/MAT-STE-2026-00009" && a.methode === "DELETE") return { corps: { message: "ok" } };
      return undefined;
    });
    await assert.rejects(
      () => declarerProduction("MFG-WO-2026-00007", 10),
      (e: unknown) =>
        e instanceof FrappeError &&
        e.message.startsWith("Stock insuffisant : il manque 20 × « BARRE » dans l'entrepôt « Stores - NT »."),
    );
    assert.equal(resume(appels).at(-1), "DELETE /api/resource/Stock Entry/MAT-STE-2026-00009");
  });

  test("un brouillon qui ne se retire pas ne masque pas le vrai refus", async () => {
    doublerLeReseau((a) => {
      if (a.adresse.startsWith("/api/method/erpnext")) return { corps: { message: { doctype: "Stock Entry" } } };
      if (a.methode === "POST" && a.adresse === "/api/resource/Stock Entry") return { corps: { data: { name: "S-1" } } };
      if (a.methode === "GET") return { corps: { data: { name: "S-1" } } };
      if (a.adresse === "/api/method/frappe.client.submit") return { statut: 417, corps: { message: "Time logs are required for Job Card X" } };
      return { statut: 403, corps: { message: "Not permitted" } };
    });
    await assert.rejects(() => declarerProduction("O", 1), /Pointez au moins un temps/);
  });

  test("annuler un ordre : ses fiches de travail en brouillon sont retirées — toutes, pointées ou non", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse === "/api/method/frappe.client.cancel") return { corps: { message: {} } };
      if (a.adresse.startsWith("/api/resource/Job Card?")) {
        return { corps: { data: [{ name: "PO-JOB-1", total_time_in_mins: 0 }, { name: "PO-JOB-2", total_time_in_mins: 60 }] } };
      }
      if (a.methode === "DELETE") return { corps: { message: "ok" } };
      return undefined;
    });
    await annulerDocument("Work Order", "MFG-WO-2026-00007");
    assert.deepEqual(resume(appels), [
      "POST /api/method/frappe.client.cancel",
      "GET /api/resource/Job Card",
      "DELETE /api/resource/Job Card/PO-JOB-1",
      "DELETE /api/resource/Job Card/PO-JOB-2",
    ]);
    const filtres = JSON.parse(new URLSearchParams(appels[1].adresse.split("?")[1]).get("filters")!) as Record<string, unknown>;
    assert.deepEqual(filtres, { work_order: "MFG-WO-2026-00007", docstatus: 0 });
  });

  test("annuler autre chose qu'un ordre ne touche à aucune fiche de travail", async () => {
    const appels = doublerLeReseau((a) => (a.adresse === "/api/method/frappe.client.cancel" ? { corps: { message: {} } } : undefined));
    await annulerDocument("Sales Invoice", "FAC-1");
    assert.deepEqual(resume(appels), ["POST /api/method/frappe.client.cancel"]);
  });

  test("un ordre annulé reste annulé même si ses fiches ne se retirent pas", async () => {
    doublerLeReseau((a) => {
      if (a.adresse === "/api/method/frappe.client.cancel") return { corps: { message: {} } };
      return { statut: 403, corps: { message: "Not permitted" } };
    });
    await annulerDocument("Work Order", "MFG-WO-1");
  });

  test("un ordre qui ne s'annule PAS garde ses fiches", async () => {
    const appels = doublerLeReseau((a) =>
      a.adresse === "/api/method/frappe.client.cancel"
        ? { statut: 417, corps: { message: "Cannot cancel because submitted Stock Entry MAT-STE-1 exists" } }
        : undefined,
    );
    await assert.rejects(() => annulerDocument("Work Order", "MFG-WO-1"), /Des pièces sont déclarées sur cet ordre \(MAT-STE-1\)/);
    assert.deepEqual(resume(appels), ["POST /api/method/frappe.client.cancel"]);
  });

  test("clore un ordre : une fiche déjà pointée RESTE, les autres sont retirées", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.adresse === `/api/method/${METHODES_DE_FABRICATION.clore}`) return { corps: { message: "Closed" } };
      if (a.adresse.startsWith("/api/resource/Job Card?")) {
        return { corps: { data: [{ name: "PO-JOB-1", total_time_in_mins: 0 }, { name: "PO-JOB-2", total_time_in_mins: 60 }] } };
      }
      if (a.methode === "DELETE") return { corps: { message: "ok" } };
      return undefined;
    });
    await cloreOrdre("MFG-WO-2026-00007");
    assert.deepEqual(appels[0].corps, { work_order: "MFG-WO-2026-00007", status: "Closed" });
    assert.deepEqual(resume(appels).slice(1), ["GET /api/resource/Job Card", "DELETE /api/resource/Job Card/PO-JOB-1"]);
  });

  test("pointer : les temps déjà là repartent AVEC leur nom, relus à l'instant", async () => {
    const deja = temps("abc", "2026-10-13 08:00:00", "2026-10-13 09:30:00", 4, 90);
    const appels = doublerLeReseau((a) => {
      if (a.methode === "GET") return { corps: { data: { name: "PO-JOB00001", time_logs: [deja] } } };
      if (a.methode === "PUT") return { corps: { data: { name: "PO-JOB00001" } } };
      return undefined;
    });
    const ligne = { from_time: "2026-10-13 10:00:00", to_time: "2026-10-13 12:00:00", completed_qty: 6 };
    await pointerSurLaFiche("PO-JOB00001", ligne);
    assert.deepEqual(resume(appels), ["GET /api/resource/Job Card/PO-JOB00001", "PUT /api/resource/Job Card/PO-JOB00001"]);
    assert.deepEqual(appels[1].corps, { time_logs: [deja, ligne] });
  });

  test("retirer un temps : les autres repartent, celui-là non", async () => {
    const a1 = temps("abc", "x", "y", 4);
    const a2 = temps("def", "x", "y", 6);
    const appels = doublerLeReseau((a) => {
      if (a.methode === "GET") return { corps: { data: { name: "PO-JOB00001", time_logs: [a1, a2] } } };
      if (a.methode === "PUT") return { corps: { data: { name: "PO-JOB00001" } } };
      return undefined;
    });
    await retirerPointage("PO-JOB00001", "abc");
    assert.deepEqual(appels[1].corps, { time_logs: [a2] });
  });

  test("rouvrir : annuler, PUIS créer la fiche qui la remplace — jamais l'un sans l'autre", async () => {
    const terminee = fiche({ docstatus: 1, time_logs: [temps("abc", "2026-10-13 08:00:00", "2026-10-13 09:30:00", 4, 90)] });
    const appels = doublerLeReseau((a) => {
      if (a.methode === "GET") return { corps: { data: terminee } };
      if (a.adresse === "/api/method/frappe.client.cancel") return { corps: { message: {} } };
      if (a.methode === "POST" && a.adresse === "/api/resource/Job Card") return { corps: { data: { name: "PO-JOB00001-1" } } };
      return undefined;
    });
    assert.equal(await rouvrirLaFiche("PO-JOB00001"), "PO-JOB00001-1");
    assert.deepEqual(resume(appels), [
      "GET /api/resource/Job Card/PO-JOB00001",
      "POST /api/method/frappe.client.cancel",
      "POST /api/resource/Job Card",
    ]);
    assert.deepEqual(appels[1].corps, { doctype: "Job Card", name: "PO-JOB00001" });
    assert.equal(appels[2].corps?.amended_from, "PO-JOB00001");
    assert.equal(appels[2].corps?.operation_id, "1ta804mrmp");
    assert.deepEqual(appels[2].corps?.time_logs, [
      { from_time: "2026-10-13 08:00:00", to_time: "2026-10-13 09:30:00", completed_qty: 4 },
    ]);
  });

  test("si l'annulation est refusée, aucune seconde fiche n'est créée", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.methode === "GET") return { corps: { data: fiche({ docstatus: 1 }) } };
      return { statut: 417, corps: { message: "The Job Card X is used to calculate the valuation cost for the finished good Y." } };
    });
    await assert.rejects(() => rouvrirLaFiche("PO-JOB00001"), /Des pièces sont déjà déclarées sur cet ordre/);
    assert.equal(appels.filter((a) => a.methode === "POST" && a.adresse === "/api/resource/Job Card").length, 0);
  });

  test("recréer une fiche annulée restée seule : la copie, sans rien annuler", async () => {
    const appels = doublerLeReseau((a) => {
      if (a.methode === "GET") return { corps: { data: fiche({ docstatus: 2 }) } };
      if (a.methode === "POST" && a.adresse === "/api/resource/Job Card") return { corps: { data: { name: "PO-JOB00001-1" } } };
      return undefined;
    });
    assert.equal(await recreerLaFiche("PO-JOB00001"), "PO-JOB00001-1");
    assert.deepEqual(resume(appels), ["GET /api/resource/Job Card/PO-JOB00001", "POST /api/resource/Job Card"]);
  });

  test("la fiche qui remplace : cherchée sur le même ordre et la même ligne d'opération, annulées exclues", async () => {
    const appels = doublerLeReseau(() => ({ corps: { data: [{ name: "PO-JOB00001-1" }] } }));
    assert.equal(await ficheQuiRemplace(fiche({ docstatus: 2 })), "PO-JOB00001-1");
    const filtres = JSON.parse(new URLSearchParams(appels[0].adresse.split("?")[1]).get("filters")!) as Record<string, unknown>;
    assert.deepEqual(filtres, {
      work_order: "MFG-WO-2026-00001",
      operation_id: "1ta804mrmp",
      docstatus: ["<", 2],
      name: ["!=", "PO-JOB00001"],
    });
  });

  test("une fiche sans ligne d'opération n'a pas de remplaçante à chercher", async () => {
    const appels = doublerLeReseau(() => undefined);
    assert.equal(await ficheQuiRemplace(fiche({ operation_id: "" })), null);
    assert.deepEqual(appels, []);
  });
});

// ── Le provisionneur ──────────────────────────────────────────────────────

describe("le réglage d'atelier des sites", () => {
  const provisionneur = lire("../ops/site-provisioner/server.py");

  test("le provisionneur désactive la planification à capacité finie, parmi ses invariants et avant d'enregistrer", () => {
    const invariants = provisionneur.slice(provisionneur.indexOf("def ensure_erpnext_ready"), provisionneur.indexOf("def set_public_host_name"));
    const reglage = invariants.indexOf('frappe.db.set_single_value("Manufacturing Settings", "disable_capacity_planning", 1)');
    assert.ok(reglage > 0, "le réglage est posé dans ensure_erpnext_ready");
    assert.ok(reglage < invariants.indexOf("frappe.db.commit()"), "avant le commit");
    assert.match(invariants, /if frappe\.db\.exists\("DocType", "Manufacturing Settings"\):\n    frappe\.db\.set_single_value\("Manufacturing Settings"/);
  });

  test("le script de rattrapage ne fait que LIRE sans son drapeau, et n'écrit que ce réglage", () => {
    const script = lire("../ops/regler-atelier.sh");
    assert.match(script, /APPLIQUER=0/);
    assert.match(script, /--appliquer\) APPLIQUER=1 ;;/);
    assert.match(script, /if not appliquer:\s*\n\s*bilan\["a_regler"\] \+= 1/);
    const ecritures = script.match(/frappe\.db\.set_single_value\([^)]*\)/g) ?? [];
    assert.deepEqual(ecritures, ['frappe.db.set_single_value("Manufacturing Settings", "disable_capacity_planning", 1)']);
    assert.doesNotMatch(script, /frappe\.(delete_doc|get_doc\(\{)|\.insert\(|\.save\(/);
    // Un site sans ERPNext est laissé ; un site en panne n'arrête pas les autres.
    assert.match(script, /if "erpnext" not in frappe\.get_installed_apps\(\):/);
    assert.match(script, /except Exception as erreur:/);
  });
});

describe("déclarer en plusieurs fois (17/10/2026)", () => {
  const ordre = (ops: { fait: number; perdu?: number; status?: string }[], produit = 0) =>
    avancementDe({
      name: "OF",
      docstatus: 1,
      status: "In Process",
      qty: 10,
      produced_qty: produit,
      operations: ops.map((o, i) => ({ operation: `Op${i}`, workstation: "P", completed_qty: o.fait, process_loss_qty: o.perdu ?? 0, status: o.status ?? "Work in Progress" })),
    });

  test("un lot terminé sur TOUTES les opérations se déclare tout de suite", () => {
    const d = declarationPossible(ordre([{ fait: 8 }, { fait: 4 }]));
    assert.deepEqual(d, { possible: true, libre: false, quantite: 4, bonnes: 4, perdues: 0, partielle: true });
  });

  test("ce qui est déjà déclaré n'est pas redéclaré", () => {
    const d = declarationPossible(ordre([{ fait: 8 }, { fait: 8 }], 4));
    assert.equal(d.possible && d.quantite, 4);
  });

  test("rien de fini sur une opération : on attend, et on le dit", () => {
    const d = declarationPossible(ordre([{ fait: 4 }, { fait: 0 }]));
    assert.equal(d.possible, false);
  });

  test("⚠️  une opération qui porte une perte : pas de déclaration partielle (ERPNext la retrancherait deux fois)", () => {
    const d = declarationPossible(ordre([{ fait: 6, perdu: 4, status: "Completed" }, { fait: 4 }]));
    assert.equal(d.possible, false);
  });
});

describe("la borne achève ce qui est fini (18/10/2026)", () => {
  const fiche = (o: Record<string, unknown>) => ({
    name: "PO-JOB1",
    docstatus: 0,
    for_quantity: 5,
    total_completed_qty: 5,
    time_logs: [{ from_time: "2026-10-18 08:00:00", to_time: "2026-10-18 08:12:00", completed_qty: 5 }],
    ...o,
  });

  test("toutes les pièces bonnes, aucun pointage ouvert : la fiche se termine", async () => {
    const { ficheAchevable } = await import("@/lib/erp/fabrication");
    assert.equal(ficheAchevable(fiche({})), true);
  });

  test("une pièce de moins, un collègue encore dessus, déjà validée, sans temps : elle attend", async () => {
    const { ficheAchevable } = await import("@/lib/erp/fabrication");
    assert.equal(ficheAchevable(fiche({ total_completed_qty: 4 })), false, "jamais de perte devinée");
    assert.equal(
      ficheAchevable(fiche({ time_logs: [{ from_time: "x", to_time: "y", completed_qty: 5 }, { from_time: "z", to_time: null }] })),
      false,
    );
    assert.equal(ficheAchevable(fiche({ docstatus: 1 })), false);
    assert.equal(ficheAchevable(fiche({ time_logs: [] })), false);
  });

  const ordre = (ops: Record<string, unknown>[], o: Record<string, unknown> = {}) => ({
    name: "WO",
    docstatus: 1,
    status: "In Process",
    qty: 20,
    produced_qty: 0,
    process_loss_qty: 0,
    operations: ops,
    ...o,
  });

  test("un lot fini sur toutes les opérations se déclare ; l'ordre entier aussi", async () => {
    const { declarationAutomatique } = await import("@/lib/erp/fabrication");
    assert.equal(
      declarationAutomatique(ordre([
        { operation: "Réglage", completed_qty: 20, status: "Completed" },
        { operation: "Tournage", completed_qty: 5, status: "Work in Progress" },
      ])),
      5,
    );
    assert.equal(
      declarationAutomatique(ordre([
        { operation: "Réglage", completed_qty: 20, status: "Completed" },
        { operation: "Tournage", completed_qty: 20, status: "Completed" },
      ], { produced_qty: 5 })),
      15,
    );
  });

  test("perte, ordre en pause, sans opérations, rien de neuf : rien n'est déclaré", async () => {
    const { declarationAutomatique } = await import("@/lib/erp/fabrication");
    const finies = [{ operation: "Tournage", completed_qty: 18, status: "Completed" }];
    assert.equal(declarationAutomatique(ordre(finies)), null, "2 pièces seraient comptées perdues");
    assert.equal(declarationAutomatique(ordre([{ operation: "T", completed_qty: 20, status: "Completed" }], { status: "Stopped" })), null);
    assert.equal(declarationAutomatique(ordre([])), null, "quantité libre : au responsable");
    assert.equal(declarationAutomatique(ordre([{ operation: "T", completed_qty: 5, status: "Work in Progress" }], { produced_qty: 5 })), null);
  });
});
