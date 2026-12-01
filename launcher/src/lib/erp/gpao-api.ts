"use client";

/**
 * La GPAO, côté ERPNext : ce que les écrans de pilotage, de calcul des besoins
 * et de traçabilité lisent et écrivent.
 *
 * Même chemin que tout l'ERP (`lib/erp/api.ts`) : depuis le navigateur, avec
 * l'identité de la personne — ses droits ERPNext s'appliquent tels quels. Les
 * calculs eux-mêmes sont dans `lib/erp/gpao.ts`, sans réseau.
 *
 * ── Combien de requêtes ─────────────────────────────────────────────────────
 *
 * Les opérations d'un ordre, les lignes d'une commande, les composants d'une
 * nomenclature sont des tables ENFANTS : une liste ne les rend pas. On lit donc
 * chaque document, six à la fois. Un atelier de dix personnes a quelques
 * dizaines d'ordres ouverts ; au-delà de `PLAFOND`, l'écran le dit.
 */

import { CHAMP_DELAI, CHAMP_FOURNISSEUR, CHAMP_MAINTENANCE, CHAMP_PLAN, CHAMP_SOUS_TRAITANCE } from "@/config/erp-champs";
import { ecrireCarnet, lireCarnet, type CarnetDeMaintenance } from "@/lib/erp/maintenance";
import type { MarcheDesPostes } from "@/lib/erp/marche";
import { lirePlanDAtelier, type PlanDAtelier } from "@/lib/erp/plan-atelier";
import { champsMaisonPrets } from "@/lib/erp/champs-maison";
import { minutesParPieceDe, type Alea, type FicheDeTravail, type TempsPointe } from "@/lib/erp/aleas";
import { horodatageFrappe, instantFrappe } from "@/lib/pointage/horloge";
import {
  creerDocument,
  lignesEnfants,
  lireDocument,
  listerDocuments,
  mettreAJourDocument,
  soumettreDocument,
  utilisateurConnecte,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import {
  commandeFournisseurAEnregistrer,
  disponibilitesDepuisBins,
  ajouterJours,
  lignesACommander,
  mouvementDepuisBundle,
  operationsDeReglage,
  nomenclatureDepuisDocument,
  saisieDeLancement,
  type ArticleCbn,
  type Disponibilite,
  type LigneACommander,
  type Mouvement,
  type NomenclatureCbn,
  type PropositionDAchat,
  type PropositionDeFabrication,
} from "@/lib/erp/gpao";

export const PLAFOND = 300;

/** Lit des documents complets, `parallele` à la fois ; un document illisible est sauté. */
async function lireTous(doctype: string, noms: readonly string[], parallele = 6): Promise<DocumentFrappe[]> {
  const resultat: DocumentFrappe[] = [];
  let i = 0;
  const ouvrier = async () => {
    while (i < noms.length) {
      const nom = noms[i++];
      try {
        resultat.push(await lireDocument(doctype, nom));
      } catch {
        // Supprimé entre la liste et la lecture, ou fermé à cette personne.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallele, noms.length) }, ouvrier));
  return resultat;
}

/**
 * Les commandes clients et leurs lignes, lues PAR TRANCHES (21/10/2026).
 *
 * Le calcul des besoins lisait chaque commande une à une : sur l'espace de
 * démonstration, trois cents lectures, une vingtaine de secondes de squelette
 * à l'écran. Ici, l'en-tête des commandes et leurs lignes viennent par
 * paquets de cent ; le résultat a la forme d'une commande lue (`items`), que
 * `lignesACommander` sait déjà lire.
 */
async function commandesAvecLignes(noms: readonly string[]): Promise<DocumentFrappe[]> {
  const TRANCHE = 100;
  const commandes: DocumentFrappe[] = [];
  for (let i = 0; i < noms.length; i += TRANCHE) {
    const paquet = noms.slice(i, i + TRANCHE);
    const [entetes, lignes] = await Promise.all([
      listerDocuments("Sales Order", {
        champs: ["customer", "customer_name", "delivery_date"],
        filtres: { name: ["in", paquet] },
        limite: paquet.length,
      }),
      lignesEnfants(
        "Sales Order Item",
        "Sales Order",
        { parent: ["in", paquet] },
        ["idx", "item_code", "qty", "delivered_qty", "conversion_factor", "delivery_date"],
        20_000,
      ),
    ]);
    const parCommande = new Map<string, DocumentFrappe[]>();
    for (const l of lignes) {
      const parent = String(l.parent);
      parCommande.set(parent, [...(parCommande.get(parent) ?? []), l]);
    }
    for (const e of entetes) {
      const items = (parCommande.get(e.name) ?? []).sort((a, b) => Number(a.idx) - Number(b.idx));
      commandes.push({ ...e, items });
    }
  }
  return commandes;
}

// ════════════════════════════════════════════════════════════════════════════
// LE PILOTAGE
// ════════════════════════════════════════════════════════════════════════════

export interface DonneesAtelier {
  ordres: DocumentFrappe[];
  postes: DocumentFrappe[];
  /** Le client de chaque commande citée par un ordre. */
  clients: Map<string, string>;
  /** Les opérations « réglage » de chaque nomenclature citée (`fixed_time`). */
  reglages: Map<string, Set<string>>;
  tronque: boolean;
  /** Les champs maison sont posés : carnet de maintenance et plan 3D lisibles. */
  maison: boolean;
  /** Heures pointées par poste et par jour, depuis le plus ancien entretien suivi en heures. */
  marche: MarcheDesPostes;
}

export type { MarcheDesPostes } from "@/lib/erp/marche";
export { heuresDepuisMarche as heuresDepuis } from "@/lib/erp/marche";

/**
 * Les heures pointées sur les postes depuis `depuis`, d'après les fiches de
 * travail — le compteur de marche de la maintenance.
 *
 * ⚠️  Le temps d'une fiche est rangé au jour de la fiche (`posting_date`),
 *     pas au jour de chaque pointage : une fiche de trois jours compte tout le
 *     premier. Assez juste pour un graissage toutes les 100 h.
 */
export async function marcheDesPostes(depuis: string): Promise<MarcheDesPostes> {
  const fiches = await listerDocuments("Job Card", {
    champs: ["workstation", "posting_date", "total_time_in_mins"],
    filtres: { docstatus: ["<", 2], posting_date: [">=", depuis], total_time_in_mins: [">", 0] },
    limite: 5000,
  }).catch(() => [] as DocumentFrappe[]);
  const resultat: MarcheDesPostes = new Map();
  for (const f of fiches) {
    const poste = String(f.workstation ?? "");
    if (!poste) continue;
    const l = resultat.get(poste) ?? [];
    l.push({ jour: String(f.posting_date ?? "").slice(0, 10), heures: (Number(f.total_time_in_mins) || 0) / 60 });
    resultat.set(poste, l);
  }
  return resultat;
}

/** Le plus ancien « dernière fois » des tâches suivies en heures : de là se compte la marche. */
export function departDeLaMarche(postes: readonly DocumentFrappe[], aujourdhui: string): string {
  let depart = aujourdhui;
  for (const p of postes) {
    for (const t of lireCarnet(p[CHAMP_MAINTENANCE]).taches) {
      if (t.heures && t.derniereFois && t.derniereFois < depart) depart = t.derniereFois;
    }
  }
  return depart;
}

export async function chargerAtelier(): Promise<DonneesAtelier> {
  // Les champs de sous-traitance ne se demandent qu'au site qui les porte.
  const maison = await champsMaisonPrets("erp");
  const [noms, postes] = await Promise.all([
    listerDocuments("Work Order", {
      champs: ["status"],
      filtres: { docstatus: ["<", 2], status: ["in", ["Draft", "Not Started", "In Process"]] },
      ordre: "planned_start_date asc, name asc",
      limite: PLAFOND + 1,
    }),
    listerDocuments("Workstation", {
      champs: [
        "production_capacity",
        "hour_rate",
        "status",
        "total_working_hours",
        "workstation_type",
        ...(maison ? [CHAMP_SOUS_TRAITANCE, CHAMP_DELAI, CHAMP_MAINTENANCE, CHAMP_PLAN] : []),
      ],
      ordre: "name asc",
      limite: 500,
    }),
  ]);
  const ordres = await lireTous("Work Order", noms.slice(0, PLAFOND).map((n) => n.name));
  // Le réglage se lit sur la NOMENCLATURE : l'ordre ne garde pas `fixed_time`.
  const reglages = new Map<string, Set<string>>();
  for (const bom of await lireTous("BOM", [...new Set(ordres.map((o) => String(o.bom_no ?? "")).filter(Boolean))])) {
    reglages.set(bom.name, operationsDeReglage(bom));
  }
  const commandes = [...new Set(ordres.map((o) => String(o.sales_order ?? "")).filter(Boolean))];
  const clients = new Map<string, string>();
  if (commandes.length > 0) {
    try {
      for (const c of await listerDocuments("Sales Order", {
        champs: ["customer", "customer_name"],
        filtres: { name: ["in", commandes] },
        limite: commandes.length,
      })) {
        clients.set(c.name, String(c.customer_name || c.customer || ""));
      }
    } catch {
      // Un salarié de l'atelier ne lit pas forcément les commandes : on n'affiche pas le client.
    }
  }
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const depart = departDeLaMarche(postes, aujourdhui);
  const marche = depart < aujourdhui ? await marcheDesPostes(depart) : new Map();
  return { ordres, postes, clients, reglages, tronque: noms.length > PLAFOND, maison, marche };
}

// ════════════════════════════════════════════════════════════════════════════
// L'ATELIER EN DIRECT : qui travaille sur quoi, maintenant
// ════════════════════════════════════════════════════════════════════════════

export interface TravailEnCours {
  fiche: string;
  poste: string;
  operation: string;
  ordre: string;
  piece: string;
  quantite: number;
  faites: number;
  /** Les personnes pointées en ce moment, et depuis quand (heure murale de Frappe). */
  pointes: { employe: string; depuis: string }[];
}

/**
 * Les fiches de travail en cours, avec les pointages OUVERTS (ligne de temps
 * sans fin) — exactement ce que la borne écrit (`lib/pointage/fiches.ts`).
 */
export async function travailEnCours(): Promise<TravailEnCours[]> {
  const fiches = await listerDocuments("Job Card", {
    champs: ["status"],
    filtres: { docstatus: 0, status: ["in", ["Work In Progress", "On Hold", "Open"]] },
    ordre: "modified desc",
    limite: 60,
  });
  const docs = await lireTous("Job Card", fiches.map((f) => f.name));
  const employes = new Set<string>();
  const resultat = docs.map((d) => {
    const logs = (Array.isArray(d.time_logs) ? d.time_logs : []) as Record<string, unknown>[];
    const pointes = logs
      .filter((l) => l.from_time && !l.to_time)
      .map((l) => ({ employe: String(l.employee ?? ""), depuis: String(l.from_time ?? "") }));
    for (const p of pointes) if (p.employe) employes.add(p.employe);
    return {
      fiche: d.name,
      poste: String(d.workstation ?? ""),
      operation: String(d.operation ?? ""),
      ordre: String(d.work_order ?? ""),
      piece: String(d.item_name || d.production_item || ""),
      quantite: Number(d.for_quantity) || 0,
      faites: Number(d.total_completed_qty) || 0,
      pointes,
    };
  });
  // Le nom des personnes, si on a le droit de le lire ; sinon leur matricule.
  if (employes.size > 0) {
    try {
      const noms = new Map(
        (await listerDocuments("Employee", { champs: ["employee_name"], filtres: { name: ["in", [...employes]] }, limite: employes.size })).map(
          (e) => [e.name, String(e.employee_name || e.name)],
        ),
      );
      for (const r of resultat) for (const p of r.pointes) p.employe = noms.get(p.employe) ?? p.employe;
    } catch {
      // Un opérateur ne lit pas forcément la fiche des salariés.
    }
  }
  return resultat;
}

// ════════════════════════════════════════════════════════════════════════════
// LA MAINTENANCE ET LE PLAN : ce qui s'écrit sur le poste
// ════════════════════════════════════════════════════════════════════════════

/**
 * Change le carnet d'un poste, relu JUSTE avant : deux personnes qui notent
 * chacune un graissage ne s'effacent pas l'une l'autre (la fenêtre restante
 * est celle d'un aller-retour).
 *
 * `statut` : l'état du poste chez ERPNext, posé dans le MÊME enregistrement —
 * une panne déclarée doit arrêter la machine pour le planning aussi.
 */
export async function changerCarnet(
  poste: string,
  changer: (c: CarnetDeMaintenance) => CarnetDeMaintenance,
  statut?: "Production" | "Problem" | "Maintenance" | "Off",
): Promise<CarnetDeMaintenance> {
  const doc = await lireDocument("Workstation", poste);
  const carnet = changer(lireCarnet(doc[CHAMP_MAINTENANCE]));
  await mettreAJourDocument("Workstation", poste, {
    [CHAMP_MAINTENANCE]: ecrireCarnet(carnet),
    ...(statut ? { status: statut } : {}),
  });
  return carnet;
}

// ════════════════════════════════════════════════════════════════════════════
// LE PLAN DE L'ATELIER EN 3D (migration 086, `/api/erp/atelier-plan`)
// ════════════════════════════════════════════════════════════════════════════

/** Le plan enregistré de l'entreprise, ou `plan: null` (version 0) s'il n'y en a pas encore. */
export async function chargerPlanAtelier(): Promise<{ plan: PlanDAtelier | null; version: number }> {
  const r = await fetch("/api/erp/atelier-plan", { credentials: "include", cache: "no-store" });
  const corps = (await r.json().catch(() => null)) as { plan?: unknown; version?: number; message?: string } | null;
  if (!r.ok) throw new FrappeError(corps?.message ?? "Le plan de l'atelier n'a pas pu être lu.", r.status);
  return { plan: lirePlanDAtelier(corps?.plan), version: Number(corps?.version) || 0 };
}

/**
 * Enregistre le plan. `conflit` : quelqu'un l'a enregistré depuis la lecture —
 * rien n'est écrasé, l'écran recharge.
 */
export async function enregistrerPlanAtelier(plan: PlanDAtelier, version: number): Promise<{ version: number } | { conflit: true }> {
  const r = await fetch("/api/erp/atelier-plan", {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan, version }),
  });
  const corps = (await r.json().catch(() => null)) as { version?: number; message?: string } | null;
  if (r.status === 409) return { conflit: true };
  if (!r.ok) throw new FrappeError(corps?.message ?? "Le plan n'a pas pu être enregistré.", r.status);
  return { version: Number(corps?.version) || version + 1 };
}

/** Pose les deux dates d'un ordre déplacé (`gpao.datesDeplacees`). */
export async function deplacerOrdre(
  nom: string,
  dates: { planned_start_date: string; planned_end_date: string },
): Promise<void> {
  await mettreAJourDocument("Work Order", nom, dates);
}

// ════════════════════════════════════════════════════════════════════════════
// LE CALCUL DES BESOINS
// ════════════════════════════════════════════════════════════════════════════

export interface DonneesCbn {
  commandes: LigneACommander[];
  articles: Map<string, ArticleCbn>;
  nomenclatures: Map<string, NomenclatureCbn>;
  /** `null` : le stock n'a pas pu être lu — le calcul se fait sans stock, et le dit. */
  disponibilites: Map<string, Disponibilite> | null;
  tronque: boolean;
}

const CHAMPS_ARTICLE = [
  "item_name",
  "default_bom",
  "is_stock_item",
  "lead_time_days",
  "safety_stock",
  "min_order_qty",
  "stock_uom",
  "valuation_rate",
  "last_purchase_rate",
];

/**
 * Le fournisseur habituel d'un article : celui de sa fiche (champ maison),
 * sinon celui de ses valeurs par défaut, sinon le premier de ses fournisseurs.
 * Deux tables enfants — d'où la lecture de la fiche, pour les seuls articles
 * ACHETÉS.
 */
export function fournisseurDe(doc: DocumentFrappe): string {
  if (doc[CHAMP_FOURNISSEUR]) return String(doc[CHAMP_FOURNISSEUR]);
  const defauts = Array.isArray(doc.item_defaults) ? (doc.item_defaults as Record<string, unknown>[]) : [];
  const d = defauts.find((l) => l.default_supplier);
  if (d) return String(d.default_supplier);
  const liste = Array.isArray(doc.supplier_items) ? (doc.supplier_items as Record<string, unknown>[]) : [];
  return liste[0]?.supplier ? String(liste[0].supplier) : "";
}

export async function chargerBesoins(): Promise<DonneesCbn> {
  const enCours = await listerDocuments("Sales Order", {
    champs: ["status"],
    filtres: { docstatus: 1, status: ["in", ["To Deliver and Bill", "To Deliver"]] },
    ordre: "delivery_date asc, name asc",
    limite: PLAFOND + 1,
  });
  const commandes = (await commandesAvecLignes(enCours.slice(0, PLAFOND).map((c) => c.name))).flatMap(lignesACommander);

  // Les articles, puis les nomenclatures, puis les composants — jusqu'à ce que
  // plus rien de neuf n'apparaisse.
  const articles = new Map<string, ArticleCbn>();
  const nomenclatures = new Map<string, NomenclatureCbn>();
  let aLire = [...new Set(commandes.map((c) => c.article).filter(Boolean))];
  for (let tour = 0; tour < 12 && aLire.length > 0; tour += 1) {
    const lus = await listerDocuments("Item", { champs: CHAMPS_ARTICLE, filtres: { name: ["in", aLire] }, limite: aLire.length });
    for (const a of lus) {
      articles.set(a.name, {
        code: a.name,
        designation: String(a.item_name ?? a.name),
        nomenclature: String(a.default_bom ?? ""),
        stocke: Number(a.is_stock_item) === 1,
        delaiAchatJours: Number(a.lead_time_days) || 0,
        stockSecurite: Number(a.safety_stock) || 0,
        minimumCommande: Number(a.min_order_qty) || 0,
        fournisseur: "",
        prixAchat: Number(a.last_purchase_rate) || Number(a.valuation_rate) || 0,
        unite: String(a.stock_uom ?? ""),
      });
    }
    const boms = lus.map((a) => String(a.default_bom ?? "")).filter((b) => b && !nomenclatures.has(b));
    for (const doc of await lireTous("BOM", boms)) nomenclatures.set(doc.name, nomenclatureDepuisDocument(doc));
    aLire = [...new Set(boms.flatMap((b) => nomenclatures.get(b)?.composants.map((c) => c.article) ?? []))].filter(
      (code) => code && !articles.has(code),
    );
  }

  // Le fournisseur des articles qui s'achètent.
  const achetes = [...articles.values()].filter((a) => !a.nomenclature && a.stocke).map((a) => a.code);
  for (const doc of await lireTous("Item", achetes)) {
    const a = articles.get(doc.name);
    if (a) a.fournisseur = fournisseurDe(doc);
  }

  let disponibilites: Map<string, Disponibilite> | null = null;
  const codes = [...articles.keys()];
  if (codes.length > 0) {
    try {
      const bins = await listerDocuments("Bin", {
        champs: ["item_code", "actual_qty", "ordered_qty", "planned_qty", "reserved_qty_for_production"],
        filtres: { item_code: ["in", codes] },
        limite: 5000,
      });
      disponibilites = disponibilitesDepuisBins(bins);
      // Les ordres en BROUILLON ne comptent pas chez ERPNext (`planned_qty`
      // ne suit que les ordres lancés, mesuré) : sans eux, le calcul
      // reproposerait ce qui vient d'être créé.
      const brouillons = await listerDocuments("Work Order", {
        champs: ["production_item", "qty"],
        filtres: { docstatus: 0, production_item: ["in", codes] },
        limite: 1000,
      });
      for (const b of brouillons) {
        const code = String(b.production_item);
        const d = disponibilites.get(code) ?? { enStock: 0, commande: 0, enFabrication: 0, promisALaProduction: 0 };
        d.enFabrication += Number(b.qty) || 0;
        disponibilites.set(code, d);
      }
    } catch {
      disponibilites = null;
    }
  } else {
    disponibilites = new Map();
  }
  return { commandes, articles, nomenclatures, disponibilites, tronque: enCours.length > PLAFOND };
}

export { entrepotsParDefaut } from "@/lib/erp/api";

/**
 * Lance une proposition : l'ordre est créé (préparé par ERPNext, comme depuis
 * le formulaire) PUIS validé.
 *
 * ⚠️  Validé, pas laissé en brouillon : un brouillon ne compte pas dans le
 *     stock prévisionnel d'ERPNext — ni la commande ne le voit « en
 *     fabrication », ni la matière « promise ». Si la validation échoue, le
 *     brouillon reste, et c'est dit.
 */
export async function lancerProposition(
  p: PropositionDeFabrication,
  entrepots: { matiere: string; produits: string },
): Promise<{ ordre: string; lance: boolean; motif?: string }> {
  if (!entrepots.matiere || !entrepots.produits) {
    throw new FrappeError("Aucun entrepôt de matière ou de produits finis n'a été trouvé : créez-les dans Entrepôts.", 400);
  }
  const cree = await creerDocument("Work Order", saisieDeLancement(p, entrepots));
  try {
    await soumettreDocument("Work Order", cree.name);
    return { ordre: cree.name, lance: true };
  } catch (e) {
    return { ordre: cree.name, lance: false, motif: e instanceof Error ? e.message : String(e) };
  }
}

/** Une commande fournisseur EN BROUILLON : prix et conditions se relisent avant de l'envoyer. */
export async function creerCommandeFournisseur(
  fournisseur: string,
  achats: readonly PropositionDAchat[],
  entrepot: string,
  aujourdhui: string,
): Promise<string> {
  return (await creerDocument("Purchase Order", commandeFournisseurAEnregistrer(fournisseur, achats, entrepot, aujourdhui))).name;
}

// ════════════════════════════════════════════════════════════════════════════
// LES COÛTS D'UN ORDRE
// ════════════════════════════════════════════════════════════════════════════

export async function donneesDeCout(ordre: DocumentFrappe): Promise<{
  declarations: DocumentFrappe[];
  nomenclature: DocumentFrappe | null;
}> {
  const [declarations, nomenclature] = await Promise.all([
    listerDocuments("Stock Entry", {
      champs: ["docstatus", "total_outgoing_value", "total_incoming_value", "posting_date"],
      filtres: { work_order: ordre.name, purpose: "Manufacture", docstatus: 1 },
      limite: 100,
    }).catch(() => [] as DocumentFrappe[]),
    ordre.bom_no ? lireDocument("BOM", String(ordre.bom_no)).catch(() => null) : Promise.resolve(null),
  ]);
  return { declarations, nomenclature };
}

// ════════════════════════════════════════════════════════════════════════════
// LA TRAÇABILITÉ
// ════════════════════════════════════════════════════════════════════════════

export interface Piece {
  type: string;
  nom: string;
  date: string;
  /** Le client, le fournisseur, ou l'ordre de fabrication. */
  tiers: string;
  ordre: string;
  fabrication: boolean;
}

export interface Trace {
  recherche: string;
  /** « lot » ou « série », selon ce qui a été trouvé. */
  genre: "lot" | "serie" | null;
  article: string;
  mouvements: (Mouvement & { pieceLue: Piece | null })[];
  /** Ce qui a servi à le fabriquer : les lots sortis par la même déclaration. */
  composants: { article: string; lot: string; serie: string; quantite: number }[];
  /** Ce qu'il a servi à fabriquer. */
  produits: { article: string; lot: string; serie: string; quantite: number }[];
}

async function bundlesOu(champ: "batch_no" | "serial_no", valeur: string): Promise<DocumentFrappe[]> {
  const noms = await listerDocuments("Serial and Batch Bundle", {
    champs: ["docstatus"],
    filtres: [
      ["Serial and Batch Entry", champ, "=", valeur],
      ["Serial and Batch Bundle", "docstatus", "=", 1],
      ["Serial and Batch Bundle", "is_cancelled", "=", 0],
    ],
    // Qualifiés : le filtre sur la table enfant fait une JOINTURE, et
    // « creation » seul y est ambigu (mesuré).
    ordre: "`tabSerial and Batch Bundle`.posting_datetime asc, `tabSerial and Batch Bundle`.creation asc",
    limite: 200,
  });
  return lireTous("Serial and Batch Bundle", [...new Set(noms.map((n) => n.name))]);
}

async function lirePiece(type: string, nom: string): Promise<Piece | null> {
  const champs: Record<string, string[]> = {
    "Stock Entry": ["posting_date", "purpose", "work_order"],
    "Purchase Receipt": ["posting_date", "supplier_name"],
    "Purchase Invoice": ["posting_date", "supplier_name"],
    "Delivery Note": ["posting_date", "customer_name"],
    "Sales Invoice": ["posting_date", "customer_name"],
  };
  if (!champs[type]) return null;
  try {
    const [d] = await listerDocuments(type, { champs: champs[type], filtres: { name: nom }, limite: 1 });
    if (!d) return null;
    return {
      type,
      nom,
      date: String(d.posting_date ?? ""),
      tiers: String(d.customer_name ?? d.supplier_name ?? ""),
      ordre: String(d.work_order ?? ""),
      fabrication: d.purpose === "Manufacture",
    };
  } catch {
    return null;
  }
}

/**
 * Tout ce qu'on sait d'un lot ou d'un numéro de série : d'où il vient, où il
 * est allé, ce qui a servi à le faire, ce qu'il a servi à faire.
 *
 * Un seul pas dans chaque sens ; l'écran fait les suivants, un lot cliqué à la
 * fois — c'est ce qu'on fait devant une réclamation, et ça ne lit jamais tout
 * le stock.
 */
export async function tracer(recherche: string): Promise<Trace> {
  const valeur = recherche.trim();
  let genre: Trace["genre"] = null;
  let bundles = await bundlesOu("batch_no", valeur);
  if (bundles.length > 0) genre = "lot";
  else {
    bundles = await bundlesOu("serial_no", valeur);
    if (bundles.length > 0) genre = "serie";
  }
  const mouvements = await Promise.all(
    bundles.map(async (b) => {
      const m = mouvementDepuisBundle(b);
      return { ...m, lots: m.lots.filter((l) => (genre === "lot" ? l.lot === valeur : l.serie === valeur)), pieceLue: await lirePiece(m.piece, m.numero) };
    }),
  );
  const composants: Trace["composants"] = [];
  const produits: Trace["produits"] = [];
  for (const m of mouvements) {
    if (!m.pieceLue?.fabrication) continue;
    // Les AUTRES bundles de la même déclaration : la matière sortie si le lot
    // est entré (il a été fabriqué), les pièces entrées s'il est sorti.
    const freres = await listerDocuments("Serial and Batch Bundle", {
      champs: ["docstatus"],
      filtres: { voucher_type: "Stock Entry", voucher_no: m.numero, docstatus: 1, is_cancelled: 0 },
      limite: 100,
    }).catch(() => [] as DocumentFrappe[]);
    for (const doc of await lireTous("Serial and Batch Bundle", freres.map((f) => f.name).filter((n) => n !== m.nom))) {
      const f = mouvementDepuisBundle(doc);
      const cible = m.entree && !f.entree ? composants : !m.entree && f.entree ? produits : null;
      if (!cible) continue;
      for (const l of f.lots) cible.push({ article: f.article, ...l });
    }
  }
  return { recherche: valeur, genre, article: mouvements[0]?.article ?? "", mouvements, composants, produits };
}

/** Les lots entrés et sortis par les déclarations d'un ordre. */
export async function lotsDeLOrdre(ordre: string): Promise<{ produits: Mouvement[]; consommes: Mouvement[] }> {
  const declarations = await listerDocuments("Stock Entry", {
    champs: ["docstatus"],
    filtres: { work_order: ordre, purpose: "Manufacture", docstatus: 1 },
    limite: 50,
  });
  if (declarations.length === 0) return { produits: [], consommes: [] };
  const noms = await listerDocuments("Serial and Batch Bundle", {
    champs: ["docstatus"],
    filtres: { voucher_type: "Stock Entry", voucher_no: ["in", declarations.map((d) => d.name)], docstatus: 1, is_cancelled: 0 },
    limite: 200,
  });
  const mouvements = (await lireTous("Serial and Batch Bundle", noms.map((n) => n.name))).map(mouvementDepuisBundle);
  return { produits: mouvements.filter((m) => m.entree), consommes: mouvements.filter((m) => !m.entree) };
}

// ════════════════════════════════════════════════════════════════════════════
// LE CONTRÔLE QUALITÉ
// ════════════════════════════════════════════════════════════════════════════

export interface SaisieDeControle {
  accepte: boolean;
  echantillon: number;
  remarques: string;
}

/**
 * Enregistre un contrôle sur une fiche de travail, et le valide.
 *
 * Mesuré : un contrôle « en cours de fabrication » rattaché à une fiche de
 * travail se valide sans modèle de contrôle (`manual_inspection`), et ERPNext
 * le recopie sur la fiche (`quality_inspection`). Il exige le rôle
 * « Quality Manager » — posé avec le rôle d'atelier (`ROLES_IMPLIQUES`).
 */
export async function controlerLaFiche(fiche: DocumentFrappe, saisie: SaisieDeControle): Promise<string> {
  if (!(saisie.echantillon > 0)) throw new FrappeError("Indiquez combien de pièces ont été contrôlées.", 400);
  if (!saisie.accepte && !saisie.remarques.trim()) {
    throw new FrappeError("Dites ce qui ne va pas : un refus sans motif ne sert à personne.", 400);
  }
  const cree = await creerDocument("Quality Inspection", {
    inspection_type: "In Process",
    reference_type: "Job Card",
    reference_name: fiche.name,
    item_code: String(fiche.production_item ?? ""),
    sample_size: saisie.echantillon,
    status: saisie.accepte ? "Accepted" : "Rejected",
    manual_inspection: 1,
    // Obligatoire, et JAMAIS rempli par l'API : sa valeur par défaut « user »
    // est prise au pied de la lettre (mesuré). C'est la personne qui contrôle.
    inspected_by: await utilisateurConnecte(),
    remarks: saisie.remarques.trim(),
  });
  await soumettreDocument("Quality Inspection", cree.name);
  return cree.name;
}

export async function controlesDe(reference: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Quality Inspection", {
    champs: ["status", "report_date", "sample_size", "remarks", "inspected_by", "docstatus"],
    filtres: { reference_name: reference, docstatus: ["<", 2] },
    triPar: "creation",
    sens: "desc",
    limite: 20,
  });
}

