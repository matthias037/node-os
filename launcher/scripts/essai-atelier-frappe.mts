/**
 * Essai de l'ATELIER — lancer un ordre de fabrication, pointer ses fiches de
 * travail, déclarer la production — contre un VRAI ERPNext : celui du poste de
 * développement, et lui seul.
 *
 * ── Pourquoi il existe ───────────────────────────────────────────────────────
 *
 * `npm test` fixe ce que nos écrans ENVOIENT. Ce qu'ERPNext en fait ne se voit
 * que chez lui, et l'atelier est l'endroit où il surprend le plus (13/10/2026) :
 * un ordre enregistré tel quel n'a pas d'opérations ; préparé sans société, il
 * est refusé sur son entrepôt ; une fiche terminée à 4 pièces sur 10 est
 * acceptée, et compte les 6 autres en perte ; la perte d'un ordre est retranchée
 * de chaque déclaration.
 *
 * Ici, c'est le VRAI code du navigateur qui tourne — `lib/erp/api.ts`, sans une
 * ligne changée : `creerDocument`, `soumettreDocument`, `pointerSurLaFiche`,
 * `declarerProduction`, `rouvrirLaFiche`, `cloreOrdre`, `annulerDocument` — et
 * les vraies règles de `lib/erp/fabrication.ts`. Seul `fetch` est doublé : au
 * lieu de traverser le réseau, chaque requête est rejouée dans le bench par les
 * fonctions mêmes que Frappe appelle pour elle (`scripts/pont-frappe.py`).
 *
 * ── Ce qu'il laisse sur le site : rien ───────────────────────────────────────
 *
 * Tout se passe dans UNE transaction, annulée en sortant. Aucun document n'est
 * enregistré, aucun compteur n'avance, aucune écriture comptable ne reste.
 * `ops/essai-atelier-frappe.sh` le contrôle : chaque table du site a, après
 * l'essai, la taille qu'elle avait avant.
 *
 * ── Ce qu'il ne prouve pas ───────────────────────────────────────────────────
 *
 * Ni le réseau, ni la session, ni le jeton CSRF, ni ce que l'ÉCRAN affiche. Ce
 * qui est prouvé : ERPNext accepte nos charges avec les droits de la personne
 * — un salarié au rôle « Atelier & stock » —, et les compte comme l'écran le dit.
 *
 * ── Lancement ────────────────────────────────────────────────────────────────
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-atelier-frappe.sh
 *
 * ── Les deux états d'un site ─────────────────────────────────────────────────
 *
 * ERPNext planifie par défaut chaque fiche sur son poste ; `ops/regler-atelier.sh`
 * et le provisionneur désactivent cette planification. L'essai se joue dans
 * l'état où il trouve le site — ou dans l'autre, posé le temps de l'essai :
 *
 *     ESSAI_PLANIFICATION=1 ./ops/essai-atelier-frappe.sh   # un site PAS encore réglé
 *     ESSAI_PLANIFICATION=0 ./ops/essai-atelier-frappe.sh   # un site réglé
 *
 * Tout le parcours tient dans les deux. Une seule étape change : pointer à une
 * heure où une AUTRE fiche est seulement PRÉVUE sur le même poste est refusé
 * tant que la planification est active.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { RESSOURCES_ERP } from "@/config/erp";
import {
  annulerDocument,
  cloreOrdre,
  creerDocument,
  declarationsDeLOrdre,
  declarerProduction,
  fichesDeLOrdre,
  lireDocument,
  listerDocuments,
  pointerSurLaFiche,
  retirerPointage,
  rouvrirLaFiche,
  soumettreDocument,
  stockDesArticles,
  verifierPermission,
  type DocumentFrappe,
} from "@/lib/erp/api";
import {
  avancementDe,
  avertissementDeFin,
  besoinsDeMatiere,
  cleDeStock,
  declarationPossible,
  etatDeLaFiche,
  ligneDePointage,
  prochaineFiche,
} from "@/lib/erp/fabrication";
import { rolesFrappeDe } from "@/lib/tenancy/roles-frappe";

import {
  administrer,
  diagnostic,
  etape,
  fermer,
  refus,
  reussites,
  SITE,
} from "./pont-navigateur";

const DIRIGEANT = process.env.ESSAI_DIRIGEANT ?? "test@gmail.com";
const SALARIE = process.env.ESSAI_SALARIE ?? "test1@gmail.com";
const MARQUE = `essai-atelier-${randomBytes(3).toString("hex")}`;

const ecran = (slug: string) => {
  const r = RESSOURCES_ERP.find((x) => x.slug === slug);
  assert.ok(r, `écran ${slug}`);
  return r;
};
const champ = (slug: string, nom: string) => {
  const c = ecran(slug).champs.find((x) => x.nom === nom);
  assert.ok(c, `${slug}.${nom}`);
  return c;
};

/** Pointer comme la carte de l'écran : la saisie est contrôlée, puis envoyée. */
async function pointer(fiche: string, date: string, debut: string, fin: string, pieces: number): Promise<void> {
  const etat = etatDeLaFiche(await lireDocument("Job Card", fiche));
  const lue = ligneDePointage({ date, debut, fin, pieces: String(pieces) }, etat.reste);
  if ("erreur" in lue) throw new Error(`pointage refusé par l'écran : ${lue.erreur}`);
  await pointerSurLaFiche(fiche, lue.ligne);
}

