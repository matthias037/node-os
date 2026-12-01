"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { useCountUp } from "@/lib/use-count-up";
import { useSoldeCredits } from "@/lib/use-solde-credits";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("fr-FR").format(value);
}

/**
 * Formate une date de renouvellement, ou `null` quand il n'y en a pas.
 *
 * ⚠️  `Intl.DateTimeFormat.format()` sur une date invalide ne renvoie PAS une
 *     chaîne vide : il lève `RangeError: Invalid time value`. Et ce composant vit
 *     dans la barre latérale, donc son plantage emportait le tableau de bord, le
 *     hub, les paramètres et les pages IA.
 *
 *     C'est exactement ce qui arrivait à tout tenant Freemium : `/api/credits`
 *     renvoie `renewsOn: ""` en l'absence d'abonnement Stripe, ce qui est le cas
 *     de tous les comptes créés par l'inscription.
 */
function formatRenewal(iso: string | null | undefined): string | null {
  if (!iso) return null;

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/**
 * Palier de santé du solde.
 *
 * La couleur ne porte JAMAIS l'information seule (WCAG 1.4.1) : chaque palier
 * dégradé ajoute une mention écrite sous la barre, reprise dans le libellé
 * accessible de la jauge.
 */
type CreditTone = "ok" | "low" | "critical";

const TONES: Record<
  CreditTone,
  { bar: string; text: string; label: string | null }
> = {
  ok: { bar: "bg-ok", text: "text-ink-faint", label: null },
  low: { bar: "bg-warn", text: "text-warn", label: "Solde faible" },
  critical: { bar: "bg-danger", text: "text-danger", label: "Solde critique" },
};

/** Seuils exprimés en pourcentage restant. */
export function creditTone(remainingPercent: number): CreditTone {
  if (remainingPercent < 20) return "critical";
  if (remainingPercent < 50) return "low";
  return "ok";
}

/**
 * Credit balance panel pinned at the top of the sidebar: big number, prepaid
 * detail, consumption bar. Clicking it opens the full breakdown.
 */
export function CreditsBlock() {
  // Lecture, mises à jour annoncées et relecture au retour sur l'onglet :
  // voir `useSoldeCredits`.
  const credits = useSoldeCredits();
  const [open, setOpen] = useState(false);

  const used = credits ? credits.included - credits.balance : 0;
  // Starts at 0 so the bar grows into place once the payload lands.
  const remainingPercent = credits
    ? Math.max(0, Math.min(100, Math.round((credits.balance / credits.included) * 100)))
    : 0;
  const animatedBalance = useCountUp(credits?.balance ?? null);
  const tone = TONES[creditTone(remainingPercent)];
  const renewal = formatRenewal(credits?.renewsOn);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-line-strong hover:bg-surface-2"
        aria-label="Voir le détail des crédits"
      >
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-semibold tabular-nums tracking-tight text-ink">
            {animatedBalance !== null ? formatNumber(animatedBalance) : "—"}
          </span>
          <span className="text-xs text-ink-muted">crédits</span>
        </div>

        <p className="mt-0.5 text-[11px] text-ink-faint">
          {credits
            ? `sur ${formatNumber(credits.included)} inclus ce mois-ci`
            : "chargement…"}
        </p>

        <div
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-hover"
          role="progressbar"
          aria-valuenow={remainingPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={
            tone.label
              ? `Crédits restants — ${tone.label.toLowerCase()}`
              : "Crédits restants"
          }
        >
          <div
            className={`h-full rounded-full transition-[width,background-color] duration-700 ease-out ${tone.bar}`}
            style={{ width: `${remainingPercent}%` }}
          />
        </div>

        {/* Doublon écrit du signal coloré : indispensable pour qui ne
            distingue pas le vert de l'orange ou du rouge. */}
        {credits && tone.label ? (
          <p className={`mt-1.5 text-[11px] font-medium ${tone.text}`}>
            {tone.label} · {remainingPercent} % restants
          </p>
        ) : null}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Crédits">
        {credits ? (
          <div className="space-y-6">
            <div className="rounded-xl border border-line bg-surface-2 p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                Solde restant
              </p>
              <p className="mt-1.5 text-3xl font-semibold tabular-nums text-ink">
                {formatNumber(credits.balance)}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                sur {formatNumber(credits.included)} inclus ce mois-ci
              </p>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-ink-muted">Consommés</dt>
                <dd className="font-medium tabular-nums text-ink">
                  {formatNumber(used)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-ink-muted">Formule actuelle</dt>
                <dd className="font-medium text-ink">{credits.planName}</dd>
              </div>
              {/* Un Freemium n'a pas de date de renouvellement : le dire est plus
                  juste qu'afficher une date inventée — et l'absence est la
                  situation normale, pas une anomalie. */}
              <div className="flex items-center justify-between">
                <dt className="text-ink-muted">
                  {renewal ? "Prochain renouvellement" : "Renouvellement"}
                </dt>
                <dd className="font-medium text-ink">
                  {renewal ?? "Sans abonnement en cours"}
                </dd>
              </div>
            </dl>

            <a
              href="/ia/credits"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent/10 px-4 py-2.5 text-sm font-bold text-accent-strong transition-colors hover:bg-accent/20"
            >
              Acheter des crédits IA
              <ArrowUpRight className="size-4 text-accent" />
            </a>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="skeleton h-28 rounded-xl" />
            <div className="skeleton h-4 w-2/3 rounded" />
          </div>
        )}
      </Sheet>
    </>
  );
}