// ════════════════════════════════════════════════════════════════════════════
// LES COMMANDES CLIENTS ET LEUR FABRICATION (fiche d'une commande, CRM)
// ════════════════════════════════════════════════════════════════════════════

export async function ordresDesCommandes(commandes: readonly string[]): Promise<DocumentFrappe[]> {
  if (commandes.length === 0) return [];
  return listerDocuments("Work Order", {
    champs: ["sales_order", "sales_order_item", "production_item", "item_name", "qty", "produced_qty", "process_loss_qty", "status", "planned_start_date", "expected_delivery_date", "docstatus"],
    filtres: { sales_order: ["in", [...commandes]], docstatus: ["<", 2] },
    ordre: "planned_start_date asc, name asc",
    limite: 500,
  });
}

/**
 * Le client ERPNext d'une entreprise du CRM.
 *
 * Frappe CRM crée le client au NOM de l'entreprise quand une affaire est
 * gagnée (mesuré le 12/10/2026, voir les essais de la fiche CRM) : on le
 * retrouve par ce nom — affiché, puis identifiant.
 */
export async function clientDeLEntreprise(entreprise: string): Promise<string | null> {
  if (!entreprise) return null;
  for (const filtres of [{ customer_name: entreprise }, { name: entreprise }]) {
    const [c] = await listerDocuments("Customer", { champs: ["name"], filtres, limite: 1 });
    if (c) return c.name;
  }
  return null;
}

