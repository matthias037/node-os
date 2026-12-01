"use client";

/**
 * Les dossiers de carrosserie, côté ERPNext (17/10/2026).
 *
 * Même chemin que tout l'ERP (`lib/erp/api.ts`) : depuis le navigateur, avec
 * l'identité de la personne — ses droits ERPNext s'appliquent tels quels. Un
 * dossier est un `Project` (« Projects User » pour l'écrire ; tout membre en a
 * un dès le Starter, qui ouvre l'ERP et le planning ensemble) ; les taux sont
 * sur la fiche de la société (seul le Dirigeant l'écrit).
 *
 * Les calculs sont dans `lib/erp/carrosserie.ts`, sans réseau.
 */

import { CHAMP_DOSSIER_AUTO, CHAMP_ETAPE, CHAMP_IMMATRICULATION, CHAMP_TAUX } from "@/config/erp-champs";
import { champsMaisonPrets } from "@/lib/erp/champs-maison";
import {
  chargerLignesTaxe,
  convertirDocument,
  creerDocument,
  lireDocument,
  listerDocuments,
  mettreAJourDocument,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { creerDocumentDepuisModele } from "@/lib/erp/documents-api";
import {
  ARTICLES_CARROSSERIE,
  chiffrer,
  ecrireDossier,
  ecrireTaux,
  etatDuProjet,
  lignesDuDevis,
  lireDossier,
  lireTaux,
  nomDuDossier,
  repartition,
  type DossierCarrosserie,
  type Taux,
} from "@/lib/erp/carrosserie";
import {
  DOCUMENTS_DE_CARROSSERIE,
  nomDuDocumentDeCarrosserie,
  rendreDocumentDeCarrosserie,
  type DocumentDeCarrosserie,
} from "@/lib/erp/carrosserie-documents";

export const PLAFOND = 500;

export interface DossierLu {
  /** Le nom du projet chez ERPNext (« PROJ-0007 »). */
  nom: string;
  client: string;
  /** Le nom affiché du client, quand ERPNext le rend. */
  nomClient: string;
  dossier: DossierCarrosserie;
  /** Date de modification chez Frappe : un enregistrement vérifie que personne n'est passé entre-temps. */
  modifie: string;
}

export interface Parc {
  dossiers: DossierLu[];
  tronque: boolean;
  /** Les champs maison sont posés : sans eux, rien ne se lit ni ne s'écrit. */
  maison: boolean;
}

function texte(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

function depuisProjet(p: DocumentFrappe): DossierLu {
  return {
    nom: p.name,
    client: texte(p.customer),
    nomClient: texte(p.customer_name) || texte(p.customer),
    dossier: lireDossier(p[CHAMP_DOSSIER_AUTO], texte(p.expected_start_date)),
    modifie: texte(p.modified),
  };
}

const CHAMPS_LUS = ["project_name", "customer", "status", "expected_start_date", "modified", CHAMP_DOSSIER_AUTO, CHAMP_IMMATRICULATION, CHAMP_ETAPE];

/** Tous les dossiers, du plus récemment touché au plus ancien. */
export async function chargerParc(): Promise<Parc> {
  if (!(await champsMaisonPrets("erp"))) return { dossiers: [], tronque: false, maison: false };
  const projets = await listerDocuments("Project", {
    champs: CHAMPS_LUS,
    filtres: { [CHAMP_ETAPE]: ["is", "set"] },
    ordre: "modified desc, name desc",
    limite: PLAFOND,
  });
  // Le nom affiché des clients : une lecture pour tous.
  const clients = [...new Set(projets.map((p) => texte(p.customer)).filter(Boolean))];
  const noms = new Map<string, string>();
  if (clients.length > 0) {
    try {
      for (const c of await listerDocuments("Customer", { champs: ["customer_name"], filtres: { name: ["in", clients] }, limite: clients.length })) {
        noms.set(c.name, texte(c.customer_name));
      }
    } catch {
      // Un salarié qui ne lit pas les clients voit leur code : rien ne casse.
    }
  }
  return {
    dossiers: projets.map((p) => {
      const d = depuisProjet(p);
      return { ...d, nomClient: noms.get(d.client) || d.nomClient };
    }),
    tronque: projets.length >= PLAFOND,
    maison: true,
  };
}

async function societe(): Promise<DocumentFrappe | null> {
  const [c] = await listerDocuments("Company", { champs: ["company_name", "default_currency"], limite: 1 });
  return c ?? null;
}

function champsDuProjet(d: DossierCarrosserie): Record<string, unknown> {
  return {
    [CHAMP_DOSSIER_AUTO]: ecrireDossier(d),
    [CHAMP_IMMATRICULATION]: d.vehicule.immatriculation,
    [CHAMP_ETAPE]: d.etape,
    status: etatDuProjet(d.etape),
    expected_start_date: d.recuLe || undefined,
    expected_end_date: d.restitutionPrevue || undefined,
  };
}

/**
 * Ouvre un dossier. Le nom du projet est unique chez Frappe : un second dossier
 * le même jour pour le même véhicule reçoit « (2) ».
 */
export async function ouvrirDossier(client: string, nomClient: string, d: DossierCarrosserie): Promise<DossierLu> {
  const c = await societe();
  if (!c) throw new FrappeError("Aucune société n'est réglée dans votre ERP.", 400);
  const nom = nomDuDossier(d, nomClient);
  let derniere: unknown = null;
  for (let essai = 1; essai <= 5; essai += 1) {
    try {
      const cree = await creerDocument("Project", {
        project_name: essai === 1 ? nom : `${nom} (${essai})`,
        customer: client,
        company: c.name,
        ...champsDuProjet(d),
      });
      return { ...depuisProjet(cree), nomClient };
    } catch (e) {
      derniere = e;
      // « Duplicate » : le nom est pris, on essaie le suivant. Tout autre refus remonte.
      if (!(e instanceof FrappeError) || !/duplicate|existe déjà|already exists/i.test(e.message)) throw e;
    }
  }
  throw derniere;
}

/**
 * Enregistre le dossier. Si quelqu'un l'a modifié depuis qu'on l'a lu, rien
 * n'est écrasé : `conflit`, et l'écran recharge.
 */
export async function enregistrerDossier(lu: DossierLu, d: DossierCarrosserie, extra: Record<string, unknown> = {}): Promise<DossierLu | { conflit: true }> {
  const actuel = await lireDocument("Project", lu.nom);
  if (lu.modifie && texte(actuel.modified) !== lu.modifie) return { conflit: true };
  const enregistre = await mettreAJourDocument("Project", lu.nom, { ...champsDuProjet(d), ...extra });
  return { ...depuisProjet(enregistre), nomClient: lu.nomClient };
}

// ════════════════════════════════════════════════════════════════════════════
// LES TAUX
// ════════════════════════════════════════════════════════════════════════════

export async function chargerTaux(): Promise<{ taux: Taux; societe: string; entreprise: string }> {
  const c = await societe();
  if (!c) return { taux: lireTaux(null), societe: "", entreprise: "" };
  let taux = lireTaux(null);
  try {
    const doc = await lireDocument("Company", c.name);
    taux = lireTaux(doc[CHAMP_TAUX]);
  } catch {
    // Le champ n'est pas encore posé, ou la fiche ne se lit pas entière : les taux de départ.
  }
  return { taux, societe: c.name, entreprise: texte(c.company_name) || c.name };
}

export async function enregistrerTaux(nomSociete: string, taux: Taux): Promise<Taux> {
  await mettreAJourDocument("Company", nomSociete, { [CHAMP_TAUX]: ecrireTaux(taux) });
  return { ...taux, regles: true };
}

// ════════════════════════════════════════════════════════════════════════════
// LE DEVIS ET LA FACTURE
// ════════════════════════════════════════════════════════════════════════════

/** Crée, s'ils manquent, les articles de main-d'œuvre, d'ingrédients et de pièce. */
export async function assurerArticles(): Promise<void> {
  const voulus = Object.values(ARTICLES_CARROSSERIE);
  const existants = new Set(
    (await listerDocuments("Item", { champs: ["item_code"], filtres: { item_code: ["in", voulus.map((a) => a.code)] }, limite: voulus.length })).map((i) => texte(i.item_code)),
  );
  for (const a of voulus) {
    if (existants.has(a.code)) continue;
    await creerDocument("Item", {
      item_code: a.code,
      item_name: a.nom,
      item_group: "All Item Groups",
      stock_uom: "Unit",
      // Une prestation : la main-d'œuvre ne se stocke pas, et une pièce
      // commandée pour un véhicule est revendue sans passer par le stock.
      is_stock_item: 0,
      description: a.nom,
    });
  }
}

/** Le modèle de TVA par défaut de la société, avec ses lignes recopiées (`chargerLignesTaxe`). */
async function tvaParDefaut(): Promise<Record<string, unknown>> {
  try {
    const [modele] = await listerDocuments("Sales Taxes and Charges Template", { champs: ["name"], filtres: { is_default: 1, disabled: 0 }, limite: 1 });
    if (!modele) return {};
    return { taxes_and_charges: modele.name, taxes: await chargerLignesTaxe("Sales Taxes and Charges Template", modele.name) };
  } catch {
    return {};
  }
}

function dansJours(depuis: string, jours: number): string {
  const d = new Date(`${depuis}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

export interface EtatDuDevis {
  nom: string;
  /** 0 brouillon, 1 validé, 2 annulé. */
  docstatus: number;
  statut: string;
  total: number;
}

export async function etatDuDevis(nom: string): Promise<EtatDuDevis | null> {
  return etatDuDocument("Quotation", nom);
}

/** Les documents qu'un dossier cite : devis, commande, ordre de fabrication. */
export type DoctypeDuDossier = "Quotation" | "Sales Order" | "Work Order";

/** L'état d'un document cité par le dossier ; `null` s'il n'existe pas (ou plus), ou ne se lit pas. */
export async function etatDuDocument(doctype: DoctypeDuDossier, nom: string): Promise<EtatDuDevis | null> {
  if (!nom) return null;
  // Un ordre de fabrication n'a pas de montant : on lit ce qu'il a produit.
  const montant = doctype === "Work Order" ? "produced_qty" : "grand_total";
  const [q] = await listerDocuments(doctype, { champs: ["docstatus", "status", montant], filtres: { name: nom }, limite: 1 });
  return q ? { nom: q.name, docstatus: Number(q.docstatus) || 0, statut: texte(q.status), total: Number(q[montant]) || 0 } : null;
}

/**
 * Le devis du chiffrage : créé s'il n'y en a pas, ses lignes REMPLACÉES s'il
 * est encore en brouillon. Un devis validé ne se touche plus : l'écran le dit.
 * Rend le nom du devis.
 */
export async function devisDuChiffrage(lu: DossierLu, d: DossierCarrosserie, taux: Taux, aujourdhui: string): Promise<string> {
  const lignes = lignesDuDevis(d.chocs, taux);
  if (lignes.length === 0) throw new FrappeError("Le chiffrage est vide : ajoutez une pièce ou des heures.", 400);
  if (!lu.client) throw new FrappeError("Ce dossier n'a pas de client.", 400);
  await assurerArticles();
  const tva = await tvaParDefaut();

  const existant = await etatDuDevis(d.devis).catch(() => null);
  if (existant && existant.docstatus === 0) {
    await mettreAJourDocument("Quotation", existant.nom, { items: lignes, ...tva });
    return existant.nom;
  }
  if (existant && existant.docstatus === 1) {
    throw new FrappeError("Le devis est déjà validé : annulez-le depuis sa fiche pour le refaire.", 409);
  }
  const cree = await creerDocument("Quotation", {
    quotation_to: "Customer",
    party_name: lu.client,
    transaction_date: aujourdhui,
    valid_till: dansJours(aujourdhui, 30),
    order_type: "Sales",
    items: lignes,
    ...tva,
  });
  return cree.name;
}

/**
 * La facture, depuis le devis VALIDÉ — rattachée au dossier (`project`), avec
 * la part de chacun dans ses remarques quand un assureur paie. Elle part en
 * brouillon : on la relit et la valide sur sa fiche.
 */
export async function factureDuDossier(lu: DossierLu, d: DossierCarrosserie, taux: Taux): Promise<string> {
  // Une carrosserie fabriquée se facture depuis la COMMANDE du client — la
  // même que l'ordre de fabrication sert, et qui peut porter un acompte.
  if (d.nature === "fabrication") {
    const commande = await etatDuDocument("Sales Order", d.fabrication.commande);
    if (!commande) throw new FrappeError("Rattachez d'abord la commande du client.", 400);
    if (commande.docstatus !== 1) throw new FrappeError("Validez d'abord la commande depuis sa fiche : la facture la reprend.", 409);
    const remarques = [d.fabrication.designation, d.fabrication.numeroSerie ? `n° de série ${d.fabrication.numeroSerie}` : "", d.vehicule.vin ? `châssis ${d.vehicule.vin}` : ""]
      .filter(Boolean)
      .join(" — ");
    const facture = await convertirDocument("erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice", commande.nom, { project: lu.nom, remarks: remarques });
    return facture.name;
  }
  const devis = await etatDuDevis(d.devis);
  if (!devis) throw new FrappeError("Créez d'abord le devis depuis le chiffrage.", 400);
  if (devis.docstatus !== 1) throw new FrappeError("Validez d'abord le devis depuis sa fiche : la facture le reprend.", 409);
  const r = repartition(devis.total || chiffrer(d.chocs, taux).totalTTC, d.assurance);
  const euros = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const remarques = d.assurance.priseEnCharge
    ? [
        `Véhicule ${d.vehicule.immatriculation} — sinistre ${d.assurance.sinistre || "non renseigné"} (${d.assurance.assureur || "assureur non renseigné"}).`,
        `Part de l'assureur : ${euros(r.assureur)}${d.assurance.cession ? ", réglée directement à l'atelier (cession de créance)" : ""}. Part du client : ${euros(r.client)}.`,
      ].join("\n")
    : `Véhicule ${d.vehicule.immatriculation}.`;
  const facture = await convertirDocument("erpnext.selling.doctype.quotation.quotation.make_sales_invoice", devis.nom, { project: lu.nom, remarks: remarques });
  return facture.name;
}

// ════════════════════════════════════════════════════════════════════════════
// LES DOCUMENTS À SIGNER
// ════════════════════════════════════════════════════════════════════════════

/** Compose le document, le convertit en PDF et le range avec le dossier. Rend le nom du fichier. */
export async function creerDocumentDuDossier(
  id: DocumentDeCarrosserie,
  lu: DossierLu,
  d: DossierCarrosserie,
  taux: Taux,
  entreprise: string,
  aujourdhui: string,
): Promise<string> {
  const meta = DOCUMENTS_DE_CARROSSERIE.find((x) => x.id === id);
  if (!meta) throw new FrappeError("Document inconnu.", 400);
  const html = rendreDocumentDeCarrosserie(id, d, taux, { entreprise, client: lu.nomClient || lu.client, reference: lu.nom, aujourdhui });
  const fichier = nomDuDocumentDeCarrosserie(id, d, aujourdhui);
  await creerDocumentDepuisModele(html, fichier, "Portrait", "Project", lu.nom, meta.categorie);
  return fichier;
}
