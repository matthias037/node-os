"use client";

import { useCallback, useEffect, useState } from "react";
import type { Origine } from "@/lib/atelier/logiciels";
import type { Constat } from "@/lib/veille/types";
import { DONNEES_MODIFIEES } from "@/lib/donnees-modifiees";

/**
 * Les constats de la veille, pour l'écran.
 *
 * ── Quand ils sont lus ────────────────────────────────────────────────────
 *
 * Une fois à l'arrivée dans le logiciel, PAS à chaque page : l'assistant vit
 * dans le gabarit, qui reste monté d'un écran à l'autre. Et un instant après le
 * rendu — ce que la personne est venue faire passe avant ce qu'on a à lui dire.
 *
 * Le serveur garde le résultat cinq minutes : rouvrir le panneau ne refait pas
 * les requêtes. Ils sont relus quand l'assistant vient d'écrire — une relance
 * envoyée fait baisser le compte des factures à relancer.
 *
 * Un échec est SILENCIEUX : la veille est un plus, jamais une condition.
 */
export function useConstats(origine: Origine, actif = true): { constats: Constat[]; relire: () => void } {
  const [constats, setConstats] = useState<Constat[]>([]);

  const relire = useCallback(() => {
    fetch(`/api/atelier/veille?origine=${encodeURIComponent(origine)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { constats?: Constat[] } | null) => {
        if (Array.isArray(c?.constats)) setConstats(c.constats);
      })
      .catch(() => {
        /* silence volontaire */
      });
  }, [origine]);

  useEffect(() => {
    if (!actif) return;
    const attente = window.setTimeout(relire, 1200);
    window.addEventListener(DONNEES_MODIFIEES, relire);
    return () => {
      window.clearTimeout(attente);
      window.removeEventListener(DONNEES_MODIFIEES, relire);
    };
  }, [actif, relire]);

  return { constats, relire };
}
