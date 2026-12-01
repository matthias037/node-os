"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant des sessions IA.
 *
 * Il lit le compte-rendu et la transcription des sessions que la personne peut
 * consulter — un coffre reste un coffre, pour lui comme pour la page — et en
 * tire ce qu'on lui demande : un résumé, les décisions, des tâches.
 *
 * ⚠️  `prefixe` vaut « sessions » et NE SE CHANGE PAS.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "sessions",
  titre: "Assistant Sessions",
  suggestions: [
    "Quelles sont mes dernières sessions ?",
    "Qu'est-ce qui a été décidé dans ma dernière réunion ?",
  ],
  suggestionsFiche: [
    "Résume cette réunion en cinq lignes",
    "Quelles actions sont à mener, et par qui ?",
    "Crée les tâches décidées dans cette réunion",
  ],
};

export function CopiloteSessions({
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
