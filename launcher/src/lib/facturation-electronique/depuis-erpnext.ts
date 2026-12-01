import {
  CODE_FRANCHISE,
  MOTIF_FRANCHISE,
  type CategorieTva,
  type FactureFE,
  type LigneFE,
  type NatureFacture,
  type PartieFE,
  type VentilationFE,
} from "@/lib/facturation-electronique/en16931";

/**
 * D'un `Sales Invoice` d'ERPNext à une facture électronique.
 *
 * Tout ce qui suit a été relevé sur de VRAIES factures du bac à sable test1, le
 * 17/09/2026 — pas supposé d'après la documentation d'ERPNext :
 *
 *   • `item_tax_rate` vaut `"{}"` sur chaque ligne dès que la TVA est posée au
 *     niveau du document (modèle « TVA 20 % »), ce qui est le cas de toutes nos
 *     factures. Le taux d'une ligne se lit donc d'abord sur la ligne, et À
 *     DÉFAUT dans la table `taxes` du document.
 *   • Un avoir (`is_return = 1`) porte des quantités et des montants NÉGATIFS
 *     (`qty: -2`, `net_total: -1000`). La norme, elle, veut un avoir — type
 *     381 — aux montants POSITIFS : c'est le type qui dit le sens. On retourne
 *     donc tous les signes.
 *   • `net_rate` et `net_amount` tiennent déjà compte des remises, de ligne
 *     comme de pied de facture : ce sont eux qu'il faut lire, jamais `rate` ni
 *     `amount`, sous peine de lignes dont la somme ne retombe pas sur le total.
 *   • Ni `Company` ni `Customer` n'ont de champ SIREN, et `company_tax_id` comme
 *     `tax_id` sont vides sur une société provisionnée : les parties sont donc
 *     fournies par l'appelant, qui sait où il range le SIREN.
 */

export interface LigneSalesInvoice {
  idx?: number;
  item_code?: string | null;
  item_name?: string | null;
  description?: string | null;
  qty?: number | null;
  uom?: string | null;
  net_rate?: number | null;
  net_amount?: number | null;
  rate?: number | null;
  amount?: number | null;
  /** JSON : `{"445720 - TVA 20% Collectée - X": 20.0}`, ou `"{}"`. */
  item_tax_rate?: string | null;
}

export interface TaxeSalesInvoice {
  charge_type?: string | null;
  rate?: number | null;
  tax_amount?: number | null;
}

export interface SalesInvoiceErpnext {
  name: string;
  posting_date: string;
  due_date?: string | null;
  currency?: string | null;
  apply_discount_on?: string | null;
  discount_amount?: number | null;
  is_return?: number | boolean | null;
  return_against?: string | null;
  po_no?: string | null;
  net_total?: number | null;
  total_taxes_and_charges?: number | null;
  grand_total?: number | null;
  outstanding_amount?: number | null;
  items?: LigneSalesInvoice[];
  taxes?: TaxeSalesInvoice[];
}

export interface ContexteFacture {
  vendeur: PartieFE;
  acheteur: PartieFE;
  nature: NatureFacture;
  /** Vendeur en franchise en base de TVA : toute la facture est exonérée. */
  franchiseTva?: boolean;
  acheteurParticulier?: boolean;
  /** Date de livraison ou de fin de prestation ; à défaut, celle de la facture. */
  dateLivraison?: string | null;
  /** Date de la facture d'origine, pour un avoir. */
  dateFactureOrigine?: string | null;
  conditionsPaiement?: string | null;
  iban?: string | null;
}

