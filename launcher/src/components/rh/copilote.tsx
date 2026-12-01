"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant des ressources humaines.
 *
 * Il lit les salariés, les congés, les présences et les notes de frais que la
 * personne a le droit de voir. Ce qui engage quelqu'un — un congé, une fiche de
 * salarié, une note de frais — n'est écrit qu'après accord. Il ne touche pas à
 * la paie : le produit ne la montre pas, l'assistant non plus.
 *
 * ⚠️  `prefixe` vaut « rh » et NE SE CHANGE PAS.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "rh",
  titre: "Assistant RH",
  suggestions: [
    "Quelles demandes de congé attendent une réponse ?",
    "Qui est absent cette semaine ?",
    "Quelles notes de frais restent à traiter ?",
  ],
  suggestionsFiche: ["Résume cette fiche", "Quels congés cette personne a-t-elle posés cette année ?"],
};

export function CopiloteRh({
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
