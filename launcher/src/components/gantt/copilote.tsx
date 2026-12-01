"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant des projets.
 *
 * Il lit les projets, les tâches et les feuilles de temps, crée et met à jour
 * les tâches — des fiches internes, qu'il écrit sans demander — et dit ce qui
 * est en retard à la date du jour, qu'il connaît.
 *
 * ⚠️  `prefixe` vaut « gantt » et NE SE CHANGE PAS.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "gantt",
  titre: "Assistant Projets",
  suggestions: [
    "Quelles tâches sont en retard ?",
    "Fais le point sur les projets en cours",
    "Qu'est-ce qui arrive à échéance cette semaine ?",
  ],
  suggestionsFiche: ["Où en est ce projet ?", "Crée une tâche sur cette fiche pour demain"],
};

export function CopiloteGantt({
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
