"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Landmark, LayoutDashboard, MapPinned, Menu, X } from "lucide-react";
import { POLES_CRM, RESSOURCES_CRM } from "@/config/crm";
import { CompteurCredits } from "@/components/erp/compteur-credits";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { BarreMobile, type ElementBarreMobile } from "@/components/ui/barre-mobile";
import { pastilleDuMenu } from "@/lib/marches/pastille";
import { useNouveautesDesMarches } from "@/lib/marches/use-nouveautes";

/**
 * Barre de navigation du CRM.
 *
 * ── Ce qu'elle remplace ─────────────────────────────────────────────────────
 *
 * Frappe CRM avait la sienne : une colonne à icônes, un sélecteur de vues, des
 * filtres sauvegardés. Elle fonctionnait, et elle ne ressemblait à aucune autre
 * barre du produit — c'est ce qui faisait qu'on changeait de logiciel en
 * ouvrant le CRM.
 *
 * Celle-ci est exactement celle de l'ERP, du RH et des projets, à trois pôles
 * près : Prospection, Carnet d'adresses, Suivi. Passer d'un logiciel à l'autre
 * ne doit rien demander de nouveau.
 */

const ORDRE_POLES = ["prospection", "carnet", "suivi", "catalogue"] as const;

export function SidebarCrm({
  refusees = [],
  marches = false,
  veille = false,
}: {
  refusees?: string[];
  /** Les marchés publics sont-ils ouverts à cet espace (`MARCHES_PUBLICS_ESPACES`) ? Décidé par le serveur. */
  marches?: boolean;
  /** La veille l'est-elle (`MARCHES_VEILLE_ESPACES`) ? Elle donne sa pastille à l'entrée « Marchés publics ». */
  veille?: boolean;
}) {
  const [ouverteMobile, setOuverteMobile] = useState(false);
  // `Set` construit une fois : la barre teste chaque ressource à chaque rendu.
  const retires = new Set(refusees);
  // Lue ICI, une fois : le contenu de la barre est monté deux fois (colonne et tiroir), et ne doit pas demander deux fois.
  // Sans l'entrée du menu, pas de pastille — donc pas d'appel non plus.
  const nouveautes = pastilleDuMenu(useNouveautesDesMarches(veille && marches && !retires.has("crm/affaires")));

  return (
    <>
      {/* Barre supérieure mobile : la latérale est masquée sous 1024px, il faut
          donc un point d'entrée qui ne dépende pas d'elle. */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setOuverteMobile(true)}
          aria-label={nouveautes ? `Ouvrir le menu — ${nouveautes.dit}` : "Ouvrir le menu"}
          className="relative grid size-10 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Menu className="size-5" />
          {/* Sur un téléphone, l'entrée « Marchés publics » est dans le tiroir : le point dit qu'il y a du nouveau dedans. */}
          {nouveautes ? <span aria-hidden="true" className="animate-pop absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-surface" /> : null}
        </button>
        <MarqueCrm />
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
            <Contenu onNavigue={() => setOuverteMobile(false)} avecFermeture retires={retires} marches={marches} nouveautes={nouveautes} />
          </div>
        </div>
      ) : null}

      <aside className="hidden w-64 shrink-0 border-r border-line bg-sidebar lg:block">
        <Contenu retires={retires} marches={marches} nouveautes={nouveautes} />
      </aside>

      {/* Les quatre destinations qu'on ouvre le plus, à un appui du pouce. Les
          écrans retirés par le Dirigeant en sont absents, comme du tiroir. */}
      <BarreMobile elements={raccourcis(retires)} onMenu={() => setOuverteMobile(true)} pointSurMenu={nouveautes?.dit} />
    </>
  );
}

/**
 * Les raccourcis de la barre du bas, dans l'ordre d'usage.
 *
 * ⚠️  Filtrés par `retires` : un écran retiré par le Dirigeant ne doit pas
 *     réapparaître par la barre du bas alors qu'il a disparu du tiroir.
 */
const SLUGS_RACCOURCIS: Array<{ slug: string; libelle?: string }> = [{ slug: "pistes" }, { slug: "affaires" }, { slug: "relances" }];

