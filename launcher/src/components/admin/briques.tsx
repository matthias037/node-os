"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";

/**
 * Les briques communes des pages d'exploitation : la lecture d'une route
 * `/api/admin/*`, la carte, le chiffre, la nature d'un chiffre, le choix de
 * fenêtre.
 *
 * ── Le parti pris d'affichage ───────────────────────────────────────────────
 *
 * Chaque bloc annonce la NATURE de son chiffre. « Mesuré » vient d'un
 * enregistrement réel ; « théorique » d'un calcul à partir des forfaits, sans
 * qu'aucun règlement n'ait été constaté ; « indicative » combine les deux, et ne
 * vaut donc pas mieux que le plus faible des deux. Un tableau de bord qui
 * présente un revenu théorique comme un encaissement est pire que pas de
 * tableau de bord : il donne confiance dans un chiffre faux.
 */

type Lecture<T> = { ok: true; data: T } | { ok: false; erreur: string };

/**
 * Lit une route d'exploitation, et la relit quand l'adresse change.
 *
 * La lecture seule ne touche pas à l'état : elle rend un résultat, appliqué
 * après un `await` — donc jamais en cascade dans l'effet. `fetch` peut lever
 * synchronement (URL invalide, extension) : le réseau est rattrapé sur la
 * promesse, pas dans un bloc `catch`.
 */
export function useLectureAdmin<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  // Une autre fenêtre demandée : on repasse en chargement PENDANT le rendu,
  // pas dans un effet — la donnée de l'ancienne fenêtre ne doit pas rester
  // affichée sous le nouveau titre le temps de l'aller-retour.
  const [urlAffichee, setUrlAffichee] = useState(url);
  if (urlAffichee !== url) {
    setUrlAffichee(url);
    setChargement(true);
  }

  const lire = useCallback(async (): Promise<Lecture<T>> => {
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (!r) return { ok: false, erreur: "Données indisponibles." };
    const b = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, erreur: b?.message ?? `Le serveur a répondu ${r.status}.` };
    return { ok: true, data: b as T };
  }, [url]);

  const appliquer = useCallback((r: Lecture<T>) => {
    if (r.ok) {
      setData(r.data);
      setErreur(null);
    } else {
      setErreur(r.erreur);
    }
    setChargement(false);
  }, []);

  useEffect(() => {
    // ⚠️  `vivant` : l'écran d'exploitation se ferme souvent avant la fin d'un
    //     calcul qui interroge toute la population. Sans ce garde, on écrivait
    //     dans l'état d'un composant démonté.
    let vivant = true;
    void lire().then((r) => {
      if (vivant) appliquer(r);
    });
    return () => {
      vivant = false;
    };
  }, [lire, appliquer]);

  const recharger = useCallback(async () => {
    setChargement(true);
    appliquer(await lire());
  }, [lire, appliquer]);

  return { data, erreur, chargement, recharger };
}

export function Nature({ children }: { children: string }) {
  return (
    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-faint">
      {children}
    </span>
  );
}

export function Carte({
  titre,
  icone,
  nature,
  action,
  children,
  className = "",
}: {
  titre: string;
  icone?: React.ReactNode;
  nature?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`animate-rise rounded-2xl border border-line bg-surface p-5 ${className}`}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          {icone ? <span className="text-ink-muted">{icone}</span> : null}
          {titre}
        </h2>
        <div className="flex items-center gap-2">
          {nature ? <Nature>{nature}</Nature> : null}
          {action}
        </div>
      </header>
      {children}
    </section>
  );
}

export function Chiffre({
  valeur,
  libelle,
  accent,
  ton,
}: {
  valeur: string;
  libelle: string;
  accent?: boolean;
  ton?: "ok" | "warn" | "danger";
}) {
  const teinte = accent
    ? "text-accent-strong"
    : ton === "ok"
      ? "text-[var(--color-ok)]"
      : ton === "warn"
        ? "text-[var(--color-warn)]"
        : ton === "danger"
          ? "text-[var(--color-danger)]"
          : "text-ink";
  return (
    <div>
      <p className={`text-lg font-bold tracking-tight tabular-nums sm:text-2xl ${teinte}`}>{valeur}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{libelle}</p>
    </div>
  );
}

export const FENETRES = [7, 30, 90, 365] as const;
export type Fenetre = (typeof FENETRES)[number];

export function ChoixFenetre({
  valeur,
  onChange,
  choix = FENETRES,
}: {
  valeur: number;
  onChange: (f: Fenetre) => void;
  choix?: readonly Fenetre[];
}) {
  return (
    <div role="group" aria-label="Période" className="flex flex-wrap gap-1 rounded-lg border border-line p-0.5">
      {choix.map((f) => (
        <button
          key={f}
          type="button"
          aria-pressed={f === valeur}
          onClick={() => onChange(f)}
          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
            f === valeur ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          {f === 365 ? "1 an" : `${f} jours`}
        </button>
      ))}
    </div>
  );
}

export function BoutonActualiser({ enCours, onClick }: { enCours: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={enCours}
      className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2 disabled:opacity-60"
    >
      <RefreshCw className={`size-3.5 ${enCours ? "animate-spin" : ""}`} />
      Actualiser
    </button>
  );
}

export function EnChargement({ texte = "Calcul des indicateurs…" }: { texte?: string }) {
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-ink-muted">
      <Loader2 className="size-4 animate-spin" />
      {texte}
    </p>
  );
}

export function Erreur({ message, onReessayer }: { message: string; onReessayer?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-line bg-[var(--color-danger-soft)] p-4 text-sm text-[var(--color-danger)]">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-medium">{message}</p>
        {onReessayer ? (
          <button type="button" onClick={onReessayer} className="mt-2 text-xs font-medium underline">
            Réessayer
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** L'en-tête d'une page d'exploitation : titre, phrase, et les commandes. */
export function EnTetePage({
  titre,
  description,
  children,
}: {
  titre: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-ink">{titre}</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-muted">{description}</p>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}
