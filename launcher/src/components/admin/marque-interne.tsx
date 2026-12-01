"use client";

import { useEffect } from "react";

import { marquerInterne } from "@/lib/audience/onglet";

/**
 * Marque ce navigateur comme celui de l'éditeur.
 *
 * L'espace d'exploitation vit sur la même adresse que le site public : qui
 * l'ouvre est forcément l'un de nous. Ses visites du site, ses inscriptions
 * d'essai et les refus qu'il provoque ne doivent pas entrer dans la mesure —
 * sur un site qui reçoit quatre visites par jour, elles en faisaient la moitié.
 *
 * Rien à afficher : le marquage se fait à l'ouverture de n'importe quelle page
 * de l'exploitation. Un autre appareil se marque en ouvrant une page du site
 * avec `?interne=1`, et se démarque avec `?interne=0`.
 */
export function MarqueInterne() {
  useEffect(() => {
    marquerInterne();
  }, []);
  return null;
}
