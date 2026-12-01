/**
 * Les mentions d'une facture entre professionnels — pour l'outil gratuit
 * « Vérifier sa facture » (`/outils/verifier-facture`).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * D'OÙ VIENNENT CES RÈGLES (relevé du 20/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   • le socle : art. L441-9 du code de commerce et art. 242 nonies A de
 *     l'annexe II du CGI ;
 *   • les quatre mentions de la réforme (SIREN du client, adresse de livraison,
 *     catégorie de l'opération, option pour la TVA d'après les débits) :
 *     décret n° 2022-1299 du 7 octobre 2022, calendrier aligné par le décret
 *     n° 2024-266 du 25 mars 2024 — 1er septembre 2026 pour les grandes
 *     entreprises et les ETI, 1er septembre 2027 pour les PME et les
 *     micro-entreprises ;
 *   • l'amende : 15 € par mention manquante ou inexacte, plafonnée au quart du
 *     montant de la facture (art. 1737 du CGI).
 *
 * ⚠️  Ce module ne dit JAMAIS qu'une facture est « conforme » : il dit ce qui
 *     manque parmi ce qu'on lui a déclaré. Une liste cochée par l'utilisateur
 *     n'est pas un contrôle de sa facture, et l'écran le dit.
 */

export type Categorie = "biens" | "services" | "mixte";
export type Taille = "pme" | "eti";

export interface Situation {
  /** Franchise en base de TVA (art. 293 B du CGI). */
  franchise: boolean;
  categorie: Categorie;
  /** Biens livrés à une autre adresse que celle de facturation. */
  livraisonAilleurs: boolean;
  /** Option pour le paiement de la TVA d'après les débits (prestataires). */
  optionDebits: boolean;
  /** Le client a établi un bon de commande. */
  bonDeCommande: boolean;
  taille: Taille;
}

export interface Mention {
  id: string;
  libelle: string;
  /** Une phrase, pour le dirigeant qui ne sait pas ce que la mention recouvre. */
  aide: string;
  /** Date d'entrée en vigueur pour une mention NOUVELLE de la réforme. */
  nouvelle?: boolean;
  applicable: (s: Situation) => boolean;
}

const toujours = () => true;
const assujetti = (s: Situation) => !s.franchise;
const biens = (s: Situation) => s.categorie !== "services";
const services = (s: Situation) => s.categorie !== "biens";

