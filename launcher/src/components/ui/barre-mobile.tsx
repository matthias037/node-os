"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, type LucideIcon } from "lucide-react";

/**
 * La barre de raccourcis du bas, sur téléphone et tablette.
 *
 * ── Pourquoi elle existe ────────────────────────────────────────────────────
 *
 * Sous 1024 px, la barre latérale d'un logiciel devient un tiroir : chaque
 * changement d'écran demandait d'ouvrir le menu, chercher, fermer. Trois gestes
 * pour aller des devis aux factures. Une barre fixe en bas de l'écran — là où le
 * pouce se trouve déjà — ramène les quatre destinations les plus utiles à un
 * seul appui, et garde « Menu » pour tout le reste.
 *
 * ── Ce qu'elle respecte ─────────────────────────────────────────────────────
 *
 *   • la zone de sécurité du bas (encoche, barre de geste) par
 *     `env(safe-area-inset-bottom)` — sans elle, sur iPhone, le dernier bouton
 *     se retrouve sous la barre de retour à l'accueil ;
 *   • des cibles d'au moins 48 px de haut, toute la largeur d'une case ;
 *   • les écrans retirés par le Dirigeant : l'appelant filtre AVANT de passer la
 *     liste, la barre ne connaît pas les droits.
 *
 * ⚠️  Elle est `fixed` : le `<main>` qui la porte doit réserver sa hauteur en
 *     bas (`pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-…`), sinon
 *     la dernière ligne d'une liste reste cachée dessous. La classe est écrite
 *     dans chaque gabarit : ce fichier est « use client », et une constante
 *     importée d'ici par un composant serveur arriverait sous forme de référence
 *     client, pas de chaîne.
 *
 * ⚠️  Cinq cases au plus : au-delà, les libellés ne tiennent plus sur 360 px.
 *     `elements` est tronqué à quatre, la cinquième est toujours le menu.
 */
export interface ElementBarreMobile {
  href: string;
  libelle: string;
  icone: LucideIcon;
  /** Correspondance exacte (`/erp`) plutôt que par préfixe, pour un accueil. */
  exact?: boolean;
}

export function BarreMobile({
  elements,
  onMenu,
  libelleMenu = "Menu",
  pointSurMenu,
  visite,
}: {
  elements: ElementBarreMobile[];
  /** Ouvre le tiroir complet. Absent : pas de case « Menu ». */
  onMenu?: () => void;
  libelleMenu?: string;
  /** Du nouveau attend dans le tiroir : un point sur « Menu », et cette phrase pour qui ne voit pas le point. */
  pointSurMenu?: string;
  /** Le nom sous lequel une visite guidée montre cette barre (`data-visite`). */
  visite?: string;
}) {
  const chemin = usePathname();
  const cases = elements.slice(0, onMenu ? 4 : 5);

  return (
    <nav
      aria-label="Raccourcis"
      data-visite={visite}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md print:hidden lg:hidden"
    >
      <ul className="flex items-stretch">
        {cases.map((e) => {
          const actif = e.exact
            ? chemin === e.href
            : chemin === e.href || chemin.startsWith(`${e.href}/`);
          return (
            <li key={e.href} className="min-w-0 flex-1">
              <Link
                href={e.href}
                aria-current={actif ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  actif ? "text-accent" : "text-ink-muted active:text-ink"
                }`}
              >
                <span
                  className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${
                    actif ? "bg-accent-soft" : ""
                  }`}
                >
                  <e.icone className="size-[18px]" />
                </span>
                <span className="w-full truncate text-center">{e.libelle}</span>
              </Link>
            </li>
          );
        })}
        {onMenu ? (
          <li className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onMenu}
              className="flex min-h-14 w-full flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium text-ink-muted transition-colors active:text-ink"
            >
              <span className="relative grid h-7 w-12 place-items-center rounded-full">
                <Menu className="size-[18px]" />
                {pointSurMenu ? <span aria-hidden="true" className="animate-pop absolute right-2.5 top-0.5 size-2 rounded-full bg-accent ring-2 ring-surface" /> : null}
              </span>
              <span className="w-full truncate text-center">{libelleMenu}</span>
              {pointSurMenu ? <span className="sr-only">{` — ${pointSurMenu}`}</span> : null}
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