function raccourcis(retires: Set<string>): ElementBarreMobile[] {
  const accueil: ElementBarreMobile = { href: "/crm", libelle: "Accueil", icone: LayoutDashboard, exact: true };
  // `libelle` court quand le nom du registre ne tient pas dans une case de
  // 72 px : « Factures de vente » devenait « Factures d… » sur un téléphone.
  const suite = SLUGS_RACCOURCIS.flatMap(({ slug, libelle }) => {
    const r = RESSOURCES_CRM.find((x) => x.slug === slug);
    if (!r || retires.has(`crm/${slug}`)) return [];
    return [{ href: `/crm/${slug}`, libelle: libelle ?? r.libelle, icone: r.icone }];
  });
  return [accueil, ...suite];
}

function MarqueCrm() {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-6 shrink-0" />
      <span className="text-[15px] font-semibold tracking-tight text-ink">
        NØDE CRM
      </span>
    </span>
  );
}

function Contenu({
  onNavigue,
  avecFermeture = false,
  retires,
  marches,
  nouveautes,
}: {
  onNavigue?: () => void;
  avecFermeture?: boolean;
  retires: Set<string>;
  marches: boolean;
  /** Ce qui est nouveau dans les marchés publics ; `null` : rien, ou la veille n'est pas ouverte. */
  nouveautes: { nombre: number; dit: string } | null;
}) {
  const chemin = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <MarqueCrm />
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

      {/* Compteur placé sous la marque, comme dans les autres logiciels : c'est
          là qu'on le cherche. */}
      <CompteurCredits />

      <RetourAuHub onNavigue={onNavigue} />

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        <div className="space-y-1">
          <Lien
            href="/crm"
            libelle="Vue d'ensemble"
            icone={LayoutDashboard}
            actif={chemin === "/crm"}
            onNavigue={onNavigue}
          />
          {/* La carte montre les pistes : elle disparaît avec elles quand le
              Dirigeant les a retirées à cette personne. */}
          {retires.has("crm/pistes") ? null : (
            <Lien
              href="/crm/carte"
              libelle="Carte"
              icone={MapPinned}
              actif={chemin.startsWith("/crm/carte")}
              onNavigue={onNavigue}
            />
          )}
          {/* Un marché se suit en créant une affaire : l'entrée disparaît avec
              les affaires, et n'existe que là où la fonction est ouverte. */}
          {marches && !retires.has("crm/affaires") ? (
            <Lien
              href="/crm/marches"
              libelle="Marchés publics"
              icone={Landmark}
              actif={chemin.startsWith("/crm/marches")}
              onNavigue={onNavigue}
              pastille={nouveautes}
            />
          ) : null}
        </div>

        {ORDRE_POLES.map((pole) => {
          const ressources = RESSOURCES_CRM.filter(
            (r) => r.pole === pole && !retires.has(`crm/${r.slug}`),
          );
          if (ressources.length === 0) return null;

          return (
            <div key={pole} className="space-y-1">
              <h2 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                {POLES_CRM[pole].libelle}
              </h2>
              {ressources.map((r) => (
                <Lien
                  key={r.slug}
                  href={`/crm/${r.slug}`}
                  libelle={r.libelle}
                  icone={r.icone}
                  // `startsWith` et non l'égalité : une fiche ouverte
                  // (`/erp/factures-vente/FV-0001`) doit garder sa rubrique
                  // allumée, sinon on ne sait plus où l'on est.
                  actif={chemin.startsWith(`/crm/${r.slug}`)}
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
  pastille = null,
}: {
  href: string;
  libelle: string;
  icone: React.ComponentType<{ className?: string }>;
  actif: boolean;
  onNavigue?: () => void;
  /** Un nombre au bout de la ligne : ce qui attend derrière cette entrée. */
  pastille?: { nombre: number; dit: string } | null;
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
      {pastille ? (
        <>
          {/* Le nombre se voit ; la phrase se lit (lecteur d'écran) et se survole. */}
          <span
            aria-hidden="true"
            title={pastille.dit}
            className="animate-pop ml-auto min-w-5 shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-center text-[11px] font-semibold leading-4 text-white tabular-nums"
          >
            {pastille.nombre > 99 ? "99+" : pastille.nombre}
          </span>
          <span className="sr-only">{` — ${pastille.dit}`}</span>
        </>
      ) : null}
    </Link>
  );
}
