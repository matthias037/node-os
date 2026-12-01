"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUpDown, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { CaseSelection } from "@/components/ui/selection-groupee";
import { Pagination } from "@/components/erp/pagination";
import { PAR_PAGE, bornerPage, enNombre, pageDe } from "@/lib/erp/pages";
import { basculerChoix, etendreChoix, propositionDEtendre, toutOuRien } from "@/lib/selection";

/**
 * Tableau de données des écrans métier.
 *
 * ── Trois décisions qui le distinguent d'une liste ERPNext ──────────────────
 *
 * 1. `secondary` masque une colonne sous 1024px au lieu de provoquer un
 *    défilement horizontal. Une liste de factures consultée au téléphone doit
 *    montrer le client et le montant, pas obliger à balayer pour les trouver.
 *
 *    Le seuil était à 768px au premier jet. Vérifié dans le navigateur : à
 *    800px les six colonnes tenaient, mais « FV-2026-0180 » se coupait en trois
 *    lignes. Une référence illisible est pire qu'une colonne masquée.
 *
 * 2. L'état vide est un composant à part entière, pas une ligne « No data ».
 *    C'est le PREMIER écran que voit un client qui vient de s'abonner : il doit
 *    y lire quoi faire, pas constater une absence.
 *
 * 3. Le tri et la recherche sont en mémoire, sur TOUTES les lignes reçues.
 *    Depuis le 12/10/2026 l'écran reçoit la liste entière (`lib/erp/pages.ts`)
 *    et le tableau n'en montre qu'une page : chercher parcourt donc tout, pas
 *    seulement ce qui est sous les yeux — le défaut d'avant, où 358 pistes sur
 *    458 étaient introuvables.
 *
 * ── Les pages (12/10/2026) ──────────────────────────────────────────────────
 *
 * Cent lignes par page. Chercher ou trier ramène à la première page ; changer
 * de page ramène le haut de la liste sous les yeux.
 *
 * ── La sélection multiple (16/09/2026) ──────────────────────────────────────
 *
 * Optionnelle : une colonne de cases à gauche, une case d'en-tête qui coche
 * ce qui est VISIBLE (la page affichée), Maj+clic qui étend entre deux lignes.
 * Le tableau ne sait rien des gestes — il tient la sélection, l'écran qui le
 * porte décide quoi en faire.
 *
 * Ce qui est coché le RESTE d'une page à l'autre : la barre de l'écran dit
 * toujours combien. Et quand toute une page est cochée, une bande propose
 * d'étendre aux autres, leur nombre écrit sur le bouton.
 */

export interface Column<T> {
  key: string;
  header: string;
  /** Rendu de la cellule. À défaut, `value` est affichée telle quelle. */
  cell?: (row: T) => React.ReactNode;
  /** Valeur servant au tri ET à la recherche. */
  value?: (row: T) => string | number;
  /**
   * Valeur servant au tri seul, quand l'ordre n'est pas celui du mot affiché :
   * une importance se trie par rang, pas « Basse, Haute, Moyenne ».
   */
  sortValue?: (row: T) => string | number;
  align?: "left" | "right";
  /** Colonne masquée sous 1024px. */
  secondary?: boolean;
  /** Interdit le retour à la ligne — pour une référence qui doit rester lisible. */
  nowrap?: boolean;
}

export interface SelectionTable {
  choisis: ReadonlySet<string>;
  onChange: (suivant: Set<string>) => void;
  /** Comment nommer une ligne dans la case : « Sélectionner FACT-001 ». */
  libelle?: (row: { name: string }) => string;
}