function nombre(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function arrondi(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** Le taux porté par la ligne elle-même, s'il y en a un. */
function tauxDeLigne(ligne: LigneSalesInvoice): number | null {
  const brut = ligne.item_tax_rate;
  if (!brut || brut === "{}") return null;
  try {
    const valeurs = Object.values(JSON.parse(brut) as Record<string, unknown>)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    // Plusieurs comptes de taxe sur une ligne (rare) : leurs taux s'ajoutent.
    return valeurs.length ? valeurs.reduce((s, n) => s + n, 0) : null;
  } catch {
    return null;
  }
}

/**
 * Le taux du document : la somme des lignes de taxe proportionnelles au net.
 * Une taxe forfaitaire (« Actual ») n'est pas de la TVA à taux ; elle fera
 * échouer le contrôle des totaux, ce qui est le comportement voulu — mieux vaut
 * un refus expliqué qu'une TVA inventée.
 */
function tauxDuDocument(taxes: TaxeSalesInvoice[] | undefined): number {
  return (taxes ?? [])
    .filter((t) => (t.charge_type ?? "On Net Total") === "On Net Total")
    .reduce((s, t) => s + nombre(t.rate), 0);
}

export function depuisSalesInvoice(
  doc: SalesInvoiceErpnext,
  contexte: ContexteFacture,
): FactureFE {
  const avoir = Boolean(doc.is_return);
  const signe = avoir ? -1 : 1;
  const tauxDocument = tauxDuDocument(doc.taxes);

  const lignes: LigneFE[] = (doc.items ?? []).map((l) => {
    const tauxLigne = contexte.franchiseTva ? 0 : (tauxDeLigne(l) ?? tauxDocument);
    const categorie: CategorieTva = contexte.franchiseTva
      ? "E"
      : tauxLigne > 0
        ? "S"
        : "Z";
    return {
      designation: (l.item_name || l.item_code || "").trim(),
      description: l.description ? l.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : null,
      reference: l.item_code ?? null,
      quantite: signe * nombre(l.qty),
      unite: l.uom ?? null,
      // Le prix unitaire reste positif dans ERPNext même sur un avoir : c'est
      // la quantité qui porte le signe.
      prixUnitaireHT: Math.abs(nombre(l.net_rate ?? l.rate)),
      montantHT: arrondi(signe * nombre(l.net_amount ?? l.amount)),
      categorieTva: categorie,
      tauxTva: tauxLigne,
    };
  });

  // Ventilation : une entrée par couple (catégorie, taux), base = somme des
  // nets de ligne, TVA = base × taux arrondie — la règle même de la norme.
  const groupes = new Map<string, VentilationFE>();
  for (const l of lignes) {
    const cle = `${l.categorieTva}|${l.tauxTva}`;
    const g = groupes.get(cle) ?? {
      categorie: l.categorieTva,
      taux: l.tauxTva,
      base: 0,
      montant: 0,
    };
    g.base = arrondi(g.base + l.montantHT);
    groupes.set(cle, g);
  }
  const ventilation = [...groupes.values()].map((g) => ({
    ...g,
    montant: g.categorie === "S" ? arrondi(g.base * (g.taux / 100)) : 0,
    ...(g.categorie === "E" && contexte.franchiseTva
      ? { motif: MOTIF_FRANCHISE, codeMotif: CODE_FRANCHISE }
      : {}),
  }));

  const totalHT = arrondi(signe * nombre(doc.net_total));
  const totalTva = arrondi(signe * nombre(doc.total_taxes_and_charges));
  const totalTTC = arrondi(signe * nombre(doc.grand_total));
  const netAPayer = arrondi(signe * nombre(doc.outstanding_amount ?? doc.grand_total));
  const dejaPaye = arrondi(totalTTC - netAPayer);

  return {
    numero: doc.name,
    date: String(doc.posting_date).slice(0, 10),
    echeance: doc.due_date ? String(doc.due_date).slice(0, 10) : null,
    dateLivraison: contexte.dateLivraison ?? null,
    type: avoir ? 381 : 380,
    devise: doc.currency || "EUR",
    nature: contexte.nature,
    vendeur: contexte.vendeur,
    acheteur: contexte.acheteur,
    acheteurParticulier: contexte.acheteurParticulier,
    lignes,
    ventilation,
    totalHT,
    totalTva,
    totalTTC,
    ...(dejaPaye > 0 ? { dejaPaye } : {}),
    netAPayer,
    bonDeCommande: doc.po_no?.trim() || null,
    factureOrigine:
      avoir && doc.return_against
        ? { numero: doc.return_against, date: contexte.dateFactureOrigine ?? null }
        : null,
    conditionsPaiement: contexte.conditionsPaiement ?? null,
    iban: contexte.iban ?? null,
  };
}
