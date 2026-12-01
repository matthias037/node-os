"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant de la gestion.
 *
 * Il lit les devis, les commandes, les factures et les paiements avec les
 * droits de la personne, compte et additionne par la base (jamais de tête), et
 * prépare un document comme l'écran le ferait — TVA comprise. Un devis ou une
 * facture ne sont créés qu'après accord.
 *
 * ⚠️  `prefixe` vaut « erp » et NE SE CHANGE PAS.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "erp",
  titre: "Assistant Gestion",
  suggestions: [
    "Quelles factures sont en retard de paiement ?",
    "Combien ai-je facturé ce mois-ci ?",
    "Quels devis attendent encore une réponse ?",
  ],
  suggestionsFiche: [
    "Résume ce document",
    "Qu'a-t-on échangé avec ce client à ce sujet ?",
    "Prépare un message de relance pour ce document",
  ],
};

export function CopiloteErp({
  ecransRetires = [],
  basesAutorisees = [],
}: {
  ecransRetires?: readonly string[];
  basesAutorisees?: readonly string[];
} = {}) {
  return (
    <Copilote
      profil={PROFIL}
      ecransRetires={ecransRetires}
      basesAutorisees={basesAutorisees}
    />
  );
}
