"use client";

import { useState } from "react";

/**
 * L'avatar d'une personne : sa photo si elle en a une, ses initiales sinon.
 *
 * L'image se charge depuis notre route ; si elle manque (404) ou échoue, les
 * initiales reprennent la place — sans clignotement : elles sont dessinées
 * dessous, l'image les recouvre quand elle arrive.
 */
export function Avatar({
  src,
  initiales,
  libelle,
  className = "size-9 text-xs",
}: {
  /** `null` ou `undefined` : pas de photo connue, initiales seules. */
  src?: string | null;
  initiales: string;
  /** Le nom de la personne, pour les lecteurs d'écran. */
  libelle: string;
  /** Taille et corps de texte : `size-9 text-xs`, `size-14 text-lg`… */
  className?: string;
}) {
  const [cassee, setCassee] = useState<string | null>(null);
  const montrer = Boolean(src) && cassee !== src;

  return (
    <span
      role="img"
      aria-label={libelle}
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent-soft font-semibold text-accent-strong ${className}`}
    >
      <span aria-hidden="true">{initiales}</span>
      {montrer ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src ?? undefined}
          alt=""
          className="absolute inset-0 size-full object-cover"
          onError={() => setCassee(src ?? null)}
        />
      ) : null}
    </span>
  );
}
