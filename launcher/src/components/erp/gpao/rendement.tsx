"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Gauge, OctagonPause, ShieldCheck, Timer, Zap } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { lireRendement } from "@/lib/erp/gpao-api";
import {
  calculerRendement,
  couleurDeCause,
  dureeLisible,
  libelleDeCause,
  niveauDeTrs,
  type Rendement,
  type RendementDuPoste,
} from "@/lib/erp/aleas";

/**
 * Le rendement des machines (26/10/2026) — le TRS de chaque poste et ce qui
 * l'arrête, d'après la borne : temps pointé sur les fiches de travail, pièces
 * bonnes et rebutées, arrêts déclarés avec leur cause (`lib/erp/aleas.ts`).
 *
 * Des tuiles, une par machine ; un panneau à la fois pour la machine choisie ;
 * le calcul replié en bas.
 */

const PERIODES = [7, 30] as const;

const TEINTES = {
  bon: { texte: "text-[var(--color-ok)]", fond: "bg-[var(--color-ok)]" },
  moyen: { texte: "text-[var(--color-warn)]", fond: "bg-[var(--color-warn)]" },
  faible: { texte: "text-[var(--color-danger)]", fond: "bg-[var(--color-danger)]" },
  inconnu: { texte: "text-ink-faint", fond: "bg-ink-faint" },
} as const;

function pourcent(v: number | null): string {
  return v === null ? "—" : `${Math.round(v * 100)} %`;
}

function ton(v: number | null): "neutral" | "ok" | "warn" | "danger" {
  const n = niveauDeTrs(v);
  return n === "bon" ? "ok" : n === "moyen" ? "warn" : n === "faible" ? "danger" : "neutral";
}

