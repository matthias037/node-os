"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Car, ChevronRight, LayoutDashboard, Menu, Pin, PinOff, Plus, Search, X } from "lucide-react";
import { RESSOURCES_ERP } from "@/config/erp";
import { DOSSIERS_VEHICULES, creations, estActif, groupeDe, menuErp, type EntreeMenu } from "@/config/erp-navigation";
import { CLES, listeDeTextes, usePreferenceLocale } from "@/lib/erp/preference-locale";
import { ouvrirRecherche } from "@/components/erp/recherche";
import { CompteurCredits } from "@/components/erp/compteur-credits";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { BarreMobile, type ElementBarreMobile } from "@/components/ui/barre-mobile";
import { useMetier } from "@/lib/metier/contexte";
import { aDesDossiers } from "@/config/metiers";
import { ressourcePourLeMetier } from "@/lib/metier/mots";

/**
 * Barre de navigation de l'ERP.
 *
 * ── Pourquoi une barre propre à l'ERP ───────────────────────────────────────
 *
 * Le gabarit `(shell)` porte déjà une barre latérale : forfait, crédits, liste
 * des logiciels. Elle a du sens dans l'OS, aucun à l'intérieur d'un logiciel —
 * et deux barres côte à côte, c'est ce qui rend le Desk de Frappe illisible.
 *
 * L'ERP a donc la sienne, organisée selon les trois pôles que Matthias a
 * arbitrés : Comptabilité & Finance, Logistique & Stock, Production. Le retour
 * vers NØDE OS est en haut, là où l'on cherche à sortir.
 */

// Valeurs par défaut au niveau du module : `useSyncExternalStore` exige le
// même objet d'un rendu à l'autre.
const OUVERTS_PAR_DEFAUT: string[] = ["ventes"];
const AUCUN: string[] = [];

export function SidebarErp({ refusees = [] }: { refusees?: string[] }) {
  const [ouverteMobile, setOuverteMobile] = useState(false);
  // `Set` construit une fois : la barre teste chaque ressource à chaque rendu.
  const retires = new Set(refusees);
  const { metier } = useMetier();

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
        <MarqueErp />
        <button
          type="button"
          onClick={ouvrirRecherche}
          aria-label="Rechercher"
          className="ml-auto grid size-10 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Search className="size-5" />
        </button>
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

      {/* Les quatre destinations qu'on ouvre le plus, à un appui du pouce. Les
          écrans retirés par le Dirigeant en sont absents, comme du tiroir. */}
      <BarreMobile elements={raccourcis(retires, aDesDossiers(metier))} onMenu={() => setOuverteMobile(true)} />
    </>
  );
}

/**
 * Les raccourcis de la barre du bas, dans l'ordre d'usage.
 *
 * ⚠️  Filtrés par `retires` : un écran retiré par le Dirigeant ne doit pas
 *     réapparaître par la barre du bas alors qu'il a disparu du tiroir.
 */
const SLUGS_RACCOURCIS: Array<{ slug: string; libelle?: string }> = [{ slug: "devis" }, { slug: "factures-vente", libelle: "Factures" }, { slug: "clients" }];