export async function commandesDuClient(client: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Sales Order", {
    champs: ["transaction_date", "delivery_date", "status", "grand_total", "per_delivered", "docstatus"],
    filtres: { customer: client, docstatus: ["<", 2] },
    triPar: "transaction_date",
    sens: "desc",
    limite: 20,
  });
}

/** Les articles d'une liste qui se FABRIQUENT : ceux qui ont une nomenclature par défaut. */
export async function nomenclaturesParDefaut(articles: readonly string[]): Promise<Map<string, string>> {
  if (articles.length === 0) return new Map();
  const lus = await listerDocuments("Item", {
    champs: ["default_bom"],
    filtres: { name: ["in", [...new Set(articles)]], default_bom: ["is", "set"] },
    limite: articles.length,
  });
  return new Map(lus.map((a) => [a.name, String(a.default_bom)]));
}

// ════════════════════════════════════════════════════════════════════════════
// LA SOUS-TRAITANCE
// ════════════════════════════════════════════════════════════════════════════

/** Le poste d'une fiche, s'il est sous-traité : son délai. `null` sinon, ou si le site n'a pas les champs. */
export async function sousTraitanceDuPoste(poste: string): Promise<{ delaiJours: number } | null> {
  if (!poste || !(await champsMaisonPrets("erp"))) return null;
  const [p] = await listerDocuments("Workstation", { champs: [CHAMP_SOUS_TRAITANCE, CHAMP_DELAI], filtres: { name: poste }, limite: 1 });
  if (!p || Number(p[CHAMP_SOUS_TRAITANCE]) !== 1) return null;
  return { delaiJours: Math.max(1, Number(p[CHAMP_DELAI]) || 5) };
}

