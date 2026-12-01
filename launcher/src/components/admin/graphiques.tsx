"use client";

import { nombre } from "@/lib/admin/format";

/**
 * Les graphiques des pages d'exploitation — sans bibliothèque.
 *
 * ── Pourquoi des barres HTML et une courbe SVG ──────────────────────────────
 *
 * Une barre par jour se lit sur un téléphone, se survole pour lire la valeur
 * exacte, et ne demande aucun axe à interpréter. La courbe ne sert qu'au
 * revenu, dont la lecture est celle d'une TENDANCE, pas d'un jour.
 *
 * ── Ce qu'un graphique ne doit jamais faire ─────────────────────────────────
 *
 * Sauter un jour vide (la série arrive complète, voir `lib/admin/jours.ts`),
 * ni présenter le jour en cours comme un jour fini : il est dessiné en clair,
 * et dit « en cours ».
 */

export interface PointGraphique {
  cle: string;
  /** Ce que dit l'axe et l'infobulle : « mer. 16 sept. ». */
  libelle: string;
  valeur: number;
  /** Une seconde mesure, dite dans l'infobulle seulement. */
  secondaire?: number;
  /** Le jour en cours : dessiné en clair. */
  partiel?: boolean;
}

/** Les libellés d'axe, au plus `maximum`, répartis sur la largeur. */
export function indicesEtiquettes(n: number, maximum = 6): number[] {
  if (n <= maximum) return Array.from({ length: n }, (_, i) => i);
  const pas = (n - 1) / (maximum - 1);
  return Array.from({ length: maximum }, (_, i) => Math.round(i * pas));
}

export function GraphiqueBarres({
  points,
  format = nombre,
  formatSecondaire = nombre,
  libelleValeur,
  libelleSecondaire,
  hauteur = 180,
}: {
  points: readonly PointGraphique[];
  format?: (v: number) => string;
  formatSecondaire?: (v: number) => string;
  libelleValeur: string;
  libelleSecondaire?: string;
  hauteur?: number;
}) {
  if (points.length === 0) {
    return <p className="text-[13px] text-ink-faint">Rien à dessiner sur cette période.</p>;
  }
  const max = Math.max(...points.map((p) => p.valeur), 1);
  const etiquettes = new Set(indicesEtiquettes(points.length));
  const total = points.reduce((s, p) => s + p.valeur, 0);

  return (
    <div>
      <div className="flex gap-2">
        {/* L'échelle : le maximum et sa moitié, pour situer sans axe. */}
        <div className="flex w-12 shrink-0 flex-col justify-between text-right text-[10px] tabular-nums text-ink-faint" style={{ height: hauteur }}>
          <span>{format(max)}</span>
          <span>{format(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: hauteur }}>
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-line" />
          <div className="flex h-full items-end gap-px">
            {points.map((p) => (
              <div key={p.cle} className="group relative flex h-full min-w-[3px] flex-1 items-end">
                <div
                  className={`w-full rounded-t-sm transition-colors ${
                    p.partiel ? "bg-accent/35 group-hover:bg-accent/60" : "bg-accent/80 group-hover:bg-accent"
                  }`}
                  style={{ height: `${Math.max((p.valeur / max) * 100, p.valeur > 0 ? 2 : 0)}%` }}
                />
                <div
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11px] text-white shadow-md group-hover:block"
                >
                  <span className="font-medium">{p.libelle}</span>
                  {p.partiel ? <span className="text-white/60"> · en cours</span> : null}
                  <br />
                  {format(p.valeur)} {libelleValeur}
                  {p.secondaire !== undefined && libelleSecondaire
                    ? ` · ${formatSecondaire(p.secondaire)} ${libelleSecondaire}`
                    : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* L'axe : quelques libellés, posés à leur place. */}
      <div className="relative ml-14 mt-1.5 h-4 text-[10px] text-ink-faint">
        {points.map((p, i) =>
          etiquettes.has(i) ? (
            <span
              key={p.cle}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: points.length > 1 ? `${(i / (points.length - 1)) * 100}%` : "50%" }}
            >
              {p.libelle}
            </span>
          ) : null,
        )}
      </div>
      <p className="mt-2 text-[11px] text-ink-faint">
        {format(total)} {libelleValeur} sur la période · maximum {format(max)}
      </p>
    </div>
  );
}

export function GraphiqueLigne({
  points,
  format = nombre,
  libelleValeur,
  hauteur = 160,
}: {
  points: readonly PointGraphique[];
  format?: (v: number) => string;
  libelleValeur: string;
  hauteur?: number;
}) {
  if (points.length === 0) {
    return <p className="text-[13px] text-ink-faint">Rien à dessiner sur cette période.</p>;
  }
  const valeurs = points.map((p) => p.valeur);
  const max = Math.max(...valeurs, 1);
  const min = Math.min(...valeurs, 0);
  const etendue = max - min || 1;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * 100 : 50);
  const y = (v: number) => 100 - ((v - min) / etendue) * 100;
  const trace = points.map((p, i) => `${x(i)},${y(p.valeur)}`).join(" ");
  const aire = `0,100 ${trace} 100,100`;
  const etiquettes = new Set(indicesEtiquettes(points.length));

  return (
    <div>
      <div className="flex gap-2">
        <div className="flex w-16 shrink-0 flex-col justify-between text-right text-[10px] tabular-nums text-ink-faint" style={{ height: hauteur }}>
          <span>{format(max)}</span>
          <span>{format(min)}</span>
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: hauteur }}>
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <polygon points={aire} className="fill-accent/10" />
            <polyline
              points={trace}
              fill="none"
              className="stroke-accent"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
            />
          </svg>
          {/* Les infobulles : une cellule invisible par point. */}
          <div className="absolute inset-0 flex">
            {points.map((p, i) => (
              <div key={p.cle} className="group relative flex-1">
                <div
                  className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent opacity-0 transition-opacity group-hover:opacity-100"
                  style={{ left: `${points.length > 1 ? 50 : 50}%`, top: `${y(p.valeur)}%` }}
                  aria-hidden="true"
                />
                <div
                  role="tooltip"
                  className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11px] text-white shadow-md group-hover:block ${
                    i > points.length / 2 ? "right-0" : "left-0"
                  }`}
                >
                  <span className="font-medium">{p.libelle}</span>
                  <br />
                  {format(p.valeur)} {libelleValeur}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="relative ml-[4.5rem] mt-1.5 h-4 text-[10px] text-ink-faint">
        {points.map((p, i) =>
          etiquettes.has(i) ? (
            <span
              key={p.cle}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${x(i)}%` }}
            >
              {p.libelle}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** Une ligne de petites barres, sans axe : pour une tuile de la vue d'ensemble. */
export function MiniBarres({ valeurs, hauteur = 36 }: { valeurs: readonly number[]; hauteur?: number }) {
  const max = Math.max(...valeurs, 1);
  return (
    <div className="flex items-end gap-px" style={{ height: hauteur }} aria-hidden="true">
      {valeurs.map((v, i) => (
        <div
          key={i}
          className="min-w-[2px] flex-1 rounded-t-sm bg-accent/60"
          style={{ height: `${Math.max((v / max) * 100, v > 0 ? 4 : 0)}%` }}
        />
      ))}
    </div>
  );
}