const nombre = (v: unknown) => Number(v) || 0;

// ── L'essai ─────────────────────────────────────────────────────────────────

let code = 0;
try {
  console.log(`\n═══ L'atelier, contre l'ERPNext du poste (${SITE}) — transaction annulée à la fin ═══\n`);

  for (const compte of [DIRIGEANT, SALARIE]) {
    assert.ok(await administrer<boolean>({ c: "existe", doctype: "User", nom: compte }), `le compte ${compte} existe sur ${SITE}`);
  }

  // L'état du site : planification d'ERPNext active (un site pas encore réglé)
  // ou non. Celui qu'on trouve, sauf demande contraire — posée dans la
  // transaction, donc défaite avec le reste.
  const voulue = process.env.ESSAI_PLANIFICATION;
  const planifie = await administrer<boolean>(
    voulue === "1" || voulue === "0" ? { c: "planification", active: voulue === "1" } : { c: "planification" },
  );
  console.log(
    planifie
      ? "État du site : planification d'ERPNext ACTIVE — celui d'un site qui n'a pas reçu `ops/regler-atelier.sh`.\n"
      : "État du site : planification d'ERPNext désactivée — celui d'un site réglé.\n",
  );

  // ── 0. Ce que le Dirigeant prépare : postes, opérations, gamme, articles, nomenclatures ──
  console.log("── Le Dirigeant décrit sa pièce");
  await administrer({ c: "utilisateur", email: DIRIGEANT });

  const TOUR = `Tour CN ${MARQUE}`;
  const FRAISEUSE = `Fraiseuse ${MARQUE}`;
  const TOURNAGE = `Tournage ${MARQUE}`;
  const FRAISAGE = `Fraisage ${MARQUE}`;
  const GAMME = `Gamme axe ${MARQUE}`;
  const BARRE = `BARRE-${MARQUE}`;
  const AXE = `AXE-${MARQUE}`;
  const BRIDE = `BRIDE-${MARQUE}`;
  let nomenclature = "";
  let nomenclatureSimple = "";
  let matiere = "";
  let finis = "";

  await etape("deux postes, deux opérations, une gamme — par les charges de nos écrans", async () => {
    await creerDocument("Workstation", { workstation_name: TOUR, hour_rate_labour: 40, production_capacity: 1 });
    await creerDocument("Workstation", { workstation_name: FRAISEUSE, hour_rate_labour: 60, production_capacity: 1 });
    await creerDocument("Operation", { name: TOURNAGE, workstation: TOUR });
    await creerDocument("Operation", { name: FRAISAGE, workstation: FRAISEUSE });
    await creerDocument("Routing", {
      routing_name: GAMME,
      operations: [
        { operation: TOURNAGE, workstation: TOUR, time_in_mins: 30 },
        { operation: FRAISAGE, workstation: FRAISEUSE, time_in_mins: 12 },
      ],
    });
  });

  await etape("les entrepôts proposés d'office par l'écran existent bien sur ce site", async () => {
    for (const [nom, pose] of [["source_warehouse", (v: string) => (matiere = v)], ["fg_warehouse", (v: string) => (finis = v)]] as const) {
      const defaut = champ("ordres-fabrication", nom).defautServeur;
      assert.ok(defaut);
      const trouves = await listerDocuments(defaut.doctype, { champs: ["name"], filtres: defaut.filtres, limite: 1 });
      assert.equal(trouves.length, 1, `${nom} : un entrepôt par défaut`);
      pose(trouves[0].name);
    }
    assert.notEqual(matiere, finis);
  });

  await etape("une matière, deux pièces stockées, et deux nomenclatures validées — l'une avec gamme", async () => {
    const article = (code: string, extra: Record<string, unknown> = {}) =>
      creerDocument("Item", { item_code: code, item_name: code, item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1, ...extra });
    await article(BARRE, { valuation_rate: 8 });
    await article(AXE);
    await article(BRIDE);

    // La charge du formulaire d'une nomenclature à gamme (`serialiser` du champ « Gamme »).
    const gamme = ecran("nomenclatures").champsOptionnels?.find((c) => c.nom === "routing")?.serialiser;
    assert.ok(gamme);
    const avecGamme = await creerDocument("BOM", { item: AXE, quantity: 1, items: [{ item_code: BARRE, qty: 2 }], ...gamme(GAMME) });
    await soumettreDocument("BOM", avecGamme.name);
    nomenclature = avecGamme.name;
    const relue = await lireDocument("BOM", nomenclature);
    assert.equal((relue.operations as unknown[]).length, 2, "la gamme est recopiée dans la nomenclature");
    assert.equal(relue.total_cost, 48, "coût de revient : 16 de matière + 32 d'opérations");

    const sansGamme = await creerDocument("BOM", { item: BRIDE, quantity: 1, items: [{ item_code: BARRE, qty: 1 }] });
    await soumettreDocument("BOM", sansGamme.name);
    nomenclatureSimple = sansGamme.name;
  });

  await etape("cinquante barres entrent en stock", async () => {
    const entree = await creerDocument("Stock Entry", {
      stock_entry_type: "Material Receipt",
      items: [{ item_code: BARRE, qty: 50, t_warehouse: matiere, basic_rate: 8 }],
    });
    await soumettreDocument("Stock Entry", entree.name);
  });

  // ── 1. Un salarié au rôle « Atelier & stock » ────────────────────────────
  console.log("\n── Un salarié au rôle « Atelier & stock » fabrique");
  const rolesDAvant = await administrer<string[]>({ c: "roles", email: SALARIE, rendre: true });

  await etape("avec les rôles d'un salarié ordinaire, il ne peut ni lancer un ordre ni pointer", async () => {
    await administrer({ c: "roles", email: SALARIE, roles: rolesFrappeDe(["Sales User", "Stock User", "HR User", "Projects User"], "employee") });
    await administrer({ c: "utilisateur", email: SALARIE });
    assert.equal(await verifierPermission("Work Order", "create"), false);
    assert.equal(await verifierPermission("Job Card", "write"), false);
    const message = await refus(() =>
      creerDocument("Work Order", { production_item: AXE, bom_no: nomenclature, qty: 1, source_warehouse: matiere, fg_warehouse: finis, planned_start_date: "2026-11-02" }),
    );
    assert.match(message, /rôle|accéder|droit/i);
  });

  await etape("avec « Atelier & stock » — et ce que ce rôle implique —, il le peut", async () => {
    const roles = rolesFrappeDe(["Sales User", "Manufacturing User", "HR User", "Projects User"], "employee");
    assert.ok(roles.includes("Stock User"));
    await administrer({ c: "utilisateur", email: DIRIGEANT });
    const poses = await administrer<string[]>({ c: "roles", email: SALARIE, roles });
    assert.deepEqual(poses, [...roles].sort());
    await administrer({ c: "utilisateur", email: SALARIE });
    for (const [doctype, droit] of [["Work Order", "create"], ["Work Order", "submit"], ["Job Card", "write"], ["Job Card", "submit"], ["Job Card", "cancel"], ["Job Card", "create"], ["Stock Entry", "create"]] as const) {
      assert.equal(await verifierPermission(doctype, droit), true, `${doctype} · ${droit}`);
    }
  });

  const SAISIE = { production_item: AXE, bom_no: nomenclature, qty: 10, source_warehouse: matiere, fg_warehouse: finis, planned_start_date: "2026-11-02" };
  let ordre = "";
  let fiches: DocumentFrappe[] = [];

  await etape("l'ordre est PRÉPARÉ par ERPNext : ses deux opérations, sa matière, sans entrepôt d'en-cours", async () => {
    const cree = await creerDocument("Work Order", SAISIE);
    ordre = cree.name;
    const doc = await lireDocument("Work Order", ordre);
    assert.equal(doc.docstatus, 0);
    assert.equal(doc.skip_transfer, 1);
    assert.ok(!doc.wip_warehouse, "aucun entrepôt d'en-cours");
    assert.equal(doc.fg_warehouse, finis);
    const operations = doc.operations as Record<string, unknown>[];
    assert.deepEqual(operations.map((o) => [o.operation, o.workstation, o.time_in_mins]), [[TOURNAGE, TOUR, 300], [FRAISAGE, FRAISEUSE, 120]]);
    const besoins = doc.required_items as Record<string, unknown>[];
    assert.deepEqual(besoins.map((b) => [b.item_code, b.required_qty, b.source_warehouse]), [[BARRE, 20, matiere]]);
    assert.equal(doc.planned_operating_cost, 320);
    assert.equal(declarationPossible(avancementDe(doc)).possible, false, "un brouillon ne se déclare pas");
  });

  await etape("LANCER l'ordre le valide — ce qui était refusé — et crée une fiche de travail par opération", async () => {
    await soumettreDocument("Work Order", ordre);
    const doc = await lireDocument("Work Order", ordre);
    assert.equal(doc.docstatus, 1);
    assert.equal(doc.status, "In Process");
    fiches = await fichesDeLOrdre(ordre);
    assert.deepEqual(fiches.map((f) => [f.operation, f.status, f.for_quantity]), [[TOURNAGE, "Open", 10], [FRAISAGE, "Open", 10]]);
    assert.equal(prochaineFiche(fiches), fiches[0].name);
    // L'entrepôt de la fiche, obligatoire chez ERPNext, vient de l'entrepôt de matière.
    assert.equal((await lireDocument("Job Card", fiches[0].name)).wip_warehouse, matiere);
  });

  await etape("la matière de l'ordre : il en faut 20, il y en a 50", async () => {
    const doc = await lireDocument("Work Order", ordre);
    const bins = await stockDesArticles([BARRE]);
    const stock = new Map(bins.map((b) => [cleDeStock(b.article, b.entrepot), b.quantite]));
    const [barre] = besoinsDeMatiere(doc, stock);
    assert.deepEqual([barre.besoin, barre.enStock, barre.manque], [20, 50, 0]);
  });

  await etape("déclarer AVANT les opérations : l'écran ne le propose pas, et ERPNext le refuse en nommant l'opération", async () => {
    const d = declarationPossible(avancementDe(await lireDocument("Work Order", ordre)));
    assert.equal(d.possible, false);
    assert.match((d as { motif: string }).motif, /Restent 2 opérations à terminer \(/);
    const message = await refus(() => declarerProduction(ordre, 10));
    assert.equal(message, `L'opération « ${TOURNAGE} » n'est pas terminée : terminez sa fiche de travail avant de déclarer la production.`);
    assert.equal((await declarationsDeLOrdre(ordre)).length, 0, "aucun brouillon de mouvement ne reste");
  });

  await etape("pointer la seconde opération avant la première : refusé, dans les mots de l'atelier", async () => {
    const message = await refus(() => pointer(fiches[1].name, "2026-11-02", "08:00", "09:00", 10));
    assert.equal(message, `Les opérations se font dans l'ordre de la gamme : terminez d'abord la fiche « ${TOURNAGE} », puis pointez « ${FRAISAGE} ».`);
  });

  await etape("pointer 4 pièces, puis 6 ; retirer un temps ; le remettre", async () => {
    await pointer(fiches[0].name, "2026-11-02", "08:00", "09:30", 4);
    let etat = etatDeLaFiche(await lireDocument("Job Card", fiches[0].name));
    assert.deepEqual([etat.fait, etat.reste, etat.minutes, etat.temps.length], [4, 6, 90, 1]);
    assert.equal((await lireDocument("Job Card", fiches[0].name)).status, "Work In Progress");

    await pointer(fiches[0].name, "2026-11-02", "10:00", "12:00", 6);
    etat = etatDeLaFiche(await lireDocument("Job Card", fiches[0].name));
    assert.deepEqual([etat.fait, etat.reste, etat.minutes, etat.temps.length], [10, 0, 210, 2]);

    await retirerPointage(fiches[0].name, etat.temps[1].nom);
    etat = etatDeLaFiche(await lireDocument("Job Card", fiches[0].name));
    assert.deepEqual([etat.fait, etat.temps.length], [4, 1]);
    assert.match(avertissementDeFin(etat) ?? "", /^4 pièces sur 10 : en terminant maintenant, les 6 autres seront comptées perdues/);

    await pointer(fiches[0].name, "2026-11-02", "10:00", "12:00", 6);
  });

  await etape("deux temps qui se chevauchent sur un même poste, pour deux fiches : refusé, et la fiche qui l'occupe est nommée", async () => {
    const autre = await creerDocument("Work Order", { ...SAISIE, qty: 2 });
    await soumettreDocument("Work Order", autre.name);
    const [premiere] = await fichesDeLOrdre(autre.name);
    const message = await refus(() => pointer(premiere.name, "2026-11-02", "08:30", "09:00", 1));
    assert.equal(
      message,
      `Ce poste est déjà occupé à ces heures par la fiche ${fiches[0].name}. Changez les heures — ou, si le poste mène plusieurs fabrications de front, augmentez « Fabrications en parallèle » sur sa fiche.`,
    );
    // Cet ordre n'ira pas plus loin : l'annuler retire aussi ses fiches.
    await annulerDocument("Work Order", autre.name);
    assert.equal((await lireDocument("Work Order", autre.name)).status, "Cancelled");
    assert.equal((await fichesDeLOrdre(autre.name)).length, 0, "les fiches d'un ordre annulé sont retirées");
  });

  await etape(
    planifie
      ? "⚠️  site NON réglé : pointer à une heure où une AUTRE fiche est seulement prévue sur le poste est REFUSÉ"
      : "site réglé : une fiche seulement PRÉVUE sur le poste n'empêche pas de pointer",
    async () => {
      // Deux ordres pour le même tour, le même jour. ERPNext, quand il planifie,
      // réserve au premier les premières heures du poste.
      const premier = await creerDocument("Work Order", { ...SAISIE, qty: 2, planned_start_date: "2026-11-10" });
      await soumettreDocument("Work Order", premier.name);
      const second = await creerDocument("Work Order", { ...SAISIE, qty: 2, planned_start_date: "2026-11-10" });
      await soumettreDocument("Work Order", second.name);
      const [prevue] = await fichesDeLOrdre(premier.name);
      const [aPointer] = await fichesDeLOrdre(second.name);

      // L'opérateur commence par le SECOND, à minuit et quart : l'heure que la
      // planification a donnée au premier, qui n'a pas commencé.
      if (planifie) {
        const message = await refus(() => pointer(aPointer.name, "2026-11-10", "00:15", "00:45", 1));
        assert.equal(
          message,
          `Ce poste est déjà occupé à ces heures par la fiche ${prevue.name}. Changez les heures — ou, si le poste mène plusieurs fabrications de front, augmentez « Fabrications en parallèle » sur sa fiche.`,
        );
      } else {
        await pointer(aPointer.name, "2026-11-10", "00:15", "00:45", 1);
        assert.equal(etatDeLaFiche(await lireDocument("Job Card", aPointer.name)).fait, 1);
      }
      await annulerDocument("Work Order", premier.name);
      await annulerDocument("Work Order", second.name);
    },
  );

  await etape("TERMINER la première fiche : l'ordre le sait, et son coût réel suit le temps pointé", async () => {
    assert.equal(avertissementDeFin(etatDeLaFiche(await lireDocument("Job Card", fiches[0].name))), null);
    await soumettreDocument("Job Card", fiches[0].name);
    const a = avancementDe(await lireDocument("Work Order", ordre));
    assert.deepEqual(a.operations.map((o) => [o.fait, o.perdu, o.minutes, o.terminee]), [[10, 0, 210, true], [0, 0, 0, false]]);
    // 210 minutes sur un tour à 40 € de l'heure.
    assert.equal((await lireDocument("Work Order", ordre)).actual_operating_cost, 140);
  });

  await etape("une fiche terminée ne se pointe plus — l'écran dit de la rouvrir", async () => {
    const message = await refus(() =>
      pointerSurLaFiche(fiches[0].name, { from_time: "2026-11-02 16:00:00", to_time: "2026-11-02 16:10:00", completed_qty: 0 }),
    );
    assert.equal(message, "Cette fiche est terminée : rouvrez-la pour corriger ses temps.");
  });

  let rouverte = "";
  await etape("terminer la seconde TROP TÔT (9 sur 10) : ERPNext l'accepte et compte une pièce perdue — puis la ROUVRIR", async () => {
    await pointer(fiches[1].name, "2026-11-02", "13:00", "15:00", 9);
    const etat = etatDeLaFiche(await lireDocument("Job Card", fiches[1].name));
    assert.match(avertissementDeFin(etat) ?? "", /^9 pièces sur 10 : en terminant maintenant, l'autre sera comptée perdue/);
    await soumettreDocument("Job Card", fiches[1].name);
    let a = avancementDe(await lireDocument("Work Order", ordre));
    assert.deepEqual([a.operations[1].fait, a.operations[1].perdu, a.operations[1].terminee], [9, 1, true]);
    assert.deepEqual(declarationPossible(a), { possible: true, libre: false, quantite: 10, bonnes: 9, perdues: 1 });

    rouverte = await rouvrirLaFiche(fiches[1].name);
    assert.notEqual(rouverte, fiches[1].name);
    const neuve = await lireDocument("Job Card", rouverte);
    assert.equal(neuve.docstatus, 0);
    assert.equal(neuve.amended_from, fiches[1].name);
    assert.deepEqual([etatDeLaFiche(neuve).fait, etatDeLaFiche(neuve).temps.length], [9, 1]);
    a = avancementDe(await lireDocument("Work Order", ordre));
    assert.deepEqual([a.operations[1].fait, a.operations[1].perdu, a.operations[1].terminee], [0, 0, false]);
    // L'ancienne est annulée ; la liste de l'ordre ne montre que la vivante.
    assert.deepEqual((await fichesDeLOrdre(ordre)).map((f) => f.name), [fiches[0].name, rouverte]);
  });

  await etape("la dixième pièce pointée, la fiche rouverte se termine sans perte", async () => {
    await pointer(rouverte, "2026-11-02", "15:00", "15:20", 1);
    await soumettreDocument("Job Card", rouverte);
    const a = avancementDe(await lireDocument("Work Order", ordre));
    assert.equal(a.operationsFinies, true);
    assert.deepEqual(declarationPossible(a), { possible: true, libre: false, quantite: 10, bonnes: 10, perdues: 0 });
  });

  await etape("DÉCLARER la production : 10 pièces entrent, 20 barres sortent, l'ordre est terminé", async () => {
    const d = declarationPossible(avancementDe(await lireDocument("Work Order", ordre)));
    assert.ok(d.possible);
    await declarerProduction(ordre, d.quantite);
    const doc = await lireDocument("Work Order", ordre);
    assert.deepEqual([doc.status, doc.produced_qty, nombre(doc.process_loss_qty)], ["Completed", 10, 0]);
    const stock = new Map((await stockDesArticles([BARRE, AXE])).map((b) => [cleDeStock(b.article, b.entrepot), b.quantite]));
    assert.equal(stock.get(cleDeStock(AXE, finis)), 10);
    assert.equal(stock.get(cleDeStock(BARRE, matiere)), 30);
    const declarations = await declarationsDeLOrdre(ordre);
    assert.deepEqual(declarations.map((x) => [x.fg_completed_qty, x.docstatus]), [[10, 1]]);
    assert.deepEqual(declarationPossible(avancementDe(doc)), { possible: false, motif: null });
  });

  await etape("un ordre dont des pièces sont déclarées ne s'annule plus — et l'écran dit quoi faire", async () => {
    const message = await refus(() => annulerDocument("Work Order", ordre));
    assert.match(message, /^Des pièces sont déclarées sur cet ordre \(.+\) : il ne s'annule plus\. Clôturez-le/);
  });

  // ── 2. La perte : ce qu'on déclare, et ce qui entre ───────────────────────
  console.log("\n── Une pièce ratée en route");
  await etape("3 pièces bonnes sur 4 : on déclare les 4 lancées, 3 entrent en stock, 8 barres sortent", async () => {
    const cree = await creerDocument("Work Order", { ...SAISIE, qty: 4, planned_start_date: "2026-11-03" });
    await soumettreDocument("Work Order", cree.name);
    const [tournage, fraisage] = await fichesDeLOrdre(cree.name);
    await pointer(tournage.name, "2026-11-03", "08:00", "10:00", 3);
    await soumettreDocument("Job Card", tournage.name);

    // La suivante ne peut pas compter plus de pièces que la précédente n'en a rendu.
    const trop = await refus(() =>
      pointerSurLaFiche(fraisage.name, { from_time: "2026-11-03 10:00:00", to_time: "2026-11-03 11:00:00", completed_qty: 4 }),
    );
    assert.equal(trop, `« ${TOURNAGE} » n'a rendu que 3 pièces : « ${FRAISAGE} » ne peut pas en compter 4.`);

    await pointer(fraisage.name, "2026-11-03", "10:00", "11:00", 3);
    await soumettreDocument("Job Card", fraisage.name);

    const d = declarationPossible(avancementDe(await lireDocument("Work Order", cree.name)));
    assert.deepEqual(d, { possible: true, libre: false, quantite: 4, bonnes: 3, perdues: 1 });
    assert.ok(d.possible);
    await declarerProduction(cree.name, d.quantite);

    const doc = await lireDocument("Work Order", cree.name);
    assert.deepEqual([doc.status, doc.produced_qty, doc.process_loss_qty], ["Completed", 3, 1]);
    const stock = new Map((await stockDesArticles([BARRE, AXE])).map((b) => [cleDeStock(b.article, b.entrepot), b.quantite]));
    assert.equal(stock.get(cleDeStock(AXE, finis)), 13, "10 + 3 pièces bonnes");
    assert.equal(stock.get(cleDeStock(BARRE, matiere)), 22, "la matière des 4 pièces lancées est sortie");
  });

  // ── 3. Un ordre sans gamme : en plusieurs fois, la matière qui manque, la clôture ──
  console.log("\n── Un ordre sans gamme");
  await etape("sans opérations : pas de fiche de travail, et les pièces se déclarent en plusieurs fois", async () => {
    const cree = await creerDocument("Work Order", { ...SAISIE, production_item: BRIDE, bom_no: nomenclatureSimple, qty: 100, planned_start_date: "2026-11-04" });
    await soumettreDocument("Work Order", cree.name);
    assert.equal((await fichesDeLOrdre(cree.name)).length, 0);
    let d = declarationPossible(avancementDe(await lireDocument("Work Order", cree.name)));
    assert.deepEqual(d, { possible: true, libre: true, quantite: 100, bonnes: 100, perdues: 0 });

    // 100 brides demandent 100 barres : il en reste 22.
    const doc = await lireDocument("Work Order", cree.name);
    const stock = new Map((await stockDesArticles([BARRE])).map((b) => [cleDeStock(b.article, b.entrepot), b.quantite]));
    assert.equal(besoinsDeMatiere(doc, stock)[0].manque, 78);
    const message = await refus(() => declarerProduction(cree.name, 100));
    assert.equal(
      message,
      `Stock insuffisant : il manque 78 × « ${BARRE} » dans l'entrepôt « ${matiere} ». Entrez la matière en stock (une réception, ou un mouvement de stock), puis recommencez.`,
    );
    assert.equal((await declarationsDeLOrdre(cree.name)).length, 0, "le brouillon refusé est retiré");

    await declarerProduction(cree.name, 5);
    await declarerProduction(cree.name, 2);
    const apres = await lireDocument("Work Order", cree.name);
    assert.deepEqual([apres.status, apres.produced_qty], ["In Process", 7]);
    d = declarationPossible(avancementDe(apres));
    assert.deepEqual(d, { possible: true, libre: true, quantite: 93, bonnes: 93, perdues: 0 });
    assert.equal(avancementDe(apres).entame, true);

    await cloreOrdre(cree.name);
    const clos = await lireDocument("Work Order", cree.name);
    assert.equal(clos.status, "Closed");
    assert.deepEqual(declarationPossible(avancementDe(clos)), { possible: false, motif: null });
  });

  await etape("une nomenclature en brouillon ne lance rien : refusé à la préparation, et dit", async () => {
    const autre = `PIECE-${MARQUE}`;
    await administrer({ c: "utilisateur", email: DIRIGEANT });
    await creerDocument("Item", { item_code: autre, item_name: autre, item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1 });
    const brouillon = await creerDocument("BOM", { item: autre, quantity: 1, items: [{ item_code: BARRE, qty: 1 }] });
    await administrer({ c: "utilisateur", email: SALARIE });
    const message = await refus(() => creerDocument("Work Order", { ...SAISIE, production_item: autre, bom_no: brouillon.name, qty: 1 }));
    assert.equal(message, `« ${autre} » n'a pas de nomenclature validée : validez sa nomenclature avant de lancer une fabrication.`);
  });

  await etape("clore un ordre à gamme : la fiche déjà pointée reste, celle qui ne l'est pas est retirée", async () => {
    const cree = await creerDocument("Work Order", { ...SAISIE, qty: 2, planned_start_date: "2026-11-05" });
    await soumettreDocument("Work Order", cree.name);
    const [tournage, fraisage] = await fichesDeLOrdre(cree.name);
    await pointer(tournage.name, "2026-11-05", "08:00", "09:00", 1);
    await cloreOrdre(cree.name);
    assert.equal((await lireDocument("Work Order", cree.name)).status, "Closed");
    assert.deepEqual((await fichesDeLOrdre(cree.name)).map((f) => f.name), [tournage.name]);
    assert.equal(await administrer<boolean>({ c: "existe", doctype: "Job Card", nom: fraisage.name }), false);
    assert.equal(await refus(() => pointer(tournage.name, "2026-11-05", "10:00", "11:00", 1)), "L'ordre de fabrication est en pause ou clos : reprenez-le pour y pointer (une pause se reprend, un ordre clos non).");
  });

  // ── 4. Les rôles du salarié sont remis, dans la transaction — puis tout est annulé ──
  await administrer({ c: "utilisateur", email: DIRIGEANT });
  await administrer({ c: "roles", email: SALARIE, roles: rolesDAvant });

  console.log(`\n${reussites()} vérifications réussies contre l'ERPNext du poste.`);
} catch (err) {
  code = 1;
  console.error(`\n✘ ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  console.error(diagnostic());
} finally {
  // « fin » fait ANNULER la transaction : rien de ce qui précède n'est enregistré.
  if (!(await fermer())) {
    code = 1;
    console.error("✘ Le pont n'a pas confirmé l'annulation de la transaction.");
  } else {
    console.log("Transaction annulée : rien n'est enregistré sur le site.");
  }
}
process.exit(code);
