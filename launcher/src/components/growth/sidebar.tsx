"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, Library, Menu, Send, X } from "lucide-react";
import { CompteurCredits } from "@/components/erp/compteur-credits";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { BarreMobile, type ElementBarreMobile } from "@/components/ui/barre-mobile";

/**
 * Barre latérale de NØDE Growth Engine — même structure que les autres
 * logiciels : créer d'abord, consulter ensuite.
 */

const RACCOURCIS: ElementBarreMobile[] = [
  { href: "/growth", libelle: "Accueil", icone: LayoutDashboard, exact: true },
  { href: "/growth/toutes", libelle: "Relances", icone: Library, exact: true },
  { href: "/growth/nouvelle", libelle: "Mode expert", icone: Send },
];

export function SidebarGrowth() {
  const [ouverteMobile, setOuverteMobile] = useState(false);

  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur-md print:hidden lg:hidden">
        <button
          type="button"
          onClick={() => setOuverteMobile(true)}
          aria-label="Ouvrir le menu"
          className="grid size-10 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Menu className="size-5" />
        </button>
        <Marque />
      </div>

      {ouverteMobile ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={() => setOuverteMobile(false)}
            className="animate-fade absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm"
          />
          <div className="animate-slide-in-left absolute inset-y-0 left-0 w-[min(18rem,86vw)] overflow-y-auto overscroll-contain border-r border-line bg-sidebar pb-[env(safe-area-inset-bottom,0px)]">
            <Contenu onNavigue={() => setOuverteMobile(false)} avecFermeture />
          </div>
        </div>
      ) : null}

      <aside className="hidden w-64 shrink-0 border-r border-line bg-sidebar lg:block">
        <Contenu />
      </aside>

      <BarreMobile elements={RACCOURCIS} onMenu={() => setOuverteMobile(true)} />
    </>
  );
}

function Marque() {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-6 shrink-0" />
      <span className="text-[15px] font-semibold tracking-tight text-ink">NØDE Growth Engine</span>
    </span>
  );
}

function Contenu({ onNavigue, avecFermeture = false }: { onNavigue?: () => void; avecFermeture?: boolean }) {
  const chemin = usePathname();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <Marque />
        {avecFermeture ? (
          <button
            type="button"
            onClick={onNavigue}
            aria-label="Fermer"
            className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <CompteurCredits />
      <RetourAuHub onNavigue={onNavigue} />
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        <Lien href="/growth" libelle="Accueil" icone={LayoutDashboard} actif={chemin === "/growth"} onNavigue={onNavigue} />
        <Lien href="/growth/nouvelle" libelle="Nouvelle séquence" icone={Send} actif={chemin.startsWith("/growth/nouvelle")} onNavigue={onNavigue} />
        <Lien href="/growth/toutes" libelle="Toutes les séquences" icone={Library} actif={chemin === "/growth/toutes"} onNavigue={onNavigue} />
      </nav>
    </div>
  );
}

function Lien({
  href, libelle, icone: Icone, actif, onNavigue,
}: {
  href: string; libelle: string; icone: React.ComponentType<{ className?: string }>; actif: boolean; onNavigue?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigue}
      aria-current={actif ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
        actif ? "bg-accent-soft font-medium text-accent" : "text-ink-muted hover:bg-surface-hover hover:text-ink"
      }`}
    >
      <Icone className="size-4 shrink-0" />
      <span className="truncate">{libelle}</span>
    </Link>
  );
}
