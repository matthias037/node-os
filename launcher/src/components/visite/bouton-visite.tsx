"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";

import { suiviDesVisites } from "@/components/visite/suivi-client";
import { demanderVisite } from "@/components/visite/visite-guidee";
import { visitesDuLogiciel } from "@/config/visites";

/**
 * « Visite guidée » — refaire la visite du logiciel où l'on se trouve.
 *
 * Une visite ne se propose d'elle-même qu'une fois. Ce bouton est la réponse à
 * « et si je veux la revoir ? » : il vit en haut de la barre de chaque
 * logiciel, sous « Tous mes logiciels », là où l'on cherche de l'aide.
 *
 * Absent quand il ne servirait à rien : sur un écran sans visite, et tant que
 * les visites sont fermées à cet espace — un bouton qui ne fait rien n'a pas à
 * s'afficher.
 *
 * Un logiciel de gestion a DEUX visites depuis le 12/10/2026 — son geste, puis
 * son assistant. Le bouton déplie alors leurs titres : on revoit celle qu'on
 * veut, pas forcément la première.
 */
export function BoutonVisite({
  onLance,
  compact = false,
}: {
  /** Appelé au clic, avant la visite : la barre mobile s'en sert pour se refermer. */
  onLance?: () => void;
  /** Dans un bandeau étroit : l'icône seule sur un petit écran. */
  compact?: boolean;
}) {
  const chemin = usePathname();
  const [ouvert, setOuvert] = useState(false);
  /** Les titres sont dépliés : seulement quand il y a un choix à faire. */
  const [choix, setChoix] = useState(false);

  useEffect(() => {
    let annule = false;
    void suiviDesVisites().then((recu) => {
      if (!annule) setOuvert(recu !== null);
    });
    return () => {
      annule = true;
    };
  }, []);

  const visites = visitesDuLogiciel(chemin);
  if (!ouvert || visites.length === 0) return null;

  const lancer = (id: string) => {
    setChoix(false);
    onLance?.();
    demanderVisite(id);
  };
  const seule = visites.length === 1 ? visites[0] : null;

  return (
    <div>
      <button
        type="button"
        onClick={() => (seule ? lancer(seule.id) : setChoix((c) => !c))}
        title={seule ? seule.titre : "Choisir une visite"}
        aria-expanded={seule ? undefined : choix}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
      >
        <Compass className="size-4 shrink-0" />
        <span className={compact ? "hidden sm:inline" : undefined}>Visite guidée</span>
      </button>
      {!seule && choix ? (
        <ul className="animate-fade mb-1 ml-[1.375rem] space-y-0.5 border-l border-line pl-2">
          {visites.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => lancer(v.id)}
                className="block w-full rounded-lg px-3 py-1.5 text-left text-[13px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                {v.titre}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
