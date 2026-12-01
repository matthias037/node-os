"use client";

import { useSyncExternalStore } from "react";

/**
 * Une requête média, lue comme un état React.
 *
 * ── Pourquoi `useSyncExternalStore` et non `useState` + `useEffect` ─────────
 *
 * Le serveur ne connaît pas la largeur de l'écran. Un `useState(matchMedia…)`
 * rendrait `true` chez le client et lèverait une erreur d'hydratation ; un
 * `useEffect` qui pose l'état après coup peindrait deux fois — et la règle
 * `react-hooks/set-state-in-effect` le refuse. `useSyncExternalStore` fournit
 * le cliché serveur (`false`) puis se réabonne au navigateur : une seule
 * source, pas de double rendu.
 *
 * ⚠️  Le cliché serveur vaut TOUJOURS `false`. Un composant qui s'en sert doit
 *     donc considérer `false` comme l'état « petit écran » pour ne rien
 *     casser : au premier rendu, le panneau flottant de l'assistant devient un
 *     panneau ancré, jamais l'inverse.
 */
export function useMedia(requete: string): boolean {
  return useSyncExternalStore(
    (rappel) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const media = window.matchMedia(requete);
      media.addEventListener("change", rappel);
      return () => media.removeEventListener("change", rappel);
    },
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(requete).matches : false),
    () => false,
  );
}

/** Vrai à partir de 1024 px — le seuil `lg` de toute l'application. */
export function useGrandEcran(): boolean {
  return useMedia("(min-width: 1024px)");
}
