"use client";

/**
 * Les documents d'une fiche, chez Frappe : ceux qu'on joint, ceux qu'on crée.
 *
 * Un document est un `File` rattaché à la fiche (`attached_to_doctype` /
 * `attached_to_name`). Mesuré le 16/10/2026 sur ERPNext 15.118 : un salarié
 * « Atelier & stock » joint un fichier à un ordre VALIDÉ par l'API JSON (le
 * contenu en base64, `decode: 1`), le liste et le retire — et le fichier part
 * aussi du disque. Frappe refuse un PDF qui contient du JavaScript.
 *
 * La catégorie (plan, certificat matière…) est un champ maison
 * (`config/erp-champs.ts`) : demandée seulement au site qui la porte.
 */

import { CHAMP_CATEGORIE } from "@/config/erp-champs";
import { champsMaisonPrets } from "@/lib/erp/champs-maison";
import {
  creerDocument,
  lireDocument,
  listerDocuments,
  pdfDepuisHtml,
  supprimerDocument,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import {
  TAILLE_MAX_OCTETS,
  donneesVides,
  nomDeFichier,
  tailleLisible,
  type CategorieDocument,
  type DonneesDocument,
  type ModeleId,
} from "@/lib/erp/documents";

export interface DocumentJoint {
  nom: string;
  fichier: string;
  url: string;
  taille: number;
  date: string;
  auteur: string;
  categorie: string;
}

export async function documentsDe(doctype: string, nom: string): Promise<DocumentJoint[]> {
  const maison = await champsMaisonPrets("erp");
  const lus = await listerDocuments("File", {
    champs: ["file_name", "file_url", "file_size", "creation", "owner", ...(maison ? [CHAMP_CATEGORIE] : [])],
    filtres: { attached_to_doctype: doctype, attached_to_name: nom, is_folder: 0 },
    triPar: "creation",
    sens: "desc",
    limite: 200,
  });
  return lus.map((f) => ({
    nom: f.name,
    fichier: String(f.file_name ?? ""),
    url: String(f.file_url ?? ""),
    taille: Number(f.file_size) || 0,
    date: String(f.creation ?? ""),
    auteur: String(f.owner ?? ""),
    categorie: String(f[CHAMP_CATEGORIE] ?? ""),
  }));
}

async function enBase64(donnees: Blob): Promise<string> {
  const octets = new Uint8Array(await donnees.arrayBuffer());
  let binaire = "";
  // Par tranches : `String.fromCharCode(...octets)` déborde la pile au-delà de ~100 Ko.
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}

/** Joint un fichier à une fiche. Privé : il ne s'ouvre qu'avec une session qui lit la fiche. */
export async function joindreDocument(
  donnees: Blob,
  nomFichier: string,
  doctype: string,
  nom: string,
  categorie: CategorieDocument,
): Promise<string> {
  if (donnees.size > TAILLE_MAX_OCTETS) {
    throw new FrappeError(`Ce fichier fait ${tailleLisible(donnees.size)} : la limite est de ${tailleLisible(TAILLE_MAX_OCTETS)}.`, 400);
  }
  if (donnees.size === 0) throw new FrappeError("Ce fichier est vide.", 400);
  const maison = await champsMaisonPrets("erp");
  const cree = await creerDocument("File", {
    file_name: nomFichier,
    content: await enBase64(donnees),
    decode: 1,
    is_private: 1,
    attached_to_doctype: doctype,
    attached_to_name: nom,
    ...(maison ? { [CHAMP_CATEGORIE]: categorie } : {}),
  });
  return cree.name;
}

export async function retirerDocument(nom: string): Promise<void> {
  await supprimerDocument("File", nom);
}

/** Crée le PDF d'un modèle et le range avec la fiche. Rend le nom du fichier créé. */
export async function creerDocumentDepuisModele(
  html: string,
  nomFichier: string,
  orientation: "Portrait" | "Landscape",
  doctype: string,
  nom: string,
  categorie: CategorieDocument,
): Promise<string> {
  const pdf = await pdfDepuisHtml(html, orientation);
  return joindreDocument(pdf, nomDeFichier(nomFichier.replace(/\.pdf$/i, "")), doctype, nom, categorie);
}

// ════════════════════════════════════════════════════════════════════════════
// CE QU'UN MODÈLE SAIT D'AVANCE
// ════════════════════════════════════════════════════════════════════════════

function texte(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

function lignes(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

function jourFr(v: unknown): string {
  const t = texte(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return "";
  const [a, m, j] = t.split("-");
  return `${j}/${m}/${a}`;
}

function nombreFr(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n.toLocaleString("fr-FR", { maximumFractionDigits: 3 }) : "";
}

async function nomDeLEntreprise(societe: unknown): Promise<string> {
  try {
    if (societe) return texte((await lireDocument("Company", texte(societe))).company_name) || texte(societe);
    const [c] = await listerDocuments("Company", { champs: ["company_name"], limite: 1 });
    return texte(c?.company_name);
  } catch {
    return texte(societe);
  }
}

async function lotsDeLOrdre(ordre: string): Promise<string> {
  try {
    const declarations = await listerDocuments("Stock Entry", { champs: ["name"], filtres: { work_order: ordre, purpose: "Manufacture", docstatus: 1 }, limite: 20 });
    if (declarations.length === 0) return "";
    const bundles = await listerDocuments("Serial and Batch Bundle", {
      champs: ["type_of_transaction"],
      filtres: { voucher_type: "Stock Entry", voucher_no: ["in", declarations.map((d) => d.name)], type_of_transaction: "Inward", docstatus: 1 },
      limite: 20,
    });
    const lots = new Set<string>();
    for (const b of bundles) {
      for (const e of lignes((await lireDocument("Serial and Batch Bundle", b.name)).entries)) {
        const v = texte(e.batch_no || e.serial_no);
        if (v) lots.add(v);
      }
    }
    return [...lots].join(", ");
  } catch {
    return "";
  }
}

/**
 * Ce que le modèle peut préremplir depuis la fiche ouverte. La personne relit
 * et corrige avant de créer : un préremplissage n'engage rien.
 */
export async function preremplir(modele: ModeleId, doctype: string, doc: DocumentFrappe, aujourdhui: string): Promise<DonneesDocument> {
  const d = donneesVides();
  d.date = jourFr(aujourdhui);
  d.reference = doc.name;
  d.entreprise = await nomDeLEntreprise(doc.company);

  if (doctype === "Work Order") {
    d.article = texte(doc.production_item);
    d.designation = texte(doc.item_name) || d.article;
    d.quantite = nombreFr(doc.qty);
    d.commande = texte(doc.sales_order);
    d.livraison = jourFr(doc.expected_delivery_date);
    if (doc.sales_order) {
      try {
        const [c] = await listerDocuments("Sales Order", { champs: ["customer_name", "po_no"], filtres: { name: texte(doc.sales_order) }, limite: 1 });
        d.client = texte(c?.customer_name);
        if (c?.po_no) d.commande = texte(c.po_no);
      } catch {
        // Un salarié de l'atelier ne lit pas forcément les commandes.
      }
    }
    d.matiere = lignes(doc.required_items).map((l) => ({ article: texte(l.item_name || l.item_code), quantite: nombreFr(l.required_qty) }));
    if (modele === "fiche-suiveuse") {
      const fiches = await listerDocuments("Job Card", {
        champs: ["operation", "workstation", "time_required", "sequence_id"],
        filtres: { work_order: doc.name, docstatus: ["<", 2] },
        ordre: "sequence_id asc, creation asc",
        limite: 50,
      }).catch(() => [] as DocumentFrappe[]);
      const temps = new Map(lignes(doc.operations).map((o) => [texte(o.operation), Number(o.time_in_mins) || 0]));
      d.operations = fiches.map((f) => ({ fiche: f.name, operation: texte(f.operation), poste: texte(f.workstation), minutes: temps.get(texte(f.operation)) ?? 0 }));
    }
    if (modele === "certificat-conformite" || modele === "etiquette-lot" || modele === "pv-controle") d.lot = await lotsDeLOrdre(doc.name);
    if (modele === "certificat-conformite") d.quantite = nombreFr(doc.produced_qty) || d.quantite;
  } else if (doctype === "Job Card") {
    d.article = texte(doc.production_item);
    d.designation = [texte(doc.item_name) || d.article, texte(doc.operation)].filter(Boolean).join(" — ");
    d.quantite = nombreFr(doc.total_completed_qty) || nombreFr(doc.for_quantity);
    d.lot = texte(doc.batch_no);
  } else if (doctype === "Batch") {
    d.article = texte(doc.item);
    d.designation = texte(doc.item_name) || d.article;
    d.lot = doc.name;
    d.quantite = nombreFr(doc.batch_qty);
    d.date = jourFr(doc.manufacturing_date) || d.date;
    d.dateLimite = jourFr(doc.expiry_date);
  } else if (doctype === "Delivery Note" || doctype === "Sales Order") {
    d.client = texte(doc.customer_name || doc.customer);
    d.commande = texte(doc.po_no) || (doctype === "Sales Order" ? doc.name : "");
    const items = lignes(doc.items);
    d.designation = items.map((i) => texte(i.item_name || i.item_code)).join(", ");
    d.quantite = items.map((i) => nombreFr(i.qty)).join(", ");
  } else if (doctype === "Purchase Receipt") {
    const items = lignes(doc.items);
    d.designation = items.map((i) => texte(i.item_name || i.item_code)).join(", ");
    d.quantite = items.map((i) => nombreFr(i.qty)).join(", ");
  } else {
    d.designation = texte(doc.item_name || doc.title || doc.name);
  }

  if (modele === "document-libre") d.titre = `Note — ${doc.name}`;
  if (modele === "pv-controle") d.cotes = [{ caracteristique: "", nominal: "", mini: "", maxi: "", mesure: "" }];
  return d;
}