/**
 * L'article « prestation » d'une opération sous-traitée : créé à la première
 * commande, non stocké. C'est lui que la commande fournisseur porte — et que
 * la facture du sous-traitant reprendra.
 */
async function prestationDeSousTraitance(operation: string): Promise<string> {
  const code = `Sous-traitance ${operation}`.slice(0, 140);
  const [deja] = await listerDocuments("Item", { champs: ["name"], filtres: { name: code }, limite: 1 });
  if (deja) return deja.name;
  return (
    await creerDocument("Item", {
      item_code: code,
      item_name: code,
      item_group: "All Item Groups",
      stock_uom: "Unit",
      is_stock_item: 0,
      is_purchase_item: 1,
      is_sales_item: 0,
    })
  ).name;
}

/** La référence de la fiche dans la commande : c'est par elle qu'on retrouve la commande depuis la fiche. */
export function referenceDeSousTraitance(fiche: DocumentFrappe): string {
  return `${String(fiche.operation ?? "")} — fiche ${fiche.name} · ordre ${String(fiche.work_order ?? "")} · ${String(fiche.item_name || fiche.production_item || "")}`;
}

/**
 * Prépare la commande au sous-traitant, EN BROUILLON : le prix et les
 * conditions se relisent avant de l'envoyer. Les pièces à envoyer : ce qui
 * reste à faire sur la fiche.
 */