function raccourcis(retires: Set<string>, carrosserie = false): ElementBarreMobile[] {
  const accueil: ElementBarreMobile = { href: "/erp", libelle: "Accueil", icone: LayoutDashboard, exact: true };
  // Un carrossier ouvre d'abord ses dossiers : ils prennent la place des clients.
  if (carrosserie) {
    const dossiers: ElementBarreMobile = { href: "/erp/carrosserie", libelle: "Dossiers", icone: Car };
    const devis = RESSOURCES_ERP.find((x) => x.slug === "devis");
    const factures = RESSOURCES_ERP.find((x) => x.slug === "factures-vente");
    return [
      accueil,
      dossiers,
      ...(devis && !retires.has("erp/devis") ? [{ href: "/erp/devis", libelle: devis.libelle, icone: devis.icone }] : []),
      ...(factures && !retires.has("erp/factures-vente") ? [{ href: "/erp/factures-vente", libelle: "Factures", icone: factures.icone }] : []),
    ];
  }
  // `libelle` court quand le nom du registre ne tient pas dans une case de
  // 72 px : « Factures de vente » devenait « Factures d… » sur un téléphone.
  const suite = SLUGS_RACCOURCIS.flatMap(({ slug, libelle }) => {
    const r = RESSOURCES_ERP.find((x) => x.slug === slug);
    if (!r || retires.has(`erp/${slug}`)) return [];
    return [{ href: `/erp/${slug}`, libelle: libelle ?? r.libelle, icone: r.icone }];
  });
  return [accueil, ...suite];
}

