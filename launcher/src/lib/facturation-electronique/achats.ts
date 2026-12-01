import { premierSiren } from "@/lib/facturation-electronique/identifiants";

/**
 * D'une facture REÇUE (modèle EN 16931) à une facture d'achat d'ERPNext.
 *
 * ── Un brouillon, jamais plus ───────────────────────────────────────────────
 *
 * La règle du produit vaut ici comme ailleurs : un automate PROPOSE, une
 * personne valide. La facture d'achat est créée en brouillon, avec ce que dit le
 * document reçu ; c'est le comptable, ou le dirigeant, qui la relit, l'impute et
 * la valide. Une facture reçue n'est pas une facture acceptée.
 *
 * ── Ce module est PUR ───────────────────────────────────────────────────────
 *
 * Il ne crée rien : il dit QUOI créer. Les comptes (charge, TVA déductible) et
 * l'existence du fournisseur sont résolus par `synchronisation.ts`, qui parle à
 * ERPNext.
 */

type Json = Record<string, unknown>;

function objet(v: unknown): Json {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
}

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

function nombre(v: unknown): number {
  const n = Number(typeof v === "object" && v ? (v as Json).value : v);
  return Number.isFinite(n) ? n : 0;
}

/** Codes UN/ECE → unités LIVRÉES par ERPNext. Tout le reste devient « Unit ». */
const UNITES_ERPNEXT: Record<string, string> = {
  C62: "Unit",
  HUR: "Hour",
  DAY: "Day",
  KGM: "Kg",
  MTR: "Meter",
  LTR: "Litre",
  MTK: "Square Meter",
};

export interface FournisseurRecu {
  nom: string;
  siren: string | null;
  tvaIntracom: string | null;
}

export interface LigneAchat {
  item_name: string;
  description: string;
  qty: number;
  rate: number;
  uom: string;
}

export interface TaxeAchat {
  taux: number;
  montant: number;
}

export interface FactureAchatProposee {
  fournisseur: FournisseurRecu;
  numero: string;
  date: string;
  echeance: string;
  devise: string;
  avoir: boolean;
  lignes: LigneAchat[];
  taxes: TaxeAchat[];
  totalHT: number;
  totalTTC: number;
}

export function fournisseurDe(facture: Json): FournisseurRecu {
  const vendeur = objet(facture.seller);
  const immatriculation = objet(vendeur.legal_registration_identifier);
  const tva = texte(vendeur.vat_identifier) || null;
  return {
    nom: texte(vendeur.name) || "Fournisseur sans nom",
    siren: premierSiren({
      // Schéma 0002 = SIREN. Un autre schéma n'en est pas un.
      siren: texte(immatriculation.scheme) === "0002" ? texte(immatriculation.value) : null,
      tvaIntracom: tva,
    }),
    tvaIntracom: tva,
  };
}

export function proposerFactureAchat(facture: Json): FactureAchatProposee {
  const totaux = objet(facture.totals);
  const date = texte(facture.issue_date).slice(0, 10);
  const echeanceDite = texte(facture.payment_due_date).slice(0, 10);

  const lignes: LigneAchat[] = (Array.isArray(facture.lines) ? facture.lines : []).map((brute) => {
    const l = objet(brute);
    const article = objet(l.item_information);
    const prix = objet(l.price_details);
    const quantite = nombre(l.invoiced_quantity) || 1;
    const net = nombre(l.net_amount);
    // Le prix unitaire dit par la facture ; à défaut, celui que donnent le
    // montant et la quantité — c'est le MONTANT qui fait foi.
    const unitaire = nombre(prix.item_net_price) || net / quantite;
    const coherent = Math.abs(unitaire * quantite - net) < 0.01;
    return {
      item_name: (texte(article.name) || "Ligne de facture").slice(0, 140),
      description: texte(article.description) || texte(article.name) || "Ligne de facture",
      qty: quantite,
      rate: coherent ? unitaire : net / quantite,
      uom: UNITES_ERPNEXT[texte(l.invoiced_quantity_code)] ?? "Unit",
    };
  });

  const taxes: TaxeAchat[] = (Array.isArray(facture.vat_break_down) ? facture.vat_break_down : [])
    .map((brute) => {
      const v = objet(brute);
      return { taux: nombre(v.vat_category_rate), montant: nombre(v.vat_category_tax_amount) };
    })
    .filter((t) => t.montant > 0);

  return {
    fournisseur: fournisseurDe(facture),
    numero: texte(facture.number),
    date,
    // ERPNext refuse une échéance antérieure à la date de la facture.
    echeance: echeanceDite && echeanceDite >= date ? echeanceDite : date,
    devise: texte(facture.currency_code) || "EUR",
    avoir: Number(facture.type_code) === 381,
    lignes,
    taxes,
    totalHT: nombre(totaux.total_without_vat),
    totalTTC: nombre(totaux.total_with_vat),
  };
}
