"use client";

import { useId, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { Secteur } from "@/config/vitrine";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";

/**
 * Les métiers, en onglets.
 *
 * ── Pourquoi des onglets et non six cartes ──────────────────────────────────
 *
 * Un dirigeant ne lit qu'un métier : le sien. Six cartes lui font parcourir
 * cinq secteurs qui ne le concernent pas avant d'arriver au bon ; un onglet
 * l'y amène d'un clic, et laisse la place de montrer QUATRE usages détaillés
 * plutôt que deux lignes.
 *
 * ── Tout est dans la page ───────────────────────────────────────────────────
 *
 * Les six panneaux sont rendus ; seuls les cinq inactifs sont masqués par
 * l'attribut `hidden`. Un moteur de recherche lit tout, un lecteur d'écran
 * suit les rôles `tablist` / `tab` / `tabpanel`, et sans script le premier
 * métier est visible.
 */
export function Secteurs({
  secteurs,
  noms,
}: {
  secteurs: Secteur[];
  /** Nom de chaque logiciel, par identifiant. */
  noms: Record<string, string>;
}) {
  const [actif, setActif] = useState(secteurs[0]?.id ?? "");
  const base = useId();

  return (
    // Symétrique (16/10/2026) : les métiers en une rangée centrée au-dessus,
    // le panneau centré dessous. Avant : une colonne d'onglets à gauche.
    <div className="grid gap-8">
      <div
        role="tablist"
        aria-label="Métiers"
        aria-orientation="horizontal"
        className="flex flex-wrap justify-center gap-2"
      >
        {secteurs.map((s) => {
          const selectionne = s.id === actif;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`${base}-onglet-${s.id}`}
              aria-selected={selectionne}
              aria-controls={`${base}-panneau-${s.id}`}
              onClick={() => setActif(s.id)}
              className={`shrink-0 rounded-full border px-4 py-2.5 text-[14px] font-medium transition-colors ${
                selectionne
                  ? "border-[var(--color-ink)] bg-[var(--color-ink)] text-white"
                  : "border-line bg-surface text-ink hover:border-line-strong"
              }`}
            >
              {s.titre}
            </button>
          );
        })}
      </div>

      {secteurs.map((s) => {
        const selectionne = s.id === actif;
        return (
          <div
            key={s.id}
            role="tabpanel"
            id={`${base}-panneau-${s.id}`}
            aria-labelledby={`${base}-onglet-${s.id}`}
            hidden={!selectionne}
            className="animate-fade mx-auto w-full max-w-4xl min-w-0 rounded-2xl border border-line bg-surface p-6 text-center sm:p-8"
          >
            <p className="text-[13px] text-ink-muted">{s.titre}</p>
            <h3 className="mx-auto mt-1.5 max-w-2xl text-balance text-[clamp(1.4rem,2.4vw,1.85rem)] font-medium leading-tight tracking-[-0.02em] text-ink">
              {s.pour}
            </h3>

            <ul className="mt-6 grid gap-3 text-left sm:grid-cols-2">
              {s.exemples.map((e) => (
                <li
                  key={e}
                  className="flex gap-2.5 rounded-xl border border-line bg-canvas px-4 py-3 text-[14px] leading-relaxed text-ink"
                >
                  <Check className="mt-1 size-4 shrink-0 text-accent" />
                  {e}
                </li>
              ))}
            </ul>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2 border-t border-line pt-5">
              <span className="mr-1 text-[12px] text-ink-muted">Avec :</span>
              {s.logiciels.map((id) => {
                const Icone = ICONES_LOGICIELS[id];
                return (
                  <a
                    key={id}
                    href={`/logiciels/${id}`}
                    className="group inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px] font-medium text-ink transition-colors hover:border-line-strong"
                  >
                    <span
                      className={`grid size-6 place-items-center rounded-full text-white ${degradeDe(id)}`}
                    >
                      {Icone ? <Icone className="size-3.5" strokeWidth={2} /> : null}
                    </span>
                    {noms[id] ?? id}
                    <ArrowRight className="size-3 text-ink-faint transition-transform group-hover:translate-x-0.5" />
                  </a>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
