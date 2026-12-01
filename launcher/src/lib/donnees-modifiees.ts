"use client";

import { useEffect } from "react";

/**
 * « Les données viennent de changer » — dit aux écrans ouverts.
 *
 * ── Le défaut que ce signal ferme ──────────────────────────────────────────
 *
 * L'assistant vit dans le gabarit du logiciel, à côté de l'écran. Quand il crée
 * une piste ou change l'état d'une affaire, la liste et la fiche affichées
 * derrière lui montraient encore l'ancienne valeur : il fallait recharger la
 * page pour voir ce qu'il venait de faire, et l'on doutait qu'il l'ait fait.
 *
 * Les écrans lisent leurs données depuis le navigateur ; ils ne peuvent pas
 * savoir qu'une écriture a eu lieu côté serveur. Le panneau le leur dit, et
 * chacun relit ce qu'il affiche.
 */
export const DONNEES_MODIFIEES = "nodeos:donnees-modifiees";

export function signalerDonneesModifiees(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DONNEES_MODIFIEES));
}

/** Relit l'écran quand un agent vient d'écrire. `recharger` doit être stable. */
export function useDonneesModifiees(recharger: () => void): void {
  useEffect(() => {
    const surSignal = () => recharger();
    window.addEventListener(DONNEES_MODIFIEES, surSignal);
    return () => window.removeEventListener(DONNEES_MODIFIEES, surSignal);
  }, [recharger]);
}
