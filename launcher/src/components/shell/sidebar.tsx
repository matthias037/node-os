"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { CreditsBlock } from "@/components/credits/credits-block";
import { navSections } from "@/components/shell/nav.config";
import { APP_ICONS, apps } from "@/config/apps.config";
import { planMeets, type PlanId } from "@/config/plans";
import { cn } from "@/lib/cn";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-3 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
      {children}
    </p>
  );
}

/**
 * Collapsible list of apps separated into Logiciels Métier & Outils IA.
 *
 * ── Le filtrage par forfait est ici, et il manquait ──────────────────────────
 *
 * Cette liste ne filtrait que sur la catégorie et le statut, jamais sur
 * `requiredPlan`. Un tenant Freemium voyait donc MarketSeek, Autopilot et Growth
 * Engine — et pouvait cliquer — alors que le hub des applications les affichait
 * correctement comme « Forfait supérieur ».
 *
 * Les applications hors forfait sont simplement absentes de la barre latérale :
 * le hub est l'endroit qui montre ce qu'un forfait supérieur apporterait, une
 * barre de navigation n'a pas à proposer des liens inaccessibles.
 */
function PinnedApps({
  plan,
  onNavigate,
}: {
  plan: PlanId;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const allowed = apps.filter(
    (app) => app.status === "active" && planMeets(plan, app.requiredPlan),
  );
  const businessApps = allowed.filter((app) => app.category === "business_app");
  const aiTools = allowed.filter((app) => app.category === "ai_tool");

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink cursor-pointer"
      >
        Applications épinglées
        <ChevronDown
          className={cn("size-4 transition-transform", !open && "-rotate-90")}
        />
      </button>

      {open ? (
        <div className="mt-1 space-y-3 pl-2">
          {/* Groupe 1 : Logiciels Métier */}
          <div>
            <span className="block px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-faint">
              Logiciels Métier
            </span>
            <div className="space-y-0.5">
              {businessApps.map((app) => {
                const Icon = APP_ICONS[app.icon];
                return (
                  <a
                    key={app.id}
                    href={app.href}
                    onClick={onNavigate}
                    className="group flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm text-ink-muted transition-colors duration-200 hover:bg-surface-hover hover:text-ink"
                  >
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-md text-white transition-transform duration-200 ease-out group-hover:scale-110",
                        app.accentGradient,
                      )}
                    >
                      <Icon className="size-3" strokeWidth={2.5} />
                    </span>
                    {app.name}
                  </a>
                );
              })}
            </div>
          </div>

          {/* Séparateur visuel dans le menu latéral */}
          <div className="border-t border-line/60 my-1 mx-3" />

          {/* Groupe 2 : Outils IA */}
          <div>
            <span className="block px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-purple-600/90 font-semibold">
              Outils IA
            </span>
            <div className="space-y-0.5">
              {aiTools.map((app) => {
                const Icon = APP_ICONS[app.icon];
                return (
                  <a
                    key={app.id}
                    href={app.href}
                    onClick={onNavigate}
                    className="group flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm text-ink-muted transition-colors duration-200 hover:bg-surface-hover hover:text-ink"
                  >
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-md text-white transition-transform duration-200 ease-out group-hover:scale-110",
                        app.accentGradient,
                      )}
                    >
                      <Icon className="size-3" strokeWidth={2.5} />
                    </span>
                    {app.name}
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SidebarContent({
  plan,
  onNavigate,
}: {
  plan: PlanId;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Wordmark />
      </div>

      <div className="px-3 pb-1">
        <CreditsBlock />
      </div>

      <nav
        className="flex-1 overflow-y-auto px-3 pb-4"
        aria-label="Navigation principale"
      >
        {navSections.map((section, index) => (
          <div key={section.label}>
            <SectionLabel>{section.label}</SectionLabel>

            <div className="space-y-0.5">
              {section.items.map((item) => {
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-200",
                      active
                        ? "bg-accent-soft text-accent-strong"
                        : "text-ink-muted hover:bg-surface-hover hover:text-ink",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>

            {/* Pinned apps hang under the first section, next to "Applications". */}
            {index === 0 ? (
              <div className="mt-0.5">
                <PinnedApps plan={plan} onNavigate={onNavigate} />
              </div>
            ) : null}
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-line px-5 py-3">
        <p className="text-[11px] text-ink-faint">NØDE OS · v0.1</p>
      </div>
    </div>
  );
}

/** Fixed rail on desktop; the mobile drawer reuses SidebarContent. */
export function Sidebar({ plan }: { plan: PlanId }) {
  return (
    <aside data-visite="accueil-navigation" className="fixed inset-y-0 left-0 hidden w-64 border-r border-line bg-sidebar/70 backdrop-blur-xl lg:block">
      <SidebarContent plan={plan} />
    </aside>
  );
}
