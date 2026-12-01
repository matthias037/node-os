"use client";

import { useCallback, useEffect, useState } from "react";
import { Filter, Loader2, TrendingDown, TrendingUp, TriangleAlert } from "lucide-react";

import type { CouvertureHistorique, Mouvements } from "@/lib/admin/instantanes";

/**
 * Dynamique du revenu récurrent : Net New MRR, churn, NRR, GRR.
 *
 * ── Ce que cet écran doit refuser de faire ──────────────────────────────────
 *
 * Afficher des zéros quand il ne sait pas. « 0 % de churn » se lit comme une
 * excellente nouvelle, alors que c'est le plus souvent « je n'ai pas encore
 * d'historique ». Tant que la profondeur est insuffisante, l'écran dit ce qui
 * lui manque et depuis quand il compte — rien d'autre.
 */

interface Reponse {
  couverture: CouvertureHistorique;
  fenetre: number;
  tronquee?: boolean;
  mouvements: Mouvements | null;
}

function euros(cents: number): string {
  return (cents / 100).toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  });
}

/** Une ligne de la décomposition du Net New MRR. */
function Ligne({
  libelle,
  cents,
  signe,
}: {
  libelle: string;
  cents: number;
  signe: "plus" | "moins";
}) {
  const nul = cents === 0;
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <span className="text-[13px] text-ink">{libelle}</span>
      <span
        className={`text-[13px] tabular-nums ${
          nul
            ? "text-ink-faint"
            : signe === "plus"
              ? "text-[var(--color-success,#16a34a)]"
              : "text-[var(--color-danger)]"
        }`}
      >
        {signe === "plus" ? "+" : "−"}
        {euros(cents)}
      </span>
    </div>
  );
}

export function MouvementsMrrPanneau() {
  const [data, setData] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [jours, setJours] = useState<7 | 30 | 90>(30);

  const charger = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/mouvements?jours=${jours}`, {
        cache: "no-store",
      });
      if (!r.ok) {
        const corps = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(corps.message ?? "Indicateurs indisponibles.");
      }
      setData((await r.json()) as Reponse);
      setErreur(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Indicateurs indisponibles.");
    }
  }, [jours]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  if (erreur) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
        <p className="text-[13px] text-ink">{erreur}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted">
        <Loader2 className="size-4 animate-spin" />
        Chargement…
      </p>
    );
  }

  const { couverture, mouvements } = data;

  // ── Rien à dire, et le dire ──────────────────────────────────────────────
  if (!mouvements || couverture.joursCouverts < 2) {
    return (
      <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h3 className="text-sm font-semibold text-ink">Dynamique du revenu</h3>
        <p className="text-[13px] text-ink-muted">
          {couverture.joursCouverts === 0
            ? "L'historique des abonnements commence à la première photo quotidienne. Aucune n'a encore été prise."
            : `Une seule journée photographiée (${couverture.premierJour}). Il en faut deux pour mesurer un mouvement.`}
        </p>
        <p className="text-[12px] text-ink-faint">
          Ces indicateurs comparent un avant à un après. Ils apparaîtront d&apos;eux-mêmes
          dès demain, puis gagneront en sens à mesure que l&apos;historique s&apos;allonge.
        </p>
      </div>
    );
  }

  const m = mouvements;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="size-4 text-ink-faint" />
        {([7, 30, 90] as const).map((j) => (
          <button
            key={j}
            type="button"
            onClick={() => setJours(j)}
            className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
              j === jours
                ? "bg-accent text-white"
                : "text-ink-muted hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {j} jours
          </button>
        ))}
      </div>

      {/* Dire quand la fenêtre demandée dépasse ce qu'on sait. */}
      {data.tronquee ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          <p className="text-[13px] text-ink">
            L&apos;historique ne remonte qu&apos;au{" "}
            <span className="font-semibold">{couverture.premierJour}</span> : la
            comparaison porte sur cette période, plus courte que les {jours} jours
            demandés.
          </p>
        </div>
      ) : null}

      {couverture.trous > 0 ? (
        <p className="text-[12px] text-ink-faint">
          {couverture.trous}{" "}jour(s) sans photo dans l&apos;intervalle. Un jour manqué ne
          se reconstruit pas ; les bornes de la comparaison, elles, sont exactes.
        </p>
      ) : null}

      {/* ── Le chiffre qui compte ───────────────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Net New MRR
          </p>
          <p
            className={`mt-1 flex items-center gap-1.5 text-2xl font-semibold tabular-nums ${
              m.netNewCents >= 0
                ? "text-[var(--color-success,#16a34a)]"
                : "text-[var(--color-danger)]"
            }`}
          >
            {m.netNewCents >= 0 ? (
              <TrendingUp className="size-5" />
            ) : (
              <TrendingDown className="size-5" />
            )}
            {euros(m.netNewCents)}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            NRR
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
            {m.nrrPct === null ? "—" : `${m.nrrPct} %`}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-faint">
            {m.nrrPct === null
              ? "aucun revenu au départ"
              : m.nrrPct >= 110
                ? "excellent : la base croît seule"
                : m.nrrPct >= 100
                  ? "la base se maintient sans nouveaux clients"
                  : "la base fond : les nouveaux comblent un trou"}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Quick Ratio
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
            {m.quickRatio === null ? "—" : m.quickRatio}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-faint">
            {m.quickRatio === null
              ? "rien de perdu sur la période"
              : m.quickRatio >= 4
                ? "croissance très saine"
                : "chaque euro gagné en compense un perdu"}
          </p>
        </div>
      </div>

      {/* ── D'où vient le Net New ───────────────────────────────────────── */}
      <div className="space-y-1 rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 text-sm font-semibold text-ink">
          Décomposition, du {m.debut} au {m.fin}
        </h3>
        <Ligne libelle="Nouveaux clients" cents={m.nouveauCents} signe="plus" />
        <Ligne libelle="Expansion (montée en gamme, sièges ajoutés)" cents={m.expansionCents} signe="plus" />
        <Ligne libelle="Contraction (descente, sièges retirés)" cents={m.contractionCents} signe="moins" />
        <Ligne libelle="Churn (clients partis)" cents={m.churnCents} signe="moins" />
        <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-line pt-2">
          <span className="text-[13px] font-semibold text-ink">Net New MRR</span>
          <span className="text-[13px] font-semibold tabular-nums text-ink">
            {euros(m.netNewCents)}
          </span>
        </div>
      </div>

      {/* ── Rétention et grille tarifaire ───────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Rétention</h3>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">GRR (brut, hors montées)</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {m.grrPct === null ? "—" : `${m.grrPct} %`}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">Churn clients (logo)</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {m.logoChurnPct === null ? "—" : `${m.logoChurnPct} %`}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">Clients</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {m.clientsDebut} → {m.clientsFin}
            </span>
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Grille tarifaire</h3>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">ARPA</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {m.arpaCents === null ? "—" : euros(m.arpaCents)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">MRR</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {euros(m.mrrDebutCents)} → {euros(m.mrrFinCents)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-ink">ARR (fin de période)</span>
            <span className="text-[13px] tabular-nums text-ink-muted">
              {euros(m.mrrFinCents * 12)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
