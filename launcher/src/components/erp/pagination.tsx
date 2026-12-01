"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import {
  PAR_PAGE,
  bornerPage,
  enNombre,
  etendueDePage,
  nombreDePages,
  pagesProposees,
} from "@/lib/erp/pages";

/**
 * Les pages d'une liste : où l'on est, et comment aller ailleurs.
 *
 * Rien ne s'affiche tant que tout tient sur une page — une liste de douze
 * factures n'a pas besoin d'un « 1 » entouré de deux flèches grisées.
 *
 * Au téléphone, les numéros cèdent la place à « 2 / 5 » : sept boutons de
 * 36 px ne tiennent pas à côté de deux flèches sur 375 px de large.
 */
export function Pagination({
  page,
  total,
  parPage = PAR_PAGE,
  onPage,
}: {
  /** La page affichée, à partir de 0. */
  page: number;
  /** Le nombre de lignes, toutes pages confondues. */
  total: number;
  parPage?: number;
  onPage: (page: number) => void;
}) {
  const pages = nombreDePages(total, parPage);
  if (pages <= 1) return null;

  const courante = bornerPage(page, total, parPage);
  const { de, a } = etendueDePage(courante, total, parPage);
  const fleche =
    "inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:text-ink-faint";

  return (
    <nav
      aria-label="Pages de la liste"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 sm:px-5"
    >
      <p className="text-[13px] tabular-nums text-ink-muted">
        <span className="font-medium text-ink">
          {enNombre(de)}–{enNombre(a)}
        </span>{" "}
        sur {enNombre(total)}
      </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPage(courante - 1)}
          disabled={courante === 0}
          aria-label="Page précédente"
          className={fleche}
        >
          <ChevronLeft className="size-4" />
          <span className="hidden sm:inline">Précédent</span>
        </button>

        <span className="px-1 text-[13px] tabular-nums text-ink-muted sm:hidden">
          {courante + 1} / {pages}
        </span>

        <ol className="hidden items-center gap-1 sm:flex">
          {pagesProposees(courante, pages).map((numero, rang) =>
            numero === null ? (
              // La clé porte le rang : il peut y avoir deux coupures.
              <li key={`coupure-${rang}`} aria-hidden="true" className="px-1 text-ink-faint">
                …
              </li>
            ) : (
              <li key={numero}>
                <button
                  type="button"
                  onClick={() => onPage(numero)}
                  aria-label={`Page ${numero + 1}`}
                  aria-current={numero === courante ? "page" : undefined}
                  className={`grid h-9 min-w-9 place-items-center rounded-lg px-2 text-[13px] font-medium tabular-nums transition-colors ${
                    numero === courante
                      ? "bg-accent text-white"
                      : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {numero + 1}
                </button>
              </li>
            ),
          )}
        </ol>

        <button
          type="button"
          onClick={() => onPage(courante + 1)}
          disabled={courante >= pages - 1}
          aria-label="Page suivante"
          className={fleche}
        >
          <span className="hidden sm:inline">Suivant</span>
          <ChevronRight className="size-4" />
        </button>
      </div>
    </nav>
  );
}
