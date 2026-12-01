"use client";

import { useId, useState } from "react";
import type { Point } from "@/lib/tableau/series-calcul";

/**
 * Les graphiques du tableau de bord, dessinés en SVG sans bibliothèque
 * (26/10/2026). Ils remplissent le bloc qui les porte, quelle que soit sa
 * taille ; la valeur exacte s'affiche au survol ou au toucher.
 */

export type Unite = "euros" | "nombre" | "credits";

const PALETTE = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#0ea5e9", "#84cc16", "#a855f7", "#f97316"];

export function formater(v: number, unite: Unite, court = false): string {
  if (unite === "euros") {
    if (court && Math.abs(v) >= 1000) return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(v / 1000)} k€`;
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  }
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(v);
}

function Vide() {
  return <p className="grid h-full place-items-center text-sm text-ink-faint">Aucune donnée pour l&apos;instant</p>;
}

/** Barres ou courbe : les deux partagent leurs axes. */
export function GraphiqueTemps({ points, unite, forme }: { points: Point[]; unite: Unite; forme: "barres" | "courbe" }) {
  const id = useId();
  const [survol, setSurvol] = useState<number | null>(null);
  if (points.length === 0 || points.every((p) => p.valeur === 0)) return <Vide />;
  const L = 600;
  const H = 260;
  const g = 44; // marge gauche (valeurs)
  const b = 28; // marge basse (libellés)
  const max = Math.max(...points.map((p) => p.valeur), 0) || 1;
  const min = Math.min(...points.map((p) => p.valeur), 0);
  const etendue = max - min || 1;
  const largeur = (L - g - 8) / points.length;
  const y = (v: number) => 10 + (H - b - 10) * (1 - (v - min) / etendue);
  const x = (i: number) => g + largeur * i + largeur / 2;
  const graduations = [min, min + etendue / 2, max];
  const pas = Math.ceil(points.length / 8);
  const actif = survol !== null ? points[survol] : null;

  return (
    <div className="relative h-full w-full">
      <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" className="h-full w-full" role="img" aria-label="Graphique">
        <defs>
          <linearGradient id={`${id}-f`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
          </linearGradient>
        </defs>
        {graduations.map((v, i) => (
          <g key={i}>
            <line x1={g} x2={L - 4} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <text x={g - 6} y={y(v) + 4} textAnchor="end" className="fill-ink-faint text-[11px]">{formater(v, unite, true)}</text>
          </g>
        ))}
        {forme === "barres"
          ? points.map((p, i) => (
              <rect
                key={i}
                x={x(i) - largeur * 0.32}
                width={largeur * 0.64}
                y={Math.min(y(p.valeur), y(0))}
                height={Math.max(1, Math.abs(y(0) - y(p.valeur)))}
                rx="4"
                fill={survol === i ? "#4f46e5" : "#6366f1"}
                opacity={survol === null || survol === i ? 1 : 0.55}
                onMouseEnter={() => setSurvol(i)}
                onMouseLeave={() => setSurvol(null)}
                onClick={() => setSurvol(i)}
              />
            ))
          : (
            <>
              <path
                d={`M${x(0)},${y(0)} ${points.map((p, i) => `L${x(i)},${y(p.valeur)}`).join(" ")} L${x(points.length - 1)},${y(0)} Z`}
                fill={`url(#${id}-f)`}
              />
              <path d={points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.valeur)}`).join(" ")} fill="none" stroke="#6366f1" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              {points.map((p, i) => (
                <circle key={i} cx={x(i)} cy={y(p.valeur)} r={survol === i ? 5 : 3} fill="#6366f1" onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)} onClick={() => setSurvol(i)} />
              ))}
            </>
          )}
        {points.map((p, i) =>
          i % pas === 0 ? (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" className="fill-ink-faint text-[11px]">{p.libelle}</text>
          ) : null,
        )}
      </svg>
      {actif ? (
        <span className="pointer-events-none absolute right-2 top-1 rounded-lg bg-ink px-2 py-1 text-[11px] font-medium text-white shadow">
          {actif.libelle} · {formater(actif.valeur, unite)}
        </span>
      ) : null}
    </div>
  );
}

/** L'anneau : des parts d'un total, avec sa légende. */
export function GraphiqueAnneau({ points, unite }: { points: Point[]; unite: Unite }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const total = points.reduce((t, p) => t + Math.max(0, p.valeur), 0);
  if (total <= 0) return <Vide />;
  const r = 42;
  const c = 2 * Math.PI * r;
  const parts = points.slice(0, 8);
  const longueurs = parts.map((p) => (Math.max(0, p.valeur) / total) * c);
  const debuts = longueurs.map((_, i) => longueurs.slice(0, i).reduce((t, x) => t + x, 0));
  const actif = survol !== null ? parts[survol] : null;
  return (
    <div className="flex h-full items-center gap-4">
      <svg viewBox="0 0 110 110" className="h-full max-h-56 w-auto shrink-0" role="img" aria-label="Répartition">
        {parts.map((p, i) => {
          const longueur = longueurs[i];
          return (
            <circle
              key={i}
              cx="55"
              cy="55"
              r={r}
              fill="none"
              stroke={PALETTE[i % PALETTE.length]}
              strokeWidth={survol === i ? 16 : 13}
              strokeDasharray={`${longueur} ${c - longueur}`}
              strokeDashoffset={-debuts[i]}
              transform="rotate(-90 55 55)"
              onMouseEnter={() => setSurvol(i)}
              onMouseLeave={() => setSurvol(null)}
            />
          );
        })}
        <text x="55" y="52" textAnchor="middle" className="fill-ink text-[11px] font-bold">{formater(actif?.valeur ?? total, unite, true)}</text>
        <text x="55" y="66" textAnchor="middle" className="fill-ink-faint text-[7px]">{actif ? actif.libelle.slice(0, 18) : "au total"}</text>
      </svg>
      <ul className="min-w-0 space-y-1 text-xs">
        {parts.map((p, i) => (
          <li key={i} className="flex items-center gap-2" onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 truncate text-ink">{p.libelle}</span>
            <span className="ml-auto shrink-0 tabular-nums text-ink-muted">{Math.round((Math.max(0, p.valeur) / total) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
