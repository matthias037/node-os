"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant du CRM.
 *
 * ── Ce qu'il fait depuis le 01/10/2026 ─────────────────────────────────────
 *
 * Il passe par la boucle d'outils de l'Atelier : il CHERCHE la fiche qu'on lui
 * nomme parmi toutes les pistes, lit ses notes et ses échanges, crée et modifie
 * les fiches, importe un tableau de prospects, convertit une piste en affaire,
 * prépare ou envoie un message. Les suggestions disent donc enfin ce qu'on
 * attend d'un assistant de CRM — elles étaient réduites à « ouvre un écran »,
 * parce que l'ancien ne lisait rien.
 *
 * ⚠️  `prefixe` vaut « crm » et NE SE CHANGE PAS : c'est le logiciel dont cet
 *     assistant a les outils et le forfait, et le module sous lequel ses
 *     anciennes conversations restent rangées.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "crm",
  titre: "Assistant CRM",
  // Vérifiées sur un vrai site : chacune aboutit à une réponse tirée des
  // données, pas à un « je n'ai pas accès ».
  suggestions: [
    "Quelles pistes n'ont pas bougé depuis 15 jours ?",
    "Fais le point sur mes affaires en cours et leur montant",
    "Importe en pistes le tableau que je joins",
  ],
  suggestionsFiche: [
    "Résume cette fiche et ce qu'on s'est dit",
    "Prépare un message de relance pour cette fiche",
    "Crée une relance pour la semaine prochaine sur cette fiche",
  ],
};

export function CopiloteCrm({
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
