"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Coins, GraduationCap, Home, LayoutDashboard, LayoutGrid, Menu, Settings, SlidersHorizontal, X } from "lucide-react";
import { BarreMobile, type ElementBarreMobile } from "@/components/ui/barre-mobile";
import { Sidebar, SidebarContent } from "@/components/shell/sidebar";
import { titleForPath } from "@/components/shell/nav.config";
import { UserMenu } from "@/components/shell/user-menu";
import { BoutonRetour } from "@/components/navigation/bouton-retour";
import type { PlanId } from "@/config/plans";

/** Les quatre destinations de l'OS qu'on ouvre le plus, à un appui du pouce. */
const RACCOURCIS: ElementBarreMobile[] = [
  { href: "/dashboard", libelle: "Tableau", icone: LayoutDashboard, exact: true },
  { href: "/apps", libelle: "Logiciels", icone: LayoutGrid, exact: true },
  { href: "/ia/cours", libelle: "Formations", icone: GraduationCap },
  { href: "/settings", libelle: "Réglages", icone: Settings },
];

export function Shell({
  children,
  plan,
}: {
  children: React.ReactNode;
  /** Forfait du tenant, résolu côté serveur par le layout. */
  plan: PlanId;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="min-h-screen">
      <Sidebar plan={plan} />

      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Fermer la navigation"
            onClick={() => setMobileNavOpen(false)}
            className="animate-fade absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm"
          />
          <div className="animate-slide-in-left absolute inset-y-0 left-0 w-[min(16rem,86vw)] overflow-y-auto overscroll-contain border-r border-line bg-sidebar pb-[env(safe-area-inset-bottom,0px)]">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="absolute right-3 top-4 grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-ink"
              aria-label="Fermer"
            >
              <X className="size-4" />
            </button>
            <SidebarContent plan={plan} onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-canvas/85 px-4 backdrop-blur-md lg:px-8">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="grid size-10 place-items-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink lg:hidden"
            aria-label="Ouvrir la navigation"
          >
            <Menu className="size-4" />
          </button>

          {/* « Retour » (19/10/2026) : « Mes règles de tri » ouvert depuis la
              messagerie y ramène, sans repasser par l'accueil. */}
          <Suspense fallback={null}>
            <BoutonRetour compact />
          </Suspense>

          <h1 className="text-base font-semibold tracking-tight text-ink">
            {titleForPath(pathname)}
          </h1>

          <div className="ml-auto flex items-center gap-2">
            {/* TODO: pointer vers le portail de facturation une fois disponible. */}
            <a
              href="/settings/billing"
              data-visite="accueil-credits"
              className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              <Coins className="size-3.5 text-accent" />
              <span className="hidden sm:inline">Acheter des crédits</span>
              <span className="sm:hidden">Crédits</span>
            </a>

            <Link
              href="/settings"
              aria-label="Personnaliser"
              title="Personnaliser"
              className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <SlidersHorizontal className="size-4" />
            </Link>

            <Link
              href="/apps"
              aria-label="Accueil"
              title="Accueil"
              className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Home className="size-4" />
            </Link>

            <UserMenu />
          </div>
        </header>

        {/* Le bas réserve la hauteur de la barre de raccourcis mobile. */}
        <main className="px-4 pt-8 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:px-8 lg:pb-8">{children}</main>
      </div>

      <BarreMobile elements={RACCOURCIS} onMenu={() => setMobileNavOpen(true)} visite="accueil-barre" />
    </div>
  );
}
