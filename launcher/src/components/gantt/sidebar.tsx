"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, Menu, Users, X } from "lucide-react";
import { POLES_GANTT, RESSOURCES_GANTT } from "@/config/gantt";
import { CompteurCredits } from "@/components/erp/compteur-credits";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { BarreMobile, type ElementBarreMobile } from "@/components/ui/barre-mobile";

/**
 * Barre de navigation des Projets.
 *
 * ── Pourquoi une barre propre aux Projets ─────────────────────────────────────
 *
 * Le gabarit `(shell)` porte déjà une barre latérale : forfait, crédits, liste
 * des logiciels. Elle a du sens dans l'OS, aucun à l'intérieur d'un logiciel —
 * et deux barres côte à côte, c'est ce qui rend le Desk de Frappe illisible.
 *
 * Les Projets ont donc la leur, en deux pôles : Planning et Suivi du temps.
 * Même structure que l'ERP et le RH — passer d'un logiciel à l'autre ne doit
 * rien demander de nouveau.
 */

const ORDRE_POLES = ["planning", "suivi", "reglages"] as const;

export function SidebarGantt({ refusees = [], estDirigeant = false }: { refusees?: string[]; estDirigeant?: boolean }) {
  const [ouverteMobile, setOuverteMobile] = useState(false);
  // `Set` construit une fois : la barre teste chaque ressource à chaque rendu.
  const retires = new Set(refusees);

  return (
    <>
      {/* Barre supérieure mobile : la latérale est masquée sous 1024px, il faut
          donc un point d'entrée qui ne dépende pas d'elle. */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setOuverteMobile(true)}
          aria-label="Ouvrir le menu"
          className="grid size-10 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Menu className="size-5" />
        </button>
        <MarqueGantt />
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
            <Contenu onNavigue={() => setOuverteMobile(false)} avecFermeture retires={retires} estDirigeant={estDirigeant} />
          </div>
        </div>
      ) : null}

      <aside className="hidden w-64 shrink-0 border-r border-line bg-sidebar lg:block">
        <Contenu retires={retires} estDirigeant={estDirigeant} />
      </aside>

      {/* Les quatre destinations qu'on ouvre le plus, à un appui du pouce. Les
          écrans retirés par le Dirigeant en sont absents, comme du tiroir. */}
      <BarreMobile elements={raccourcis(retires)} onMenu={() => setOuverteMobile(true)} />
    </>
  );
}

/**
 * Les raccourcis de la barre du bas, dans l'ordre d'usage.
 *
 * ⚠️  Filtrés par `retires` : un écran retiré par le Dirigeant ne doit pas
 *     réapparaître par la barre du bas alors qu'il a disparu du tiroir.
 */
const SLUGS_RACCOURCIS: Array<{ slug: string; libelle?: string }> = [{ slug: "projets" }, { slug: "taches" }, { slug: "feuilles-temps", libelle: "Temps" }];

function raccourcis(retires: Set<string>): ElementBarreMobile[] {
  const accueil: ElementBarreMobile = { href: "/gantt", libelle: "Planning", icone: LayoutDashboard, exact: true };
  // `libelle` court quand le nom du registre ne tient pas dans une case de
  // 72 px : « Factures de vente » devenait « Factures d… » sur un téléphone.
  const suite = SLUGS_RACCOURCIS.flatMap(({ slug, libelle }) => {
    const r = RESSOURCES_GANTT.find((x) => x.slug === slug);
    if (!r || retires.has(`gantt/${slug}`)) return [];
    return [{ href: `/gantt/${slug}`, libelle: libelle ?? r.libelle, icone: r.icone }];
  });
  return [accueil, ...suite];
}

function MarqueGantt() {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-6 shrink-0" />
      <span className="text-[15px] font-semibold tracking-tight text-ink">
        NØDE Projets
      </span>
    </span>
  );
}

function Contenu({
  onNavigue,
  avecFermeture = false,
  retires,
  estDirigeant,
}: {
  onNavigue?: () => void;
  avecFermeture?: boolean;
  retires: Set<string>;
  estDirigeant: boolean;
}) {
  const chemin = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <MarqueGantt />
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

      {/* Compteur placé sous la marque, comme dans le CRM : c'est là qu'on le
          cherche, et il doit se voir avant d'ouvrir l'assistant. */}
      <CompteurCredits />

      <RetourAuHub onNavigue={onNavigue} />

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        <Lien
          href="/gantt"
          libelle="Planning"
          icone={LayoutDashboard}
          actif={chemin === "/gantt"}
          onNavigue={onNavigue}
        />
        {/* Le planning d'équipe : le Dirigeant seul l'organise (`lib/planning/service.ts`). */}
        {estDirigeant ? (
          <Lien href="/gantt/equipe" libelle="Planning d'équipe" icone={Users} actif={chemin.startsWith("/gantt/equipe")} onNavigue={onNavigue} />
        ) : null}

        {ORDRE_POLES.map((pole) => {
          const ressources = RESSOURCES_GANTT.filter(
            (r) => r.pole === pole && !retires.has(`gantt/${r.slug}`),
          );
          if (ressources.length === 0) return null;

          return (
            <div key={pole} className="space-y-1">
              <h2 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                {POLES_GANTT[pole].libelle}
              </h2>
              {ressources.map((r) => (
                <Lien
                  key={r.slug}
                  href={`/gantt/${r.slug}`}
                  libelle={r.libelle}
                  icone={r.icone}
                  // `startsWith` et non l'égalité : une fiche ouverte
                  // (`/erp/factures-vente/FV-0001`) doit garder sa rubrique
                  // allumée, sinon on ne sait plus où l'on est.
                  actif={chemin.startsWith(`/gantt/${r.slug}`)}
                  onNavigue={onNavigue}
                />
              ))}
            </div>
          );
        })}
      </nav>

    </div>
  );
}

function Lien({
  href,
  libelle,
  icone: Icone,
  actif,
  onNavigue,
}: {
  href: string;
  libelle: string;
  icone: React.ComponentType<{ className?: string }>;
  actif: boolean;
  onNavigue?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigue}
      aria-current={actif ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
        actif
          ? "bg-accent-soft font-medium text-accent"
          : "text-ink-muted hover:bg-surface-hover hover:text-ink"
      }`}
    >
      <Icone className="size-4 shrink-0" />
      <span className="truncate">{libelle}</span>
    </Link>
  );
}
