"use client";

import { useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";

/**
 * Barre supérieure et tiroir, pour les logiciels qui n'ont pas de gabarit
 * partagé — l'atelier d'Autopilot, ses automatisations, les maquettes.
 *
 * ── Le défaut qu'il ferme ───────────────────────────────────────────────────
 *
 * Ces pages posaient une colonne latérale de 288 px à côté de leur contenu,
 * sans condition de largeur. Sur un téléphone de 390 px, il restait une
 * centaine de pixels pour lire une conversation : l'écran était inutilisable,
 * et rien ne le signalait puisqu'on ne l'ouvrait jamais depuis un téléphone.
 *
 * Le contenu de la colonne est rendu UNE fois par l'appelant et passé ici en
 * `children` : il s'affiche dans le tiroir sous 1024 px, l'appelant le montre
 * dans sa colonne au-delà. Deux emplacements, une seule source.
 *
 * ── Fermeture ───────────────────────────────────────────────────────────────
 *
 * Le tiroir se ferme quand on appuie sur un lien ou un bouton qu'il contient —
 * choisir une conversation doit la montrer, pas laisser le tiroir devant. Un
 * appui sur le vide ne ferme pas : ce serait un geste de défilement raté.
 */
export function TiroirMobile({
  titre,
  children,
  className = "",
}: {
  titre: ReactNode;
  children: ReactNode;
  /** Classes de la barre supérieure, pour suivre la palette de la page. */
  className?: string;
}) {
  const [ouvert, setOuvert] = useState(false);

  return (
    <>
      <div
        className={`sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b px-3 backdrop-blur-md lg:hidden ${className}`}
      >
        <button
          type="button"
          onClick={() => setOuvert(true)}
          aria-label="Ouvrir le menu"
          className="grid size-10 place-items-center rounded-lg text-current transition-colors hover:bg-black/5"
        >
          <Menu className="size-5" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">{titre}</div>
      </div>

      {ouvert ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={() => setOuvert(false)}
            className="animate-fade absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm"
          />
          <div
            className="animate-slide-in-left absolute inset-y-0 left-0 flex w-[min(18rem,86vw)] flex-col overflow-y-auto overscroll-contain border-r border-line bg-white pb-[env(safe-area-inset-bottom,0px)]"
            onClick={(e) => {
              const cible = e.target as HTMLElement;
              if (cible.closest("a, button")) setOuvert(false);
            }}
          >
            <button
              type="button"
              onClick={() => setOuvert(false)}
              aria-label="Fermer"
              className="absolute right-2 top-2 z-10 grid size-9 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <X className="size-4" />
            </button>
            {children}
          </div>
        </div>
      ) : null}
    </>
  );
}
