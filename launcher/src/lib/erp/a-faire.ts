/**
 * « À faire » : ce qui attend un geste, en tête du tableau de bord de l'ERP
 * (26/10/2026). Chaque tuile compte des documents, dit leur montant quand il
 * y en a un, et ouvre la liste sur le BON onglet (`?onglet=`).
 *
 * ⚠️  Les états et les clés d'onglet sont ceux du registre (`config/erp.ts`) :
 *     une tuile qui ouvrirait un onglet inconnu ouvrirait « Tous », et le
 *     client ne retrouverait pas ce qu'on venait de lui compter. Le test le
 *     vérifie pour chaque tuile.
 */

export interface DefinitionAFaire {
  id: string;
  /** « 3 factures en retard » : le libellé suit le nombre. */
  singulier: string;
  pluriel: string;
  slug: string;
  doctype: string;
  onglet: string;
  /** Les états comptés (`status`), ceux de l'onglet. */
  etats: readonly string[];
  /** Le champ additionné, s'il y en a un. */
  montant?: string;
  ton: "danger" | "warn" | "info" | "neutre";
}

export const A_FAIRE: readonly DefinitionAFaire[] = [
  {
    id: "factures-retard",
    singulier: "facture en retard",
    pluriel: "factures en retard",
    slug: "factures-vente",
    doctype: "Sales Invoice",
    onglet: "retard",
    etats: ["Overdue", "Overdue and Discounted"],
    montant: "outstanding_amount",
    ton: "danger",
  },
  {
    id: "factures-brouillon",
    singulier: "facture à valider",
    pluriel: "factures à valider",
    slug: "factures-vente",
    doctype: "Sales Invoice",
    onglet: "brouillons",
    etats: ["Draft"],
    montant: "grand_total",
    ton: "warn",
  },
  {
    id: "devis-attente",
    singulier: "devis sans réponse",
    pluriel: "devis sans réponse",
    slug: "devis",
    doctype: "Quotation",
    onglet: "envoyes",
    etats: ["Open", "Replied"],
    montant: "grand_total",
    ton: "info",
  },
  {
    id: "commandes-livrer",
    singulier: "commande à livrer",
    pluriel: "commandes à livrer",
    slug: "commandes",
    doctype: "Sales Order",
    onglet: "a-livrer",
    etats: ["To Deliver and Bill", "To Deliver"],
    montant: "grand_total",
    ton: "info",
  },
  {
    id: "commandes-facturer",
    singulier: "commande à facturer",
    pluriel: "commandes à facturer",
    slug: "commandes",
    doctype: "Sales Order",
    onglet: "a-facturer",
    etats: ["To Bill"],
    montant: "grand_total",
    ton: "warn",
  },
  {
    id: "receptions",
    singulier: "réception attendue",
    pluriel: "réceptions attendues",
    slug: "commandes-fournisseur",
    doctype: "Purchase Order",
    onglet: "a-livrer",
    etats: ["To Receive and Bill", "To Receive"],
    montant: "grand_total",
    ton: "neutre",
  },
  {
    id: "achats-regler",
    singulier: "facture fournisseur à régler",
    pluriel: "factures fournisseur à régler",
    slug: "factures-achat",
    doctype: "Purchase Invoice",
    onglet: "ouvertes",
    etats: ["Unpaid", "Partly Paid", "Unpaid and Discounted", "Partly Paid and Discounted"],
    montant: "outstanding_amount",
    ton: "neutre",
  },
  {
    id: "fiches-travail",
    singulier: "fiche de travail à faire",
    pluriel: "fiches de travail à faire",
    slug: "fiches-travail",
    doctype: "Job Card",
    onglet: "a-faire",
    etats: ["Open", "Work In Progress", "Material Transferred", "On Hold"],
    ton: "info",
  },
];

export interface TuileAFaire {
  def: DefinitionAFaire;
  nombre: number;
  montant: number | null;
  libelle: string;
  href: string;
}

/** Plafond de lecture par tuile : au-delà, le nombre est « 500+ ». */
export const LECTURE_MAX = 500;

export function tuileAFaire(def: DefinitionAFaire, docs: readonly Record<string, unknown>[]): TuileAFaire {
  const nombre = docs.length;
  const montant = def.montant ? docs.reduce((s, d) => s + (Number(d[def.montant!]) || 0), 0) : null;
  return {
    def,
    nombre,
    montant,
    libelle: nombre > 1 ? def.pluriel : def.singulier,
    href: `/erp/${def.slug}?onglet=${def.onglet}`,
  };
}

/** Les tuiles d'abord par urgence (ce qui attend vraiment), les vides à part. */
export function ranger(tuiles: readonly TuileAFaire[]): { aFaire: TuileAFaire[]; aJour: TuileAFaire[] } {
  return {
    aFaire: tuiles.filter((t) => t.nombre > 0),
    aJour: tuiles.filter((t) => t.nombre === 0),
  };
}
