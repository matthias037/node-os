"use client";

import { lireDocument, listerDocuments, type DocumentFrappe } from "@/lib/erp/api";
import { preremplir } from "@/lib/erp/documents-api";
import { minutesParPieceDe } from "@/lib/erp/aleas";
import {
  cotesDuModele,
  feuilleDeControle,
  feuilleDePreparation,
  feuilleDeSuivi,
  type EnteteFeuille,
  type FeuilleId,
  type FicheAImprimer,
} from "@/lib/erp/feuilles";

/**
 * Ce que les feuilles d'atelier lisent chez ERPNext (`lib/erp/feuilles.ts`),
 * avec les droits de la personne qui imprime. Depuis une fiche de travail,
 * l'en-tête et la matière viennent de son ordre de fabrication.
 */

function lignes(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

function texte(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

function aujourdhui(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
}

function ficheDepuis(f: DocumentFrappe): FicheAImprimer {
  return {
    fiche: f.name,
    operation: texte(f.operation),
    poste: texte(f.workstation),
    quantite: Number(f.for_quantity) || 0,
    minutesParPiece: minutesParPieceDe(f),
  };
}

export async function composerFeuille(feuille: FeuilleId, doctype: string, doc: DocumentFrappe): Promise<string> {
  const ordre =
    doctype === "Work Order"
      ? doc
      : doc.work_order
        ? await lireDocument("Work Order", texte(doc.work_order)).catch(() => null)
        : null;

  const d = await preremplir("document-libre", ordre ? "Work Order" : doctype, ordre ?? doc, aujourdhui());
  const entete: EnteteFeuille = {
    entreprise: d.entreprise,
    date: d.date,
    ordre: ordre?.name ?? doc.name,
    article: texte((ordre ?? doc).production_item),
    designation: texte((ordre ?? doc).item_name) || texte((ordre ?? doc).production_item),
    quantite: Number(ordre?.qty ?? doc.for_quantity) || 0,
    client: d.client,
    livraison: d.livraison,
  };

  if (feuille === "suivi") {
    const fiches =
      doctype === "Job Card"
        ? [doc]
        : await listerDocuments("Job Card", {
            champs: ["operation", "workstation", "for_quantity", "time_required", "sequence_id"],
            filtres: { work_order: doc.name, docstatus: ["<", 2] },
            ordre: "sequence_id asc, creation asc",
            limite: 50,
          });
    return feuilleDeSuivi(entete, fiches.map(ficheDepuis));
  }

  if (feuille === "preparation") {
    const matiere = lignes(ordre?.required_items)
      .map((l) => ({
        article: texte(l.item_code),
        designation: texte(l.item_name),
        quantite: Math.max(0, (Number(l.required_qty) || 0) - (Number(l.transferred_qty) || 0)),
        unite: texte(l.stock_uom),
        magasin: texte(l.source_warehouse),
      }))
      .filter((l) => l.quantite > 0);
    return feuilleDePreparation(entete, matiere);
  }

  // La fiche de contrôle : les cotes du modèle de contrôle de l'article, s'il
  // en a un ; sinon des lignes vides, à remplir au stylo.
  let cotes: ReturnType<typeof cotesDuModele> = [];
  try {
    const article = await lireDocument("Item", entete.article);
    const modele = texte(article.quality_inspection_template);
    if (modele) cotes = cotesDuModele(lignes((await lireDocument("Quality Inspection Template", modele)).item_quality_inspection_parameter));
  } catch {
    // Un opérateur ne lit pas forcément les articles : la feuille sort vierge.
  }
  return feuilleDeControle(
    entete,
    doctype === "Job Card" ? { operation: texte(doc.operation), fiche: doc.name, lot: texte(doc.batch_no) } : {},
    cotes,
  );
}