export async function commanderAuSousTraitant(
  fiche: DocumentFrappe,
  fournisseur: string,
  delaiJours: number,
  aujourdhui: string,
): Promise<string> {
  if (!fournisseur) throw new FrappeError("Choisissez le sous-traitant.", 400);
  const reste = Math.max(0, (Number(fiche.for_quantity) || 0) - (Number(fiche.total_completed_qty) || 0));
  if (!(reste > 0)) throw new FrappeError("Toutes les pièces de cette fiche sont déjà faites.", 400);
  const article = await prestationDeSousTraitance(String(fiche.operation ?? "Opération"));
  const retour = ajouterJours(aujourdhui, Math.ceil((delaiJours * 7) / 5));
  return (
    await creerDocument("Purchase Order", {
      supplier: fournisseur,
      transaction_date: aujourdhui,
      schedule_date: retour,
      items: [{ item_code: article, qty: reste, schedule_date: retour, description: referenceDeSousTraitance(fiche) }],
    })
  ).name;
}

/** Les commandes passées au sous-traitant pour cette fiche — annulées exclues. */
export async function commandesDeSousTraitance(fiche: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Purchase Order", {
    champs: ["supplier", "supplier_name", "status", "schedule_date", "grand_total", "docstatus"],
    filtres: [
      ["Purchase Order Item", "description", "like", `%fiche ${fiche} %`],
      ["Purchase Order", "docstatus", "<", 2],
    ],
    limite: 20,
  });
}