function MarqueErp() {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-6 shrink-0" />
      <span className="text-[15px] font-semibold tracking-tight text-ink">
        NØDE ERP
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
  // Les mots du métier : un cabinet lit « Prestations », pas « Articles ».
  const { metier } = useMetier();
  const groupes = menuErp(retires, (r) => ressourcePourLeMetier(r, metier).libelle);
  const actif = groupeDe(chemin, groupes);
  const [ouverts, setOuverts] = usePreferenceLocale(CLES.ouverts, listeDeTextes, OUVERTS_PAR_DEFAUT);
  const [epingles, setEpingles] = usePreferenceLocale(CLES.epingles, listeDeTextes, AUCUN);

  const toutes = groupes.flatMap((g) => g.entrees);
  // Un écran épinglé puis retiré (par le Dirigeant, par le métier) disparaît
  // aussi des épinglés.
  const entreesEpinglees = epingles.flatMap((href) => toutes.filter((e) => e.href === href).slice(0, 1));
  const basculerEpingle = (href: string) =>
    setEpingles(epingles.includes(href) ? epingles.filter((h) => h !== href) : [...epingles, href]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <MarqueErp />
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

      {/* Chercher et créer : les deux gestes qu'on fait le plus, toujours au
          même endroit (26/10/2026). */}
      <div className="flex gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNavigue?.();
            ouvrirRecherche();
          }}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink-faint transition-colors hover:border-line-strong hover:text-ink"
        >
          <Search className="size-4 shrink-0" />
          <span className="truncate">Rechercher</span>
          <kbd className="ml-auto hidden rounded border border-line px-1.5 text-[10px] font-medium text-ink-faint lg:inline">⌘K</kbd>
        </button>
        <MenuNouveau retires={retires} onNavigue={onNavigue} />
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <div className="space-y-0.5">
          <Lien href="/erp" libelle="Tableau de bord" icone={LayoutDashboard} actif={chemin === "/erp"} onNavigue={onNavigue} />
          {/* La carrosserie (17/10/2026) : l'écran des dossiers, en tête — c'est
              par lui que la journée commence. */}
          {aDesDossiers(metier) ? (
            <Lien
              href={DOSSIERS_VEHICULES.href}
              libelle={DOSSIERS_VEHICULES.libelle}
              icone={Car}
              actif={estActif(chemin, DOSSIERS_VEHICULES.href)}
              onNavigue={onNavigue}
            />
          ) : null}
        </div>

        {entreesEpinglees.length > 0 ? (
          <div className="space-y-0.5">
            <h2 className="flex items-center gap-1.5 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              <Pin className="size-3" /> Épinglés
            </h2>
            {entreesEpinglees.map((e) => (
              <Lien
                key={`epingle-${e.href}`}
                {...e}
                actif={estActif(chemin, e.href)}
                onNavigue={onNavigue}
                epingle
                onEpingle={() => basculerEpingle(e.href)}
              />
            ))}
          </div>
        ) : null}

        {groupes.map((g) => {
          // Le groupe de la page ouverte reste déplié : on doit toujours voir
          // où l'on est.
          const deplie = g.id === actif || ouverts.includes(g.id);
          const contientActif = g.id === actif;
          return (
            <div key={g.id}>
              <button
                type="button"
                aria-expanded={deplie}
                disabled={contientActif}
                onClick={() => setOuverts(deplie ? ouverts.filter((o) => o !== g.id) : [...ouverts, g.id])}
                className="flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint transition-colors hover:text-ink disabled:cursor-default disabled:hover:text-ink-faint"
              >
                <ChevronRight className={`size-3.5 transition-transform duration-200 ${deplie ? "rotate-90" : ""}`} />
                <span className="flex-1 text-left">{g.libelle}</span>
                {!deplie ? <span className="font-medium normal-case tracking-normal">{g.entrees.length}</span> : null}
              </button>
              {deplie ? (
                <div className="animate-fade mt-0.5 space-y-0.5">
                  {g.entrees.map((e) => (
                    <Lien
                      key={e.href}
                      {...e}
                      actif={estActif(chemin, e.href)}
                      onNavigue={onNavigue}
                      epingle={epingles.includes(e.href)}
                      onEpingle={() => basculerEpingle(e.href)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/** « + » : créer un devis, une facture, un client… sans passer par la liste. */
function MenuNouveau({ retires, onNavigue }: { retires: Set<string>; onNavigue?: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  const liste = creations(retires);

  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => {
      if (cadre.current && !cadre.current.contains(e.target as Node)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("mousedown", fermer);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", fermer);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  if (liste.length === 0) return null;
  return (
    <div ref={cadre} className="relative h-fit">
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-label="Créer"
        aria-expanded={ouvert}
        className="grid size-[38px] place-items-center rounded-lg bg-accent text-accent-ink transition-colors hover:bg-accent-hover"
      >
        <Plus className={`size-4 transition-transform duration-200 ${ouvert ? "rotate-45" : ""}`} />
      </button>
      {ouvert ? (
        <div className="animate-fade absolute right-0 top-full z-40 mt-1.5 w-64 rounded-2xl border border-line bg-surface p-1.5 shadow-ecran">
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Créer</p>
          {liste.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              onClick={() => {
                setOuvert(false);
                onNavigue?.();
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-ink transition-colors hover:bg-surface-hover"
            >
              <c.icone className="size-4 shrink-0 text-ink-muted" />
              <span className="truncate">{c.libelle}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Lien({
  href,
  libelle,
  icone: Icone,
  actif,
  onNavigue,
  epingle,
  onEpingle,
}: Omit<EntreeMenu, "slug" | "icone"> & {
  icone: React.ComponentType<{ className?: string }>;
  actif: boolean;
  onNavigue?: () => void;
  epingle?: boolean;
  onEpingle?: () => void;
}) {
  return (
    <div className="group relative">
      <Link
        href={href}
        onClick={onNavigue}
        aria-current={actif ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 pr-8 text-[13px] transition-colors ${
          actif ? "bg-accent-soft font-medium text-accent" : "text-ink-muted hover:bg-surface-hover hover:text-ink"
        }`}
      >
        <Icone className="size-4 shrink-0" />
        <span className="truncate">{libelle}</span>
      </Link>
      {/* Épingler : au survol seulement, sur ordinateur — une épingle par
          ligne encombrerait le tiroir du téléphone. */}
      {onEpingle ? (
        <button
          type="button"
          onClick={onEpingle}
          aria-label={epingle ? `Désépingler ${libelle}` : `Épingler ${libelle}`}
          title={epingle ? "Désépingler" : "Épingler en haut du menu"}
          className="absolute right-1.5 top-1/2 hidden size-6 -translate-y-1/2 place-items-center rounded-md text-ink-faint opacity-0 transition-opacity hover:bg-surface-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 lg:grid"
        >
          {epingle ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
        </button>
      ) : null}
    </div>
  );
}
