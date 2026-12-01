"use client";

import type { ReactNode } from "react";
import { Incline } from "@/components/vitrine/scene";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";

/**
 * Le bureau du système — la première preuve que le produit existe.
 *
 * ── Ce qu'il montre ─────────────────────────────────────────────────────────
 *
 * L'accueil d'un espace client : ses onze tuiles, aux couleurs exactes du
 * produit (lues dans le catalogue), et devant elles deux écrans réels — pas des
 * pictogrammes. La composition se lit comme un poste de travail ouvert, ce qui
 * est précisément ce qu'on vend.
 *
 * ── Ce qui bouge, et pourquoi ───────────────────────────────────────────────
 *
 * Les tuiles entrent l'une après l'autre (45 ms d'écart : une vague, pas une
 * file), puis les deux écrans se posent. L'ensemble suit le pointeur de trois
 * degrés, à la souris seulement. Tout se termine à l'état de repos et ne
 * rejoue jamais ; `prefers-reduced-motion` neutralise le tout.
 *
 * ⚠️  Les extraits d'écran arrivent en `children` : ce sont des composants
 *     serveur, rendus là-bas et posés ici. Les importer dans ce fichier les
 *     enverrait au navigateur pour rien.
 */
export function Bureau({
  tuiles,
  ecrans,
}: {
  tuiles: Array<{ id: string; nom: string }>;
  /** Deux extraits, déjà rendus : le premier devant, le second derrière. */
  ecrans: [ReactNode, ReactNode];
}) {
  return (
    <Incline intensite={3}>
      <div className="relative mx-auto max-w-5xl">
        <div className="overflow-hidden rounded-[1.5rem] border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] shadow-[var(--shadow-ecran-nuit)] lg:overflow-visible">
          {/* Barre de fenêtre */}
          <div className="flex items-center gap-2 rounded-t-[1.5rem] border-b border-[var(--color-nuit-line)] bg-[var(--color-nuit)] px-5 py-3">
            <span className="size-2.5 rounded-full bg-[var(--color-nuit-line)]" />
            <span className="size-2.5 rounded-full bg-[var(--color-nuit-line)]" />
            <span className="size-2.5 rounded-full bg-[var(--color-nuit-line)]" />
            <span className="ml-3 text-[12px] font-medium text-[var(--color-nuit-ink)]">
              NØDE<span className="text-[var(--color-nuit-faint)]">/OS</span>
              <span className="mx-2 text-[var(--color-nuit-line)]">·</span>
              Vos logiciels
            </span>
          </div>

          {/* ── Symétrique (16/10/2026) ─────────────────────────────────
              Les tuiles en rangées centrées — quatre, quatre, trois —, puis
              les deux écrans côte à côte, inclinés en miroir et posés à
              cheval sur le bord bas de la fenêtre. Avant : les tuiles à
              gauche, les écrans entassés à droite. */}
          <div className="p-5 sm:p-6 lg:p-8">
            <ul className="flex flex-wrap justify-center gap-2.5 sm:gap-3" aria-label="Les logiciels du bureau">
              {tuiles.map((t, i) => {
                const Icone = ICONES_LOGICIELS[t.id];
                return (
                  <li
                    key={t.id}
                    className="animate-rise flex basis-[calc(50%-0.625rem)] items-center gap-3 rounded-xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit)]/70 px-3 py-2.5 sm:basis-[calc(33.333%-0.5rem)] lg:basis-[calc(25%-0.5625rem)]"
                    style={{ ["--delay" as string]: `${120 + i * 45}ms` }}
                  >
                    <span
                      className={`grid size-9 shrink-0 place-items-center rounded-lg text-white ${degradeDe(t.id)}`}
                    >
                      {Icone ? <Icone className="size-[18px]" strokeWidth={2} /> : null}
                    </span>
                    <span className="min-w-0 text-[12.5px] font-medium leading-snug text-white">{t.nom}</span>
                  </li>
                );
              })}
            </ul>

            {/* ── Les deux écrans, en miroir ───────────────────────────── */}
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:-mb-24 lg:mt-8 lg:gap-8">
              <div className="animate-rise min-w-0" style={{ ["--delay" as string]: "560ms" }}>
                <div className="lg:-rotate-[1.4deg]">{ecrans[0]}</div>
              </div>
              <div className="animate-rise min-w-0" style={{ ["--delay" as string]: "720ms" }}>
                <div className="lg:rotate-[1.4deg]">{ecrans[1]}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Incline>
  );
}
