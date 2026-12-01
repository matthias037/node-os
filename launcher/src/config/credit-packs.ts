/**
 * Définition des recharges de crédits IA — SOURCE DE VÉRITÉ POUR LA FACTURATION.
 * 
 * Échelle tarifaire basée sur : 1 000 Crédits = 10 € HT (Base).
 * Remises dégressives sur le prix au 1 000 crédits pour les packs supérieurs.
 */

export type CreditPackId = "pack_1k" | "pack_4k" | "pack_10k" | "pack_30k";

export interface CreditPack {
  id: CreditPackId;
  name: string;
  badge?: string;
  credits: number;
  priceEur: number; // HT
  unitPriceEurPerThousand: number; // Coût pour 1 000 crédits
  savingsPercent?: number; // % d'économie par rapport au tarif de base
  description: string;
  popular?: boolean;
  stripePriceEnvVar: string;
}

export const CREDIT_PACKS: Record<CreditPackId, CreditPack> = {
  pack_1k: {
    id: "pack_1k",
    name: "Pack Découverte",
    credits: 1_000,
    priceEur: 10,
    unitPriceEurPerThousand: 10.00,
    description: "Tarif de base idéal pour tester de nouvelles fonctionnalités ou couvrir un besoin rapide.",
    stripePriceEnvVar: "STRIPE_PRICE_PACK_1K",
  },
  pack_4k: {
    id: "pack_4k",
    name: "Pack Croissance",
    badge: "12.5% d'économie",
    credits: 4_000,
    priceEur: 35,
    unitPriceEurPerThousand: 8.75,
    savingsPercent: 12.5,
    popular: true,
    description: "Recharge recommandée pour l'usage quotidien des commerciaux et gestionnaires.",
    stripePriceEnvVar: "STRIPE_PRICE_PACK_4K",
  },
  pack_10k: {
    id: "pack_10k",
    name: "Pack Pro Business",
    badge: "20% d'économie",
    credits: 10_000,
    priceEur: 80,
    unitPriceEurPerThousand: 8.00,
    savingsPercent: 20,
    // « déploiement d'assistants Gems métier » retiré : la fonction n'existait
    // pas — galerie inatteignable, aucun stockage serveur. On la vendait.
    description: "Conçu pour les équipes qui sollicitent l'assistant tous les jours.",
    stripePriceEnvVar: "STRIPE_PRICE_PACK_10K",
  },
  pack_30k: {
    id: "pack_30k",
    name: "Pack Enterprise",
    badge: "33% d'économie",
    credits: 30_000,
    priceEur: 200,
    unitPriceEurPerThousand: 6.67,
    savingsPercent: 33,
    description: "Recharge volumétrique haute performance pour les entreprises et comptes à forte activité.",
    stripePriceEnvVar: "STRIPE_PRICE_PACK_30K",
  },
};

export function getCreditPack(id: string): CreditPack | null {
  return CREDIT_PACKS[id as CreditPackId] ?? null;
}

export function getStripePriceIdForPack(packId: CreditPackId): string | null {
  const pack = CREDIT_PACKS[packId];
  if (!pack) return null;
  return process.env[pack.stripePriceEnvVar] ?? null;
}
