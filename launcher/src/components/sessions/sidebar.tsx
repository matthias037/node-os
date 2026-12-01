"use client";

/**
 * Barre latérale des Sessions IA.
 *
 * ── Ce qui diffère de l'ERP, du RH et des Projets ───────────────────────────
 *
 * Ces trois-là listent des RESSOURCES groupées par pôle. Les Sessions n'ont
 * qu'une seule ressource — la session — déclinée en trois usages (réunion,
 * entretien, audit). La navigation suit donc le GESTE et non la donnée :
 * enregistrer d'abord, consulter ensuite, filtrer par usage enfin.
 *
 * Tout le reste — largeur, tiroir mobile, compteur de crédits, retour à
 * NØDE OS — est identique aux autres logiciels, volontairement.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, ListMusic, Menu, Mic, X } from "lucide-react";
import { TYPES_SESSION } from "@/config/sessions";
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

export function SidebarSessions({ refusees = [] }: { refusees?: string[] }) {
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
        <MarqueSessions />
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
            <Contenu onNavigue={() => setOuverteMobile(false)} avecFermeture retires={retires} />
          </div>
        </div>
      ) : null}

      <aside className="hidden w-64 shrink-0 border-r border-line bg-sidebar lg:block">
        <Contenu retires={retires} />
      </aside>

      {/* Le geste central d'abord — enregistrer —, puis consulter. */}
      <BarreMobile elements={RACCOURCIS} onMenu={() => setOuverteMobile(true)} />
    </>
  );
}

const RACCOURCIS: ElementBarreMobile[] = [
  { href: "/sessions", libelle: "Accueil", icone: LayoutDashboard, exact: true },
  { href: "/sessions/nouvelle", libelle: "Enregistrer", icone: Mic },
  { href: "/sessions/toutes", libelle: "Sessions", icone: ListMusic, exact: true },
];

function MarqueSessions() {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-6 shrink-0" />
      <span className="text-[15px] font-semibold tracking-tight text-ink">
        NØDE Sessions IA
      </span>
    </span>
  );
}

function Contenu({
  onNavigue,
  avecFermeture = false,
  retires,
}: {
  onNavigue?: () => void;
  avecFermeture?: boolean;
  retires: Set<string>;
}) {
  const chemin = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <MarqueSessions />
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
        <div className="space-y-1">
          <Lien
            href="/sessions"
            libelle="Tableau de bord"
            icone={LayoutDashboard}
            actif={chemin === "/sessions"}
            onNavigue={onNavigue}
          />
          {/* L'enregistrement est l'action centrale du module : il vient avant
              la consultation, pas après. */}
          <Lien
            href="/sessions/nouvelle"
            libelle="Nouvel enregistrement"
            icone={Mic}
            actif={chemin.startsWith("/sessions/nouvelle")}
            onNavigue={onNavigue}
          />
          <Lien
            href="/sessions/toutes"
            libelle="Toutes les sessions"
            icone={ListMusic}
            actif={chemin === "/sessions/toutes"}
            onNavigue={onNavigue}
          />
        </div>

        <div className="space-y-1">
          <h2 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Par usage
          </h2>
          {TYPES_SESSION.filter((t) => !retires.has(`sessions/${t.id}`)).map((t) => (
            <Lien
              key={t.id}
              href={`/sessions/type/${t.id}`}
              libelle={t.libelle}
              icone={t.icone}
              actif={chemin.startsWith(`/sessions/type/${t.id}`)}
              onNavigue={onNavigue}
            />
          ))}
        </div>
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