export const MENTIONS: Mention[] = [
  { id: "date", libelle: "Date d'émission", aide: "Le jour où la facture est établie.", applicable: toujours },
  {
    id: "numero",
    libelle: "Numéro unique",
    aide: "Une suite chronologique et continue, sans trou ni doublon.",
    applicable: toujours,
  },
  {
    id: "vendeur",
    libelle: "Votre nom et votre adresse",
    aide: "Dénomination de l'entreprise, ou nom de l'entrepreneur, et adresse du siège.",
    applicable: toujours,
  },
  {
    id: "siren-vendeur",
    libelle: "Votre SIREN ou SIRET",
    aide: "Le numéro d'immatriculation de votre entreprise.",
    applicable: toujours,
  },
  {
    id: "tva-vendeur",
    libelle: "Votre numéro de TVA intracommunautaire",
    aide: "Il commence par FR suivi de onze chiffres.",
    applicable: assujetti,
  },
  {
    id: "client",
    libelle: "Le nom et l'adresse du client",
    aide: "Et son adresse de facturation, si elle est différente.",
    applicable: toujours,
  },
  {
    id: "commande",
    libelle: "Le numéro du bon de commande",
    aide: "Quand c'est le client qui l'a établi.",
    applicable: (s) => s.bonDeCommande,
  },
  {
    id: "date-operation",
    libelle: "La date de la vente ou de la prestation",
    aide: "Si elle diffère de la date d'émission.",
    applicable: toujours,
  },
  {
    id: "designation",
    libelle: "La désignation et la quantité",
    aide: "Ce qui est vendu ou réalisé, précisément, ligne par ligne.",
    applicable: toujours,
  },
  {
    id: "prix-unitaire",
    libelle: "Le prix unitaire hors taxes",
    aide: "Et les remises, rabais ou ristournes, s'il y en a.",
    applicable: toujours,
  },
  {
    id: "taux-tva",
    libelle: "Le taux et le montant de TVA",
    aide: "Par taux appliqué, s'il y en a plusieurs.",
    applicable: assujetti,
  },
  {
    id: "totaux",
    libelle: "Le total hors taxes et le total TTC",
    aide: "Le montant à payer, toutes taxes comprises.",
    applicable: assujetti,
  },
  {
    id: "franchise",
    libelle: "« TVA non applicable, art. 293 B du CGI »",
    aide: "La mention exacte, quand vous êtes en franchise en base.",
    applicable: (s) => s.franchise,
  },
  {
    id: "echeance",
    libelle: "La date d'échéance du paiement",
    aide: "Le jour où le paiement doit être fait.",
    applicable: toujours,
  },
  {
    id: "penalites",
    libelle: "Le taux des pénalités de retard",
    aide: "Celui qui s'applique si le client paie en retard.",
    applicable: toujours,
  },
  {
    id: "indemnite",
    libelle: "L'indemnité forfaitaire de 40 € pour frais de recouvrement",
    aide: "Due de plein droit par un client professionnel en retard.",
    applicable: toujours,
  },
  {
    id: "escompte",
    libelle: "Les conditions d'escompte",
    aide: "Ou la mention qu'aucun escompte n'est accordé pour paiement anticipé.",
    applicable: toujours,
  },
  // ── Les quatre mentions de la réforme ─────────────────────────────────────
  {
    id: "siren-client",
    libelle: "Le SIREN du client",
    aide: "Neuf chiffres. C'est lui qui achemine la facture électronique jusqu'au client.",
    nouvelle: true,
    applicable: toujours,
  },
  {
    id: "categorie",
    libelle: "La catégorie de l'opération",
    aide: "Livraison de biens, prestation de services, ou les deux.",
    nouvelle: true,
    applicable: toujours,
  },
  {
    id: "livraison",
    libelle: "L'adresse de livraison",
    aide: "Quand les biens sont livrés ailleurs qu'à l'adresse de facturation.",
    nouvelle: true,
    applicable: (s) => biens(s) && s.livraisonAilleurs,
  },
  {
    id: "debits",
    libelle: "« Option pour le paiement de la taxe d'après les débits »",
    aide: "Pour un prestataire de services qui a choisi cette option.",
    nouvelle: true,
    applicable: (s) => services(s) && s.optionDebits && !s.franchise,
  },
];

/** Les dates d'entrée en vigueur des quatre nouvelles mentions. */
export const DATE_NOUVELLES_MENTIONS: Record<Taille, string> = {
  eti: "2026-09-01",
  pme: "2027-09-01",
};

export const AMENDE_PAR_MENTION_EUROS = 15;

export function mentionsApplicables(s: Situation): Mention[] {
  return MENTIONS.filter((m) => m.applicable(s));
}

export interface Bilan {
  applicables: Mention[];
  manquantes: Mention[];
  /** Parmi les manquantes, celles de la réforme. */
  manquantesNouvelles: Mention[];
  /** Date à partir de laquelle les nouvelles mentions s'imposent à CETTE entreprise. */
  dateNouvelles: string;
  /** Amende maximale théorique, avant plafonnement au quart du montant. */
  amendeParFacture: number;
}

export function bilan(s: Situation, presentes: ReadonlySet<string>): Bilan {
  const applicables = mentionsApplicables(s);
  const manquantes = applicables.filter((m) => !presentes.has(m.id));
  return {
    applicables,
    manquantes,
    manquantesNouvelles: manquantes.filter((m) => m.nouvelle),
    dateNouvelles: DATE_NOUVELLES_MENTIONS[s.taille],
    amendeParFacture: manquantes.length * AMENDE_PAR_MENTION_EUROS,
  };
}
