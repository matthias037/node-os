"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Une préférence de navigation gardée dans CE navigateur (26/10/2026) : groupes
 * du menu repliés, écrans épinglés, documents récents.
 *
 * ⚠️  Des commodités, jamais des données : un navigateur privé, un autre poste
 *     ou un stockage refusé repartent des valeurs par défaut, sans erreur.
 *     Chaque accès est donc protégé, et l'écran rendu côté serveur voit
 *     toujours le défaut (`getServerSnapshot`).
 */

const EVENEMENT = "nodeos-preference";

function lireBrut(cle: string): string | null {
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}

function abonner(rappel: () => void): () => void {
  window.addEventListener("storage", rappel);
  window.addEventListener(EVENEMENT, rappel);
  return () => {
    window.removeEventListener("storage", rappel);
    window.removeEventListener(EVENEMENT, rappel);
  };
}

// Une valeur relue par chaîne brute : `useSyncExternalStore` exige le MÊME
// objet tant que rien n'a changé, sinon il rend en boucle.
const cache = new Map<string, { brut: string | null; valeur: unknown }>();

export function usePreferenceLocale<T>(cle: string, lire: (brut: unknown) => T, defaut: T): [T, (v: T) => void] {
  const instantane = useCallback(() => {
    const brut = lireBrut(cle);
    const connu = cache.get(cle);
    if (connu && connu.brut === brut) return connu.valeur as T;
    let valeur: T = defaut;
    if (brut !== null) {
      try {
        valeur = lire(JSON.parse(brut));
      } catch {
        valeur = defaut;
      }
    }
    cache.set(cle, { brut, valeur });
    return valeur;
  }, [cle, lire, defaut]);

  const valeur = useSyncExternalStore(abonner, instantane, () => defaut);

  const ecrire = useCallback(
    (v: T) => {
      try {
        localStorage.setItem(cle, JSON.stringify(v));
      } catch {
        // Stockage refusé : la préférence vaut le temps de la page.
      }
      window.dispatchEvent(new Event(EVENEMENT));
    },
    [cle],
  );

  return [valeur, ecrire];
}

/** Écrit sans hook (depuis un effet qui note un document ouvert). */
export function ecrirePreference(cle: string, valeur: unknown): void {
  try {
    localStorage.setItem(cle, JSON.stringify(valeur));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENEMENT));
}

export function lirePreference(cle: string): unknown {
  const brut = lireBrut(cle);
  if (brut === null) return null;
  try {
    return JSON.parse(brut);
  } catch {
    return null;
  }
}

export const CLES = {
  ouverts: "nodeos_erp_menu_ouverts",
  epingles: "nodeos_erp_menu_epingles",
  recents: "nodeos_erp_recents",
} as const;

export function listeDeTextes(brut: unknown): string[] {
  return Array.isArray(brut) ? brut.filter((x): x is string => typeof x === "string").slice(0, 50) : [];
}
