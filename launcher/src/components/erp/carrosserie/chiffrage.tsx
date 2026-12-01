"use client";

import { Plus, Recycle, Trash2 } from "lucide-react";

import { Button } from "@/components/erp/button";
import { inputClasses } from "@/components/erp/field";
import { formaterEuros } from "@/components/erp/line-items";
import {
  CHOCS_MAX,
  LIBELLES_NATURE,
  NATURES,
  PIECES_MAX,
  ZONES,
  arrondi,
  chocVide,
  heuresDuChoc,
  montantPiece,
  pieceVide,
  type Choc,
  type LignePiece,
  type Nature,
  type Taux,
} from "@/lib/erp/carrosserie";

/**
 * Le chiffrage d'un dossier, choc par choc (17/10/2026).
 *
 * Un choc = une zone du véhicule, ses pièces, et ses heures par nature
 * (tôlerie T1 / T2 / T3, peinture, mécanique). Les montants se calculent au
 * taux de l'atelier ; les ingrédients peinture suivent les heures de peinture.
 *
 * Sous 640 px, une pièce se lit en carte (libellé, puis quantité / prix /
 * remise sur une ligne) : le tableau à six colonnes n'y tient pas.
 */

/** Un nombre saisi, virgule comprise ; vide = 0. */
export function lireNombre(v: string): number {
  const n = Number(v.replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function ChampNombre({
  valeur,
  onChange,
  libelle,
  suffixe,
  sous,
  pas = "0.1",
}: {
  valeur: number;
  onChange: (n: number) => void;
  libelle: string;
  suffixe?: string;
  /** Une précision après le libellé, plus discrète (le taux de l'heure). */
  sous?: string;
  pas?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-[11px] font-medium text-ink-muted">
        {libelle}
        {sous ? <span className="font-normal text-ink-faint"> · {sous}</span> : null}
      </span>
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={pas}
          aria-label={libelle}
          value={valeur === 0 ? "" : valeur}
          placeholder="0"
          onChange={(e) => onChange(lireNombre(e.target.value))}
          className={`${inputClasses(false)} ${suffixe ? "pr-8" : ""} text-right tabular-nums`}
        />
        {suffixe ? <span className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-[12px] text-ink-faint">{suffixe}</span> : null}
      </span>
    </label>
  );
}

export function EditeurDeChiffrage({
  chocs,
  taux,
  onChange,
  lectureSeule = false,
}: {
  chocs: Choc[];
  taux: Taux;
  onChange: (chocs: Choc[]) => void;
  lectureSeule?: boolean;
}) {
  const changerChoc = (id: string, f: (c: Choc) => Choc) => onChange(chocs.map((c) => (c.id === id ? f(c) : c)));
  const changerPiece = (choc: string, piece: string, f: (p: LignePiece) => LignePiece) =>
    changerChoc(choc, (c) => ({ ...c, pieces: c.pieces.map((p) => (p.id === piece ? f(p) : p)) }));

  return (
    // Un `fieldset` désactivé désactive toutes ses saisies d'un coup : un dossier
    // restitué se relit, il ne se modifie plus par mégarde.
    // `@container` : la grille des pièces suit la largeur du BLOC, pas celle de
    // l'écran — à côté des totaux, sur un portable, il n'a que 500 px.
    <fieldset disabled={lectureSeule} className="@container min-w-0 space-y-4">
      {chocs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-muted">
          Aucun choc chiffré. Ajoutez la première zone touchée : ses pièces, puis ses heures.
        </p>
      ) : null}

      {chocs.map((choc, rang) => {
        const pieces = choc.pieces.reduce((s, p) => s + montantPiece(p), 0);
        const mo = NATURES.reduce((s, n) => s + arrondi(choc.heures[n] * taux.heures[n]), 0);
        return (
          <div key={choc.id} className="rounded-2xl border border-line bg-surface-2/40 p-4" data-choc={rang + 1}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-red-500 to-rose-700 text-[12px] font-bold text-white">{rang + 1}</span>
              <select
                aria-label="Zone du choc"
                disabled={lectureSeule}
                value={choc.zone}
                onChange={(e) => changerChoc(choc.id, (c) => ({ ...c, zone: e.target.value }))}
                className={`${inputClasses(false)} w-auto min-w-0 flex-1 font-semibold sm:max-w-60`}
              >
                {[...new Set([...ZONES, choc.zone])].map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
              <span className="ml-auto text-[13px] font-semibold tabular-nums text-ink">{formaterEuros(arrondi(pieces + mo))} HT</span>
              {!lectureSeule ? (
                <button
                  type="button"
                  aria-label={`Retirer le choc ${choc.zone}`}
                  onClick={() => {
                    if (choc.pieces.length + heuresDuChoc(choc) > 0 && !window.confirm(`Retirer le choc « ${choc.zone} » et son chiffrage ?`)) return;
                    onChange(chocs.filter((c) => c.id !== choc.id));
                  }}
                  className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-[var(--color-danger)]"
                >
                  <Trash2 className="size-4" />
                </button>
              ) : null}
            </div>

            {/* Les pièces */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Pièces</p>
              {choc.pieces.length === 0 ? <p className="text-[13px] text-ink-muted">Aucune pièce : réparation sans remplacement.</p> : null}
              {choc.pieces.map((p) => (
                <div key={p.id} className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface p-2.5 @2xl:grid-cols-[1fr_7rem_4.5rem_6.5rem_5rem_auto] @2xl:items-end @2xl:border-0 @2xl:bg-transparent @2xl:p-0">
                  <label className="col-span-2 block min-w-0 @2xl:col-span-1">
                    <span className="mb-1 block text-[11px] font-medium text-ink-muted">Pièce</span>
                    <input
                      disabled={lectureSeule}
                      value={p.libelle}
                      placeholder="Pare-chocs avant"
                      onChange={(e) => changerPiece(choc.id, p.id, (x) => ({ ...x, libelle: e.target.value.slice(0, 140) }))}
                      className={inputClasses(false)}
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[11px] font-medium text-ink-muted">Référence</span>
                    <input
                      disabled={lectureSeule}
                      value={p.reference}
                      placeholder="Réf."
                      onChange={(e) => changerPiece(choc.id, p.id, (x) => ({ ...x, reference: e.target.value.slice(0, 60) }))}
                      className={inputClasses(false)}
                    />
                  </label>
                  <ChampNombre libelle="Qté" pas="1" valeur={p.quantite} onChange={(n) => changerPiece(choc.id, p.id, (x) => ({ ...x, quantite: n }))} />
                  <ChampNombre libelle="Prix HT" suffixe="€" pas="0.01" valeur={p.prix} onChange={(n) => changerPiece(choc.id, p.id, (x) => ({ ...x, prix: n }))} />
                  <ChampNombre libelle="Remise" suffixe="%" pas="1" valeur={p.remise} onChange={(n) => changerPiece(choc.id, p.id, (x) => ({ ...x, remise: Math.min(n, 100) }))} />
                  <div className="col-span-3 flex items-center justify-between gap-2 @2xl:col-span-1 @2xl:pb-1.5">
                    <button
                      type="button"
                      disabled={lectureSeule}
                      aria-pressed={p.reemploi}
                      title="Pièce de réemploi (économie circulaire)"
                      onClick={() => changerPiece(choc.id, p.id, (x) => ({ ...x, reemploi: !x.reemploi }))}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium transition-colors ${
                        p.reemploi ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "text-ink-faint hover:bg-surface-hover"
                      }`}
                    >
                      <Recycle className="size-3.5" />
                      <span className="@2xl:hidden">Réemploi</span>
                    </button>
                    {!lectureSeule ? (
                      <button
                        type="button"
                        aria-label="Retirer la pièce"
                        onClick={() => changerChoc(choc.id, (c) => ({ ...c, pieces: c.pieces.filter((x) => x.id !== p.id) }))}
                        className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-[var(--color-danger)]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {!lectureSeule && choc.pieces.length < PIECES_MAX ? (
                <Button icon={Plus} variant="ghost" onClick={() => changerChoc(choc.id, (c) => ({ ...c, pieces: [...c.pieces, pieceVide()] }))}>
                  Ajouter une pièce
                </Button>
              ) : null}
            </div>

            {/* Les heures */}
            <div className="mt-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Main-d&apos;œuvre</p>
              <div className="grid grid-cols-2 gap-2 @md:grid-cols-3 @2xl:grid-cols-5">
                {NATURES.map((n: Nature) => (
                  <ChampNombre
                    key={n}
                    libelle={LIBELLES_NATURE[n].libelle}
                    sous={`${taux.heures[n]} €/h`}
                    suffixe="h"
                    valeur={choc.heures[n]}
                    onChange={(h) => changerChoc(choc.id, (c) => ({ ...c, heures: { ...c.heures, [n]: Math.min(h, 999) } }))}
                  />
                ))}
              </div>
            </div>
          </div>
        );
      })}

      {!lectureSeule && chocs.length < CHOCS_MAX ? (
        <Button
          icon={Plus}
          onClick={() => {
            const pris = new Set(chocs.map((c) => c.zone));
            onChange([...chocs, chocVide(ZONES.find((z) => !pris.has(z)) ?? "Avant")]);
          }}
        >
          Ajouter un choc
        </Button>
      ) : null}
    </fieldset>
  );
}
