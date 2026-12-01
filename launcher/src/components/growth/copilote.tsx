"use client";

import { Copilote, type ProfilCopilote } from "@/components/ia/copilote";

/**
 * L'assistant marketing — dans Growth Engine.
 *
 * ── Ce qu'il a de plus que les autres ──────────────────────────────────────
 *
 * Il CHERCHE SUR LE WEB ce qui n'est pas encore dans l'entreprise — des
 * journaux, des prescripteurs, des entreprises d'un métier et d'une ville —,
 * lit leurs pages, en fait des pistes du CRM et leur écrit. Chaque adresse
 * qu'il utilise est écrite sur une page qu'il a lue, et la carte d'accord
 * montre laquelle.
 *
 * ⚠️  Les suggestions DISENT ce que la personne veut présenter : sans cela,
 *     l'assistant doit le demander — c'est voulu, il n'invente pas un
 *     argumentaire — et le premier essai finirait sur une question.
 *
 * ⚠️  `prefixe` vaut « growth » et NE SE CHANGE PAS : c'est le logiciel dont cet
 *     assistant a les outils et le forfait.
 */
const PROFIL: ProfilCopilote = {
  prefixe: "growth",
  titre: "Assistant marketing",
  // Chercher, juger de la pertinence, écrire à des inconnus : c'est le travail
  // où un modèle plus fort change le plus de choses. Pris par défaut dès que le
  // compte du fournisseur le sert ; « Standard » sinon, sans rien afficher.
  niveauParDefaut: "fort",
  suggestions: [
    "Trouve les journaux locaux autour de ma ville et leur adresse de rédaction",
    "Trouve dix entreprises d'un métier autour d'une ville, et crée les pistes",
    "Quelles pistes n'ont jamais été contactées ? Prépare-leur un premier message",
  ],
};

export function CopiloteGrowth({
  ecransRetires = [],
  basesAutorisees = [],
}: {
  ecransRetires?: readonly string[];
  basesAutorisees?: readonly string[];
} = {}) {
  return <Copilote profil={PROFIL} ecransRetires={ecransRetires} basesAutorisees={basesAutorisees} />;
}
