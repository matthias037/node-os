import type { DocumentFrappe } from "@/lib/erp/api";

/**
 * Ce qu'une fiche de l'ERP déduit d'un document — hors de tout composant,
 * pour être testé sans navigateur.
 */

/** Ce qu'il reste à encaisser (ou à régler) sur une facture validée. */
export function resteAEncaisser(doc: DocumentFrappe): number {
  if (doc.docstatus !== 1) return 0;
  const reste = Number(doc.outstanding_amount) || 0;
  return reste > 0 ? reste : 0;
}

/** Une facture validée, non soldée, qui n'est pas elle-même un avoir. */
export function peutEncaisser(doc: DocumentFrappe): boolean {
  return resteAEncaisser(doc) > 0 && !doc.is_return;
}

/** Un avoir se fait sur une facture validée qui n'en est pas déjà un. */
export function peutFaireAvoir(doc: DocumentFrappe): boolean {
  return doc.docstatus === 1 && !doc.is_return;
}

/**
 * Les documents d'origine cités par les LIGNES : ERPNext ne porte pas
 * « facture → commande » sur l'en-tête mais ligne à ligne
 * (`Sales Invoice Item.sales_order`). Dédoublonnés, dans l'ordre des lignes.
 */
export function originesDesLignes(doc: DocumentFrappe, champ: string): string[] {
  const lignes = Array.isArray(doc.items) ? (doc.items as Record<string, unknown>[]) : [];
  const vus = new Set<string>();
  for (const l of lignes) {
    const v = l[champ];
    if (typeof v === "string" && v.trim()) vus.add(v.trim());
  }
  return [...vus];
}

/** Les modes de paiement livrés par ERPNext, dans les mots du client. */
export const MODES_PAIEMENT: Record<string, string> = {
  "Wire Transfer": "Virement",
  Cheque: "Chèque",
  Cash: "Espèces",
  "Credit Card": "Carte bancaire",
  "Bank Draft": "Traite bancaire",
};

export function libelleMode(mode: string): string {
  return MODES_PAIEMENT[mode] ?? mode;
}

/** « livré 40 % · facturé 0 % » — l'avancement d'une commande, en une ligne. */
export function avancementCommande(doc: DocumentFrappe, vente: boolean): string | null {
  if (doc.docstatus !== 1) return null;
  const livre = Number(doc[vente ? "per_delivered" : "per_received"]) || 0;
  const facture = Number(doc.per_billed) || 0;
  const pct = (n: number) => `${Math.round(n)} %`;
  return `${vente ? "livré" : "reçu"} ${pct(livre)} · facturé ${pct(facture)}`;
}
