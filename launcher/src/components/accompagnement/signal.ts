"use client";

import { useSyncExternalStore } from "react";

/**
 * Ce que le reste de l'écran sait de l'accompagnement : est-il proposé à cette
 * personne, et comment le rouvrir.
 *
 * La fenêtre (`accompagnement.tsx`) est montée une fois, à la racine ; le menu
 * de l'utilisateur vit ailleurs. Il n'affiche son entrée « Accompagnement » que
 * si la fenêtre l'a annoncée disponible — un bouton qui ne ferait rien n'a pas
 * à s'afficher — et la rouvre par un événement.
 */

const OUVRIR = "nodeos:accompagnement";

let disponible = false;
const abonnes = new Set<() => void>();

export function annoncerDisponible(v: boolean): void {
  if (v === disponible) return;
  disponible = v;
  abonnes.forEach((f) => f());
}

export function useAccompagnementDisponible(): boolean {
  return useSyncExternalStore(
    (f) => {
      abonnes.add(f);
      return () => abonnes.delete(f);
    },
    () => disponible,
    () => false,
  );
}

/** Rouvre la fenêtre — en pause, terminée, ou déjà ouverte : elle s'affiche. */
export function ouvrirAccompagnement(): void {
  window.dispatchEvent(new CustomEvent(OUVRIR));
}

export function surOuverture(f: () => void): () => void {
  window.addEventListener(OUVRIR, f);
  return () => window.removeEventListener(OUVRIR, f);
}
