"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Boxes,
  Building2,
  CreditCard,
  Gauge,
  Handshake,
  LifeBuoy,
  Loader2,
  LogOut,
  Menu,
  Palette,
  Send,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * La coquille de l'espace d'exploitation : une colonne de pages à gauche, la
 * page à droite.
 *
 * ── Pourquoi plusieurs pages, et pas une ────────────────────────────────────
 *
 * L'ancien écran empilait tout — parc, revenus, coûts, audience, support,
 * lettre d'information — sur une seule page de six écrans de haut. On y
 * cherchait un chiffre en défilant. Chaque sujet a désormais sa page, avec sa
 * fenêtre de temps, son détail par jour et son rafraîchissement ; la vue
 * d'ensemble ne garde que ce qui mérite un coup d'œil chaque matin.
 *
 * Hors du gabarit `(shell)` : la barre latérale du produit est construite
 * pour un client — forfait, logiciels, crédits. Rien de tout cela n'a de sens
 * ici. C'est donc cette coquille qui porte la déconnexion : sans elle, on
 * entrait dans l'écran le plus sensible de la plateforme sans moyen d'en
 * sortir.
 */

export interface PageExploitation {
  href: string;
  libelle: string;
  description: string;
  icone: LucideIcon;
}

export const PAGES_EXPLOITATION: PageExploitation[] = [
  { href: "/admin", libelle: "Vue d'ensemble", description: "Ce qui mérite un coup d'œil chaque matin.", icone: Gauge },
  { href: "/admin/audience", libelle: "Audience", description: "Qui visite le site, jour par jour.", icone: BarChart3 },
  { href: "/admin/entreprises", libelle: "Entreprises", description: "Le parc : forfaits, sièges, inscriptions.", icone: Building2 },
  { href: "/admin/revenus", libelle: "Revenus", description: "Le revenu récurrent et sa dynamique.", icone: CreditCard },
  { href: "/admin/usage", libelle: "Usage & IA", description: "Ce qui sert, et ce que l'IA coûte.", icone: Activity },
  { href: "/admin/logiciels", libelle: "Logiciels", description: "Chaque logiciel, et NØDE CAD avec ses comptes.", icone: Boxes },
  { href: "/admin/support", libelle: "Support", description: "Les demandes des clients.", icone: LifeBuoy },
  { href: "/admin/affiliation", libelle: "Affiliation", description: "Candidatures d'affiliés.", icone: Handshake },
  { href: "/admin/communication", libelle: "Communication", description: "Écrire aux inscrits.", icone: Send },
];

function estActive(chemin: string, href: string): boolean {
  return href === "/admin" ? chemin === "/admin" : chemin.startsWith(href);
}

export function CoquilleAdmin({ exploitant, children }: { exploitant: string; children: React.ReactNode }) {
  const chemin = usePathname();
  const [tiroir, setTiroir] = useState(false);
  const [sortie, setSortie] = useState(false);

  /**
   * Fermer la session, puis quitter l'écran.
   *
   * Navigation DURE (`window.location`) et non `router.push` : elle refait
   * évaluer `proxy.ts` avec les cookies désormais expirés. `finally` : même si
   * la route échoue, on s'en va — rester sur un écran d'administration en
   * croyant s'être déconnecté est le pire des deux mondes.
   */
  async function seDeconnecter() {
    setSortie(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Réseau coupé : l'écran de connexion refusera un `sid` invalide.
    } finally {
      window.location.assign("/login");
    }
  }

  const navigation = (
    <nav aria-label="Pages d'exploitation" className="flex flex-col gap-0.5">
      {PAGES_EXPLOITATION.map((p) => {
        const active = estActive(chemin, p.href);
        return (
          <Link
            key={p.href}
            href={p.href}
            aria-current={active ? "page" : undefined}
            onClick={() => setTiroir(false)}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
              active ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:bg-surface-hover hover:text-ink"
            }`}
          >
            <p.icone className="size-4 shrink-0" />
            {p.libelle}
          </Link>
        );
      })}
    </nav>
  );

  const pied = (
    <div className="space-y-2 border-t border-line pt-3">
      <Link
        href="/admin/design"
        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
      >
        <Palette className="size-4 shrink-0" />
        Charte des écrans
      </Link>
      <p className="truncate px-3 text-[11px] text-ink-faint" title={exploitant}>
        {exploitant}
      </p>
      <button
        type="button"
        onClick={() => void seDeconnecter()}
        disabled={sortie}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-60"
      >
        {sortie ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
        Se déconnecter
      </button>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-canvas">
      {/* Mobile : une barre en haut et un tiroir, la colonne étant masquée. */}
      <div className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setTiroir(true)}
          aria-label="Ouvrir les pages"
          className="grid size-10 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Menu className="size-5" />
        </button>
        <Marque />
      </div>
      {tiroir ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer les pages"
            onClick={() => setTiroir(false)}
            className="animate-fade absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm"
          />
          <div className="animate-slide-in-left absolute inset-y-0 left-0 flex w-[min(18rem,86vw)] flex-col justify-between overflow-y-auto border-r border-line bg-sidebar p-4 pb-[calc(4rem+env(safe-area-inset-bottom,0px))]">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Marque />
                <button
                  type="button"
                  onClick={() => setTiroir(false)}
                  aria-label="Fermer"
                  className="grid size-9 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover"
                >
                  <X className="size-4" />
                </button>
              </div>
              {navigation}
            </div>
            {pied}
          </div>
        </div>
      ) : null}

      {/* `pb-16` : le bouton flottant du copilote occupe le coin bas gauche de
          toutes les pages ; sans cette réserve, il couvrait « Se déconnecter ». */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-line bg-sidebar p-4 pb-16 lg:flex">
        <div className="space-y-5">
          <Marque />
          {navigation}
        </div>
        {pied}
      </aside>

      <main className="min-w-0 flex-1 px-4 pb-10 pt-[4.5rem] sm:px-6 lg:pt-6">
        <div className="mx-auto max-w-6xl space-y-5">{children}</div>
      </main>
    </div>
  );
}

function Marque() {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <span className="grid size-8 place-items-center rounded-xl bg-ink text-[13px] font-bold text-white">N</span>
      <div className="leading-tight">
        <p className="text-[13px] font-semibold text-ink">NØDE OS</p>
        <p className="text-[11px] text-ink-faint">Exploitation</p>
      </div>
    </div>
  );
}
