"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant de la messagerie.
 *
 * Il lit les messages des boîtes que la personne relève — avec la même
 * visibilité que l'écran, jamais plus —, retrouve la fiche d'un correspondant,
 * et prépare une réponse : un brouillon qu'elle relit et envoie elle-même, ou
 * un envoi qu'elle valide.
 *
 * ⚠️  `prefixe` vaut « mail » et NE SE CHANGE PAS.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "mail",
  titre: "Assistant Messagerie",
  suggestions: [
    "Quels messages reçus cette semaine attendent une réponse ?",
    "Cherche les messages de …",
    "Prépare un message pour …",
  ],
  // Un message est ouvert : c'est presque toujours pour cela qu'on ouvre le panneau.
  suggestionsFiche: [
    "Résume ce message",
    "Prépare une réponse à ce message",
    "Crée une tâche à partir de ce message",
  ],
};

export function CopiloteMail({
  ecransRetires = [],
  basesAutorisees = [],
}: {
  ecransRetires?: readonly string[];
  basesAutorisees?: readonly string[];
} = {}) {
  return (
    <Copilote
      barreMobile={false}
      profil={PROFIL}
      ecransRetires={ecransRetires}
      basesAutorisees={basesAutorisees}
    />
  );
}
