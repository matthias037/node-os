"use client";

import { useEffect, useState } from "react";

/** La même famille de courbe que les jetons de mouvement du CSS. */
function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function mouvementReduit(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface Course {
  de: number;
  vers: number;
  progres: number;
}

const position = (c: Course) => c.de + (c.vers - c.de) * easeOut(c.progres);

/**
 * Une valeur qui GLISSE vers sa cible au lieu de sauter : 105 € → 166 € défile
 * en un quart de seconde quand le curseur des tarifs bouge.
 *
 * ── Pourquoi pas `useCountUp` ──────────────────────────────────────────────
 *
 * `useCountUp` repart de ZÉRO à chaque nouvelle cible. Un curseur qu'on fait
 * glisser change de cible trente fois par seconde : le prix clignoterait entre
 * 0 et sa valeur. Ici, chaque course part de la valeur AFFICHÉE à l'instant du
 * changement, où qu'en soit la précédente.
 *
 * `prefers-reduced-motion` : la cible, tout de suite. Au rendu serveur, la
 * cible aussi — l'état de départ est l'état d'arrivée.
 */
export function useValeurAnimee(cible: number, duree = 240): number {
  const [course, setCourse] = useState<Course>({ de: cible, vers: cible, progres: 1 });

  useEffect(() => {
    if (mouvementReduit()) return;
    let frame = 0;
    let debut: number | null = null;
    const pas = (maintenant: number) => {
      if (debut === null) {
        debut = maintenant;
        // Déjà arrivé (premier montage) : on garde l'objet, React n'affiche rien de neuf.
        setCourse((c) => (c.vers === cible && c.progres === 1 ? c : { de: position(c), vers: cible, progres: 0 }));
      } else {
        const progres = Math.min(1, (maintenant - debut) / duree);
        setCourse((c) => (c.vers === cible && c.progres === 1 ? c : { ...c, progres }));
        if (progres >= 1) return;
      }
      frame = requestAnimationFrame(pas);
    };
    frame = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(frame);
  }, [cible, duree]);

  if (mouvementReduit()) return cible;
  return position(course);
}
