"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";

/**
 * Couleurs de marque — volontairement en dur.
 *
 * Un logo ne se re-thème pas : il doit rester identique quel que soit le fond
 * ou une éventuelle évolution des tokens. C'est la seule exception à la règle
 * « pas de hex hors de globals.css ».
 */
const RING = "#525252";
const SLASH = "#e56e6e";

/**
 * Marque NØDE : un anneau gris traversé par une barre diagonale corail.
 *
 * L'anneau est interrompu de part et d'autre de la barre. La coupure est
 * obtenue par un masque plutôt que par deux arcs, pour que les extrémités
 * soient tranchées *parallèlement* à la diagonale et non radialement.
 */
export function NodeMark({ className }: { className?: string }) {
  // useId peut contenir des caractères invalides dans un url(#...) ; on ne
  // garde que ce qui est sûr, et on préfixe pour rester lisible dans le DOM.
  const maskId = `node-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg
      viewBox="0 0 100 100"
      role="img"
      aria-label="NØDE"
      className={cn("shrink-0", className)}
    >
      <mask
        id={maskId}
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="100"
        height="100"
      >
        <rect width="100" height="100" fill="#fff" />
        {/* Plus épaisse que la barre visible : la différence fait le jour. */}
        <line
          x1="11"
          y1="89"
          x2="89"
          y2="11"
          stroke="#000"
          strokeWidth="21"
          strokeLinecap="round"
        />
      </mask>

      <circle
        cx="50"
        cy="50"
        r="37"
        fill="none"
        stroke={RING}
        strokeWidth="13"
        mask={`url(#${maskId})`}
      />

      <line
        x1="11"
        y1="89"
        x2="89"
        y2="11"
        stroke={SLASH}
        strokeWidth="13"
        strokeLinecap="round"
      />
    </svg>
  );
}