/** Les fiches de travail TERMINÉES d'une nomenclature : le temps réellement passé sur sa gamme. */
export async function fichesTermineesDe(nomenclature: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Job Card", {
    champs: ["operation", "total_time_in_mins", "total_completed_qty", "docstatus", "work_order"],
    filtres: { bom_no: nomenclature, docstatus: 1 },
    ordre: "modified desc",
    limite: 500,
  });
}

// ════════════════════════════════════════════════════════════════════════════
// LE RENDEMENT DES MACHINES (26/10/2026, `lib/erp/aleas.ts`)
// ════════════════════════════════════════════════════════════════════════════

/**
 * Tout ce que le calcul du TRS demande, sur les `jours` derniers jours :
 * les lignes de temps des fiches de travail (ERPNext, avec les droits de la
 * personne), les fiches qui les portent (machine, temps prévu), et ce qui ne
 * vit que chez nous — les arrêts déclarés à la borne et les rebuts.
 *
 * ⚠️  Frappe date en heure MURALE de Paris (`horloge.ts`) : la limite lui est
 *     écrite dans son format, et ses heures relues avec `instantFrappe`.
 */
export async function lireRendement(jours: number): Promise<{
  temps: TempsPointe[];
  aleas: Alea[];
  fiches: FicheDeTravail[];
  rebutsParFiche: Map<string, number>;
  debut: number;
  fin: number;
  tronque: boolean;
}> {
  const reponse = await fetch(`/api/erp/rendement?jours=${jours}`, { credentials: "include", cache: "no-store" });
  const corps = (await reponse.json().catch(() => null)) as
    | { depuis?: string; aleas?: { id: string; poste: string; fiche: string; cause: string; debut: string; fin: string | null; par: string }[]; rebuts?: Record<string, number>; error?: string }
    | null;
  if (!reponse.ok || !corps?.depuis) throw new FrappeError(corps?.error ?? "Les arrêts des machines n'ont pas pu être lus.", reponse.status);

  const debut = Date.parse(corps.depuis);
  const fin = Date.now();
  const limite = horodatageFrappe(new Date(debut));
  const LIMITE = 5000;
  const champs = ["employee", "from_time", "to_time", "completed_qty"];
  const [fermees, ouvertes] = await Promise.all([
    lignesEnfants("Job Card Time Log", "Job Card", { to_time: [">=", limite] }, champs, LIMITE),
    lignesEnfants("Job Card Time Log", "Job Card", { to_time: ["is", "not set"] }, champs, LIMITE),
  ]);
  const lignes = [...fermees, ...ouvertes];

  const nomsDeFiches = [...new Set([...lignes.map((l) => String(l.parent ?? "")), ...(corps.aleas ?? []).map((a) => a.fiche)].filter(Boolean))];
  const fiches: DocumentFrappe[] = [];
  for (let i = 0; i < nomsDeFiches.length; i += 100) {
    const tranche = nomsDeFiches.slice(i, i + 100);
    fiches.push(
      ...(await listerDocuments("Job Card", {
        champs: ["workstation", "for_quantity", "time_required", "docstatus"],
        filtres: { name: ["in", tranche] },
        limite: tranche.length,
      })),
    );
  }
  const posteDe = new Map(fiches.map((f) => [f.name, String(f.workstation ?? "")]));

  const temps: TempsPointe[] = [];
  for (const l of lignes) {
    const fiche = String(l.parent ?? "");
    const poste = posteDe.get(fiche);
    const d = instantFrappe(String(l.from_time ?? ""));
    if (!poste || Number.isNaN(d)) continue;
    const f = l.to_time ? instantFrappe(String(l.to_time)) : null;
    temps.push({ poste, fiche, debut: d, fin: f !== null && Number.isNaN(f) ? null : f, bonnes: Number(l.completed_qty) || 0 });
  }

  return {
    temps,
    aleas: (corps.aleas ?? []).map((a) => ({ ...a, debut: Date.parse(a.debut), fin: a.fin ? Date.parse(a.fin) : null })),
    fiches: fiches.map((f) => ({ nom: f.name, poste: String(f.workstation ?? ""), minutesParPiece: minutesParPieceDe(f) })),
    rebutsParFiche: new Map(Object.entries(corps.rebuts ?? {})),
    debut,
    fin,
    tronque: fermees.length >= LIMITE || ouvertes.length >= LIMITE,
  };
}