export function RendementMachines() {
  const [jours, setJours] = useState<(typeof PERIODES)[number]>(7);
  const [resultat, setResultat] = useState<{ jours: number; rendement: Rendement; tronque: boolean; lu: number } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choisie, setChoisie] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    lireRendement(jours)
      .then((d) => {
        if (!vivant) return;
        setErreur(null);
        setResultat({ jours, rendement: calculerRendement(d), tronque: d.tronque, lu: d.fin });
      })
      .catch((e: unknown) => vivant && setErreur(e instanceof Error ? e.message : "Lecture impossible."));
    return () => {
      vivant = false;
    };
  }, [jours]);

  const r = resultat?.jours === jours ? resultat.rendement : null;
  const arretees = useMemo(() => (r ? r.postes.filter((p) => p.enCours) : []), [r]);
  const machine = r?.postes.find((p) => p.poste === choisie) ?? null;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Rendement des machines"
        description="Le TRS de chaque machine, et ce qui l'arrête."
        action={
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-xl border border-line bg-surface p-0.5">
              {PERIODES.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setJours(p)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    jours === p ? "bg-accent text-accent-ink" : "text-ink-muted hover:bg-surface-hover"
                  }`}
                >
                  {p} jours
                </button>
              ))}
            </span>
            <Link href="/erp/atelier" className={CLASSE_LIEN_BOUTON}>
              Pilotage
            </Link>
            <Link href="/erp/maintenance" className={CLASSE_LIEN_BOUTON}>
              Maintenance
            </Link>
          </span>
        }
      />

      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Lecture impossible" description={erreur} />
        </Section>
      ) : !r ? (
        <>
          <SkeletonStats />
          <Section flush>
            <SkeletonTable rows={4} />
          </Section>
        </>
      ) : r.postes.length === 0 ? (
        <Section>
          <EmptyState
            icon={Gauge}
            title={`Rien de pointé sur une machine ces ${jours} derniers jours`}
            description="À la borne, les opérateurs pointent « Production » sur le numéro de leur fiche de travail, et « Arrêt machine » quand elle s'arrête. Le rendement se calcule de là."
            action={
              <Link href="/settings/pointage" className={CLASSE_LIEN_BOUTON}>
                Régler la borne
              </Link>
            }
          />
        </Section>
      ) : (
        <>
          <StatRow>
            <StatTile label="TRS de l'atelier" value={pourcent(r.atelier.trs)} icon={Gauge} tone={ton(r.atelier.trs)} hint="85 % : la référence" />
            <StatTile label="Disponibilité" value={pourcent(r.atelier.disponibilite)} icon={Timer} hint={`${dureeLisible(r.atelier.arrets)} d'arrêt`} />
            <StatTile label="Performance" value={pourcent(r.atelier.performance)} icon={Zap} hint="cadence contre temps prévu" />
            <StatTile label="Qualité" value={pourcent(r.atelier.qualite)} icon={ShieldCheck} hint={`${r.atelier.rebutees} rebutée${r.atelier.rebutees > 1 ? "s" : ""}`} />
          </StatRow>

          {arretees.length > 0 && (
            <div className="animate-rise flex flex-wrap gap-2">
              {arretees.map((p) => (
                <button
                  key={p.poste}
                  type="button"
                  onClick={() => setChoisie(p.poste)}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-3 py-1.5 text-sm font-medium text-[var(--color-danger)]"
                >
                  <OctagonPause className="size-4" />
                  {p.poste} à l&apos;arrêt · {libelleDeCause(p.enCours!.cause)} depuis{" "}
                  {dureeLisible(((resultat?.lu ?? p.enCours!.debut) - p.enCours!.debut) / 3_600_000)}
                </button>
              ))}
            </div>
          )}

          <Section title="Où part le temps" description={`Les arrêts déclarés à la borne, ${jours} derniers jours.`}>
            <Causes causes={r.atelier.parCause} />
          </Section>

          <Section title="Par machine">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {r.postes.map((p) => (
                <TuileMachine key={p.poste} p={p} active={p.poste === choisie} onClick={() => setChoisie(p.poste === choisie ? null : p.poste)} />
              ))}
            </div>
          </Section>

          {machine && <Panneau p={machine} />}

          {resultat?.tronque && (
            <p className="text-xs text-[var(--color-warn)]">Plus de 5 000 pointages sur la période : les plus anciens ne sont pas comptés.</p>
          )}

          <details className="rounded-2xl border border-line bg-surface p-4 text-sm text-ink-muted">
            <summary className="cursor-pointer font-medium text-ink">Comment c&apos;est calculé</summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5">
              <li>Temps engagé : une fiche de travail est ouverte sur la machine à la borne, ou un arrêt est en cours. Une machine sans fiche n&apos;est pas comptée en perte : c&apos;est un manque de charge.</li>
              <li>Disponibilité = temps de marche ÷ temps engagé (le temps de marche, c&apos;est l&apos;engagé moins les arrêts).</li>
              <li>Performance = pièces faites × temps prévu par pièce (celui de la fiche) ÷ temps de marche.</li>
              <li>Qualité = pièces bonnes ÷ pièces faites (bonnes + rebutées à la borne).</li>
              <li>TRS = disponibilité × performance × qualité. Une fiche sans temps prévu ne donne pas de performance : le TRS reste « — » plutôt que d&apos;être inventé.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

/** Les causes, de la plus lourde à la plus légère : des barres colorées. */
function Causes({ causes }: { causes: readonly { cause: string; heures: number }[] }) {
  if (causes.length === 0) {
    return <p className="text-sm text-ink-muted">Aucun arrêt déclaré. À la borne : « Arrêt machine », puis la cause.</p>;
  }
  const total = causes.reduce((s, c) => s + c.heures, 0);
  const max = causes[0].heures || 1;
  return (
    <ul className="space-y-2.5">
      {causes.map((c) => (
        <li key={c.cause} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,10rem)_1fr_auto]">
          <span className="truncate font-medium text-ink">{libelleDeCause(c.cause)}</span>
          <span className="order-last col-span-2 h-3 overflow-hidden rounded-full bg-surface-2 sm:order-none sm:col-span-1">
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(c.heures / max) * 100}%`, background: couleurDeCause(c.cause) }} />
          </span>
          <span className="tabular-nums text-ink-muted">
            {dureeLisible(c.heures)} · {Math.round((c.heures / (total || 1)) * 100)} %
          </span>
        </li>
      ))}
    </ul>
  );
}

function Barre({ libelle, valeur }: { libelle: string; valeur: number | null }) {
  const n = niveauDeTrs(valeur === null ? null : Math.min(1, valeur));
  return (
    <div className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-xs">
      <span className="text-ink-muted">{libelle}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <span className={`block h-full rounded-full ${TEINTES[n].fond}`} style={{ width: `${Math.min(1, valeur ?? 0) * 100}%` }} />
      </span>
      <span className="text-right tabular-nums text-ink">{pourcent(valeur)}</span>
    </div>
  );
}

function TuileMachine({ p, active, onClick }: { p: RendementDuPoste; active: boolean; onClick: () => void }) {
  const n = niveauDeTrs(p.trs);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border bg-surface p-4 text-left transition-colors hover:border-accent ${
        active ? "border-ink ring-2 ring-ink/10" : p.enCours ? "border-[var(--color-danger)]/50" : "border-line"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 truncate font-semibold text-ink">{p.poste}</span>
        {p.enCours && <OctagonPause className="size-4 shrink-0 text-[var(--color-danger)]" />}
      </div>
      <p className={`mt-1 text-3xl font-bold tabular-nums ${TEINTES[n].texte}`}>{pourcent(p.trs)}</p>
      <div className="mt-3 space-y-1.5">
        <Barre libelle="Disponibilité" valeur={p.disponibilite} />
        <Barre libelle="Performance" valeur={p.performance} />
        <Barre libelle="Qualité" valeur={p.qualite} />
      </div>
      {(p.tempsPrevuManquant || p.tempsPrevuTropLarge) && (
        <p className="mt-2 text-[11px] text-[var(--color-warn)]">
          {p.tempsPrevuManquant ? "Une fiche sans temps prévu" : "Temps prévu trop large"}
        </p>
      )}
    </button>
  );
}

function Panneau({ p }: { p: RendementDuPoste }) {
  const chiffres = [
    { libelle: "Engagée", valeur: dureeLisible(p.engage) },
    { libelle: "En marche", valeur: dureeLisible(p.marche) },
    { libelle: "À l'arrêt", valeur: dureeLisible(p.arrets) },
    { libelle: "Pièces bonnes", valeur: String(p.bonnes) },
    { libelle: "Rebutées", valeur: String(p.rebutees) },
  ];
  return (
    <Section title={p.poste} description="Ce qui a pesé sur cette machine.">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {chiffres.map((c) => (
            <div key={c.libelle} className="rounded-xl bg-surface-2 p-3">
              <dt className="text-[11px] text-ink-faint">{c.libelle}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{c.valeur}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-3">
          <Causes causes={p.parCause} />
          {p.tempsPrevuTropLarge && (
            <p className="text-xs text-ink-muted">
              La machine va plus vite que le temps prévu sur ses fiches ({pourcent(p.performance)}) : revoir la gamme rendra les devis plus justes.
            </p>
          )}
          {p.tempsPrevuManquant && (
            <p className="text-xs text-ink-muted">Une fiche n&apos;a pas de temps prévu : donnez-en un à l&apos;opération dans la gamme pour connaître la performance.</p>
          )}
          <Link href={`/erp/maintenance?poste=${encodeURIComponent(p.poste)}`} className={CLASSE_LIEN_BOUTON}>
            Carnet de maintenance
          </Link>
        </div>
      </div>
    </Section>
  );
}
