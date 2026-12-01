"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cibleDuRetour } from "@/lib/navigation/historique";
import { lirePile } from "@/components/navigation/suivi-navigation";

/**
 * « Retour » : la page d'avant dans cet onglet, sinon un cran au-dessus
 * (`lib/navigation/historique.ts`). Masqué à l'accueil d'un logiciel sans
 * page d'avant — il ferait doublon avec « Tous mes logiciels ».
 */
export function BoutonRetour({
  onNavigue,
  compact = false,
}: {
  onNavigue?: () => void;
  /** Dans un bandeau (la messagerie) plutôt qu'en tête d'une colonne. */
  compact?: boolean;
}) {
  const router = useRouter();
  const chemin = usePathname();
  const parametres = useSearchParams();
  const page = parametres.size > 0 ? `${chemin}?${parametres.toString()}` : chemin;
  // Calculé APRÈS le montage : `sessionStorage` n'existe pas au rendu serveur,
  // et un bouton qui change entre serveur et navigateur casse l'hydratation.
  const [cible, setCible] = useState<{ href: string; historique: boolean } | null>(null);

  useEffect(() => {
    // Un tour plus tard : `SuiviNavigation` a d'abord empilé la page actuelle.
    const t = setTimeout(() => setCible(cibleDuRetour(lirePile(), page)), 0);
    return () => clearTimeout(t);
  }, [page]);

  if (!cible || (!cible.historique && cible.href === "/apps")) return null;

  function revenir() {
    onNavigue?.();
    if (cible?.historique) router.back();
    else if (cible) router.push(cible.href);
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={revenir}
        title="Revenir à la page précédente"
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
      >
        <ArrowLeft className="size-4" />
        <span className="hidden sm:inline">Retour</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={revenir}
      title="Revenir à la page précédente"
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-ink transition-colors hover:bg-surface-hover"
    >
      <ArrowLeft className="size-4 shrink-0" />
      Retour
    </button>
  );
}
