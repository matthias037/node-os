"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CLE_PILE, apresNavigation } from "@/lib/navigation/historique";

/**
 * Tient la liste des pages vues dans CET onglet, pour le bouton « Retour »
 * (`lib/navigation/historique.ts`). Ne rend rien.
 *
 * ⚠️  `sessionStorage` peut être refusé (navigation privée, stockage bloqué) :
 *     chaque accès est protégé, et le bouton retombe alors sur la page parente.
 */
export function SuiviNavigation() {
  const chemin = usePathname();
  const parametres = useSearchParams();
  const page = parametres.size > 0 ? `${chemin}?${parametres.toString()}` : chemin;

  useEffect(() => {
    try {
      const pile = JSON.parse(sessionStorage.getItem(CLE_PILE) ?? "[]") as unknown;
      const actuelle = Array.isArray(pile) ? pile.filter((p): p is string => typeof p === "string") : [];
      sessionStorage.setItem(CLE_PILE, JSON.stringify(apresNavigation(actuelle, page)));
    } catch {
      // Stockage indisponible : le bouton remontera à la page parente.
    }
  }, [page]);

  return null;
}

/** Lit la pile, ou une pile vide si le stockage est indisponible. */
export function lirePile(): string[] {
  try {
    const pile = JSON.parse(sessionStorage.getItem(CLE_PILE) ?? "[]") as unknown;
    return Array.isArray(pile) ? pile.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}