export function DataTable<T extends { name: string }>({
  columns,
  rows,
  onRowClick,
  searchPlaceholder = "Rechercher…",
  empty,
  selection,
  parPage = PAR_PAGE,
}: {
  columns: Column<T>[];
  /** TOUTES les lignes : le tableau en montre une page, et cherche dans toutes. */
  rows: T[];
  onRowClick?: (row: T) => void;
  searchPlaceholder?: string;
  empty: {
    icon: LucideIcon;
    title: string;
    description: string;
    /** Le geste suivant — à fournir dès qu'il en existe un. */
    action?: React.ReactNode;
  };
  selection?: SelectionTable;
  parPage?: number;
}) {
  const racine = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [recherche, setRecherche] = useState("");
  const [tri, setTri] = useState<{ key: string; sens: 1 | -1 } | null>(null);
  // Le point de départ d'un Maj+clic : la dernière ligne cochée à la main.
  const [dernierChoisi, setDernierChoisi] = useState<string | null>(null);

  const lignes = useMemo(() => {
    const terme = recherche.trim().toLowerCase();

    let resultat = rows;
    if (terme) {
      resultat = rows.filter((row) =>
        columns.some((col) => {
          const brut = col.value?.(row);
          return String(brut ?? "").toLowerCase().includes(terme);
        }),
      );
    }

    if (tri) {
      const col = columns.find((c) => c.key === tri.key);
      const cle = col?.sortValue ?? col?.value;
      if (cle) {
        // Copie avant tri : `sort` mute, et muter `rows` ferait diverger
        // l'affichage de la source sans que React s'en aperçoive.
        resultat = [...resultat].sort((a, b) => {
          const va = cle(a);
          const vb = cle(b);
          if (va === vb) return 0;
          return (va < vb ? -1 : 1) * tri.sens;
        });
      }
    }

    return resultat;
  }, [rows, columns, recherche, tri]);

  function basculerTri(key: string) {
    setTri((actuel) =>
      actuel?.key === key
        ? { key, sens: actuel.sens === 1 ? -1 : 1 }
        : { key, sens: 1 },
    );
    // Un nouvel ordre : ce qu'on cherche est en tête, pas page 3.
    setPage(0);
  }

  // ── Pages ────────────────────────────────────────────────────────────────
  //
  // La page est BORNÉE à chaque rendu plutôt que corrigée après coup : une
  // recherche ou un rechargement peut faire disparaître la page 4, et un état
  // resté sur « 4 » afficherait une liste vide le temps d'un rendu.
  const pageCourante = bornerPage(page, lignes.length, parPage);
  const visibles = useMemo(
    () => pageDe(lignes, pageCourante, parPage),
    [lignes, pageCourante, parPage],
  );

  function allerPage(suivante: number) {
    setPage(suivante);
    // Le haut de la liste revient sous les yeux : sans cela, après « Suivant »
    // cliqué en bas, on lirait la FIN de la page d'après. Rien ne bouge si le
    // haut est déjà visible.
    const haut = racine.current?.getBoundingClientRect().top ?? 0;
    if (haut < 96) racine.current?.scrollIntoView({ block: "start" });
  }

  // ── Sélection ────────────────────────────────────────────────────────────
  const ordre = visibles.map((l) => l.name);
  const visiblesChoisis = selection ? ordre.filter((n) => selection.choisis.has(n)).length : 0;
  const toutChoisi = ordre.length > 0 && visiblesChoisis === ordre.length;

  function cocher(row: T, etendre: boolean) {
    if (!selection) return;
    selection.onChange(
      etendre
        ? etendreChoix(selection.choisis, ordre, dernierChoisi, row.name)
        : basculerChoix(selection.choisis, row.name),
    );
    setDernierChoisi(row.name);
  }

  const nommer = selection?.libelle ?? ((row: { name: string }) => `Sélectionner ${row.name}`);

  // Toute la page est cochée, et il y a d'autres pages : étendre se propose.
  const toutes = lignes.map((l) => l.name);
  const etendre = selection ? propositionDEtendre(selection.choisis, ordre, toutes) : null;

  return (
    <div ref={racine} className="scroll-mt-24">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            value={recherche}
            onChange={(e) => {
              setRecherche(e.target.value);
              // Les résultats d'une recherche se lisent depuis leur début.
              setPage(0);
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </div>
        {/* Combien la recherche en a trouvé, sur combien : sur une seule page
            il n'y a pas de pied de liste pour le dire. */}
        {recherche.trim() && lignes.length > 0 ? (
          <p role="status" className="text-[13px] tabular-nums text-ink-muted">
            {enNombre(lignes.length)} sur {enNombre(rows.length)}
          </p>
        ) : null}
      </div>

      {selection && etendre ? (
        <p
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-accent-soft/40 px-4 py-2 text-[13px] text-ink sm:px-5"
        >
          {etendre === "tout" ? (
            <>
              <span>Les {enNombre(toutes.length)} lignes sont cochées.</span>
              <button
                type="button"
                onClick={() => selection.onChange(new Set())}
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                Tout décocher
              </button>
            </>
          ) : (
            <>
              <span>Les {enNombre(ordre.length)} lignes de cette page sont cochées.</span>
              <button
                type="button"
                onClick={() => selection.onChange(new Set([...selection.choisis, ...toutes]))}
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                Cocher les {enNombre(toutes.length)}
              </button>
            </>
          )}
        </p>
      ) : null}

      {lignes.length === 0 ? (
        <div className="p-5">
          {recherche ? (
            <EmptyState
              icon={Search}
              title="Aucun résultat"
              description={`Rien ne correspond à « ${recherche} ». Vérifiez l'orthographe ou effacez la recherche.`}
            />
          ) : (
            <EmptyState {...empty} />
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line">
                {selection ? (
                  <th scope="col" className="w-10 px-2 py-1.5 sm:pl-3">
                    <CaseSelection
                      coche={toutChoisi}
                      partiel={visiblesChoisis > 0}
                      libelle={
                        toutChoisi
                          ? "Tout désélectionner sur cette page"
                          : "Tout sélectionner sur cette page"
                      }
                      onChange={() => selection.onChange(toutOuRien(selection.choisis, ordre))}
                    />
                  </th>
                ) : null}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`whitespace-nowrap px-4 py-2.5 text-[11px] sm:px-5 font-semibold uppercase tracking-wider text-ink-faint ${
                      col.align === "right" ? "text-right" : "text-left"
                    } ${col.secondary ? "hidden lg:table-cell" : ""}`}
                  >
                    {col.value ? (
                      <button
                        type="button"
                        onClick={() => basculerTri(col.key)}
                        className={`inline-flex items-center gap-1 transition-colors hover:text-ink ${
                          tri?.key === col.key ? "text-ink" : ""
                        }`}
                      >
                        {col.header}
                        <ArrowUpDown className="size-3" />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {visibles.map((row) => {
                const coche = Boolean(selection?.choisis.has(row.name));
                return (
                  <tr
                    key={row.name}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    aria-selected={selection ? coche : undefined}
                    className={`border-b border-line last:border-0 transition-colors ${
                      coche ? "bg-accent-soft/60" : ""
                    } ${onRowClick ? "cursor-pointer hover:bg-surface-2" : ""}`}
                  >
                    {selection ? (
                      <td className="w-10 px-2 py-1.5 sm:pl-3">
                        <CaseSelection
                          coche={coche}
                          libelle={nommer(row)}
                          onChange={(etendre) => cocher(row, etendre)}
                        />
                      </td>
                    ) : null}
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 text-ink sm:px-5 ${
                          col.align === "right"
                            ? "text-right tabular-nums"
                            : "text-left"
                        } ${col.secondary ? "hidden lg:table-cell" : ""} ${
                          col.nowrap ? "whitespace-nowrap" : ""
                        }`}
                      >
                        {col.cell ? col.cell(row) : String(col.value?.(row) ?? "")}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={pageCourante} total={lignes.length} parPage={parPage} onPage={allerPage} />
    </div>
  );
}
