"use client";

import { useSyncExternalStore } from "react";
import { estApplicationBureau } from "@/config/bureau";

const sansAbonnement = () => () => {};

/**
 * Vrai quand l'écran est affiché dans l'application de bureau.
 *
 * Même mécanique que `useMedia` : le cliché serveur vaut `false`. Le rendu
 * serveur montre donc les invitations à installer, et le navigateur les retire
 * à l'hydratation s'il s'agit de l'application. L'inverse — les masquer par
 * défaut — les rendrait absentes du premier rendu pour tous les autres, qui
 * sont l'immense majorité.
 *
 * Aucun abonnement : l'agent utilisateur ne change pas pendant la session.
 */
export function useApplicationBureau(): boolean {
  return useSyncExternalStore(
    sansAbonnement,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );
}
