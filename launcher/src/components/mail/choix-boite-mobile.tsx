"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Inbox } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";

/**
 * Le choix de la boîte et de la vue, sur téléphone et tablette.
 *
 * ── Le défaut qu'il ferme ───────────────────────────────────────────────────
 *
 * Le rail des boîtes est masqué sous 1024 px — la liste des messages est ce
 * qu'on vient voir. Mais rien ne le remplaçait : depuis un téléphone, on ne
 * pouvait ni changer de boîte, ni ouvrir « Messages suivis » ou la corbeille.
 * Ce bouton ouvre le MÊME rail, rendu par la page et passé ici en `children`,
 * dans un panneau latéral.
 *
 * ── Fermeture ───────────────────────────────────────────────────────────────
 *
 * Le rail est fait de liens : choisir une boîte change l'adresse. Le panneau
 * se ferme donc dès que l'adresse change — remise à zéro PENDANT LE RENDU, le
 * même motif que `PanneauHistorique` : un `setState` dans un effet peindrait
 * le panneau ouvert un rendu de trop.
 */
export function ChoixBoiteMobile({ children }: { children: ReactNode }) {
  const chemin = usePathname();
  const params = useSearchParams();
  const cle = `${chemin}?${params.toString()}`;

  const [ouvert, setOuvert] = useState(false);
  const [cleVue, setCleVue] = useState(cle);
  if (cle !== cleVue) {
    setCleVue(cle);
    setOuvert(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink lg:hidden"
      >
        <Inbox className="size-4" />
        <span className="hidden sm:inline">Boîtes</span>
      </button>
      <Sheet open={ouvert} onClose={() => setOuvert(false)} title="Boîtes et vues">
        {/* Le rail attend d'être sur fond `sidebar` et sans marge : on lui
            rend ses conditions. */}
        <div className="-m-5 min-h-full bg-sidebar">{children}</div>
      </Sheet>
    </>
  );
}
