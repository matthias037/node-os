"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  ExternalLink,
  Loader2,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  COUT_ETUDE,
  ETAPES_TOTAL,
  ICONE_POSITION,
  SECTIONS_ETUDE,
  STATUTS_ETUDE,
  TENTATIVES_MAX,
  libelleEtape,
} from "@/config/marketseek";
import { MarkdownSimple } from "@/components/erp/markdown-simple";
import { Section, SectionLabel } from "@/components/erp/section";
import type { Etude, SectionRapport } from "@/lib/marketseek/types";
import { objectifAffiche } from "@/lib/marketseek/document";
import { GarderEtude } from "@/components/marketseek/garder-etude";

/**
 * La fiche d'une étude : la jauge tant qu'elle avance, le rapport ensuite.
 *
 * ── Le moteur est ici, tant que la page est ouverte ─────────────────────────
 *
 * Chaque appel à `/avancer` exécute UNE étape. La fiche enchaîne : elle
 * demande une étape, relit l'étude, et recommence dès que l'étape a changé.
 * Un 409 n'est pas une erreur — l'ordonnanceur, ou un autre onglet, y est
 * déjà — et la relecture périodique suffit alors à suivre.
 *
 * ⚠️  L'état affiché est celui de la BASE, relu, jamais un compteur local :
 *     fermer l'onglet et le rouvrir montre exactement où en est l'étude.
 */

const TEINTES = {
  warn: "bg-[color-mix(in_oklab,var(--color-warn)_12%,transparent)] text-[var(--color-warn)]",
  ok: "bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] text-[var(--color-ok)]",
  danger: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
} as const;

const FIABILITE: Record<SectionRapport["fiabilite"], { libelle: string; classes: string }> = {
  haute: { libelle: "Sources solides", classes: TEINTES.ok },
  moyenne: { libelle: "Sources partielles", classes: TEINTES.warn },
  faible: { libelle: "Sources faibles", classes: TEINTES.danger },
};

const PRIORITE: Record<string, string> = {
  haute: TEINTES.danger,
  moyenne: TEINTES.warn,
  basse: "bg-surface-2 text-ink-muted",
};

const dateHeure = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

export function FicheEtude({
  initiale,
  peutSupprimer,
}: {
  initiale: Etude;
  peutSupprimer: boolean;
}) {
  const router = useRouter();
  const [etude, setEtude] = useState(initiale);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  const relire = useCallback(async () => {
    const r = await fetch(`/api/marketseek/${initiale.id}`, { cache: "no-store" }).catch(() => null);
    if (!r || !r.ok) return;
    const c = await r.json().catch(() => null);
    if (c?.etude) setEtude(c.etude as Etude);
  }, [initiale.id]);

  // ── Le moteur ──────────────────────────────────────────────────────────────
  //
  // Relancé à chaque changement d'étape — c'est ce qui enchaîne les étapes —
  // et à chaque tentative notée, pour réessayer sans attendre l'ordonnanceur.
  // La relecture toutes les cinq secondes suit une étape longue, ou une étape
  // faite par l'ordonnanceur pendant que cet onglet attendait.
  useEffect(() => {
    if (etude.statut !== "en_cours") return;
    let vivant = true;

    void (async () => {
      await fetch(`/api/marketseek/${etude.id}/avancer`, { method: "POST" }).catch(() => null);
      if (vivant) await relire();
    })();

    const minuteur = setInterval(() => {
      void relire();
    }, 5_000);

    return () => {
      vivant = false;
      clearInterval(minuteur);
    };
  }, [etude.id, etude.statut, etude.etape, etude.tentatives, relire]);

  async function relancer() {
    setMessage(null);
    setOccupe(true);
    try {
      const r = await fetch(`/api/marketseek/${etude.id}/relancer`, { method: "POST" });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMessage(c?.message ?? c?.error ?? "La relance a échoué.");
        return;
      }
      await relire();
    } finally {
      setOccupe(false);
    }
  }

  async function supprimer() {
    const avertissement =
      etude.statut === "en_cours"
        ? "Supprimer cette étude en cours ? Elle s'arrêtera, et les crédits débités ne seront pas remboursés."
        : "Supprimer définitivement cette étude ?";
    if (!window.confirm(avertissement)) return;
    setOccupe(true);
    try {
      const r = await fetch(`/api/marketseek/${etude.id}`, { method: "DELETE" });
      if (r.ok) router.push("/marketseek");
      else setMessage("La suppression a échoué.");
    } finally {
      setOccupe(false);
    }
  }

  const statut = STATUTS_ETUDE[etude.statut];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* ── En-tête ─────────────────────────────────────────────────────── */}
      <div className="space-y-3">
        <Link
          href="/marketseek"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink print:hidden"
        >
          <ArrowLeft className="size-3.5" />
          Toutes les études
        </Link>
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">{etude.sujet}</h1>
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${TEINTES[statut.ton]}`}>
                {statut.libelle}
              </span>
            </div>
            <p className="text-sm text-ink-muted">
              {etude.perimetre ? `${etude.perimetre} · ` : ""}
              lancée le {dateHeure.format(new Date(etude.creeLe))}
              {etude.auteurNom ? ` par ${etude.auteurNom}` : ""}
              {etude.termineeLe ? ` · terminée le ${dateHeure.format(new Date(etude.termineeLe))}` : ""}
            </p>
            {etude.objectif ? (
              <p className="text-sm text-ink">
                <span className="text-ink-muted">Décision à éclairer : </span>
                {objectifAffiche(etude.objectif)}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 print:hidden">
            {etude.statut === "terminee" ? <GarderEtude id={etude.id} /> : null}
            {etude.statut === "terminee" ? (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover"
              >
                <Printer className="size-4" />
                Exporter en PDF
              </button>
            ) : null}
            {etude.statut === "echec" ? (
              <button
                type="button"
                onClick={() => void relancer()}
                disabled={occupe}
                title={`Relancer coûte ${COUT_ETUDE} crédits`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                <RotateCcw className="size-4" />
                Relancer ({COUT_ETUDE} crédits)
              </button>
            ) : null}
            {peutSupprimer ? (
              <button
                type="button"
                onClick={() => void supprimer()}
                disabled={occupe}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:border-[var(--color-danger)]/40 hover:text-[var(--color-danger)] disabled:opacity-50"
              >
                <Trash2 className="size-4" />
                Supprimer
              </button>
            ) : null}
          </div>
        </header>
      </div>

      {message ? (
        <p className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink">
          {message}
        </p>
      ) : null}

      {/* ── Jauge ───────────────────────────────────────────────────────── */}
      {etude.statut !== "terminee" ? <Jauge etude={etude} /> : null}

      {/* ── Le rapport ──────────────────────────────────────────────────── */}
      {etude.synthese ? <Synthese etude={etude} /> : null}

      {etude.sections.map((s) => {
        const modele = SECTIONS_ETUDE.find((x) => x.cle === s.cle);
        const Icone = modele?.icone;
        const fiab = FIABILITE[s.fiabilite] ?? FIABILITE.moyenne;
        return (
          <Section
            key={s.cle}
            title={s.titre}
            description={modele?.question}
            action={
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${fiab.classes}`}>
                {fiab.libelle}
                {s.nbSources > 0 ? ` · ${s.nbSources} source${s.nbSources > 1 ? "s" : ""}` : ""}
              </span>
            }
          >
            <div className="flex gap-4">
              {Icone ? (
                <span className="hidden size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted sm:grid">
                  <Icone className="size-4" />
                </span>
              ) : null}
              <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink">
                <MarkdownSimple texte={s.contenu} citations />
                {s.chiffres.length > 0 ? (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-line">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-line bg-surface-2 text-left text-[11px] uppercase tracking-wider text-ink-faint">
                          <th className="px-3 py-2 font-semibold">Chiffre</th>
                          <th className="px-3 py-2 text-right font-semibold">Valeur</th>
                          <th className="px-3 py-2 text-right font-semibold">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {s.chiffres.map((c, i) => (
                          <tr key={i}>
                            <td className="px-3 py-2 text-ink">{c.libelle}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-ink">{c.valeur}</td>
                            <td className="px-3 py-2 text-right">
                              <a href={`#source-${c.source}`} className="text-accent hover:underline">
                                [{c.source}]
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {s.manques.length > 0 ? (
                  <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                    <span className="font-semibold text-ink">Non établi par les sources : </span>
                    {s.manques.join(" · ")}
                  </p>
                ) : null}
              </div>
            </div>
          </Section>
        );
      })}

      {etude.sources.length > 0 ? (
        <Section
          title="Sources consultées"
          description="Les pages d'où viennent les chiffres. Une source « lue » a été parcourue en entier ; « extrait » n'a fourni que son résumé de recherche."
          flush
        >
          <ol className="divide-y divide-line">
            {etude.sources.map((src) => (
              <li key={src.n} id={`source-${src.n}`} className="flex gap-3 px-5 py-2.5 text-xs">
                <span className="w-8 shrink-0 font-semibold tabular-nums text-ink">[{src.n}]</span>
                <div className="min-w-0 flex-1">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex max-w-full items-center gap-1 text-ink hover:text-accent"
                  >
                    <span className="truncate">{src.titre}</span>
                    <ExternalLink className="size-3 shrink-0 text-ink-faint" />
                  </a>
                  <p className="truncate text-ink-faint">{src.url}</p>
                </div>
                <span className="shrink-0 text-ink-faint">{src.lue ? "lue" : "extrait"}</span>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {etude.statut === "terminee" ? (
        <p className="text-xs leading-relaxed text-ink-faint">
          Contenu généré par une intelligence artificielle à partir des sources listées, sans
          vérification humaine. Un chiffre sans référence n&apos;est pas établi. Relisez les
          sources avant d&apos;engager une décision.
        </p>
      ) : null}
    </div>
  );
}

/* ────────────────────────── La jauge ────────────────────────── */

function Jauge({ etude }: { etude: Etude }) {
  const etapes = Array.from({ length: ETAPES_TOTAL }, (_, i) => i);
  const enEchec = etude.statut === "echec";
  return (
    <Section
      title={enEchec ? "L'étude s'est arrêtée" : "L'étude avance"}
      description={
        enEchec
          ? "Trois tentatives ont échoué sur la même étape. Les crédits ont été remboursés ; vous pouvez relancer."
          : "Vous pouvez fermer cette page : l'étude continue et sera prête dans l'heure."
      }
    >
      <ol className="space-y-2">
        {etapes.map((i) => {
          const faite = i < etude.etape;
          const courante = i === etude.etape && !enEchec;
          const bloquee = i === etude.etape && enEchec;
          return (
            <li key={i} className="flex items-center gap-3 text-sm">
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full ${
                  faite
                    ? "bg-[color-mix(in_oklab,var(--color-ok)_14%,transparent)] text-[var(--color-ok)]"
                    : courante
                      ? "bg-accent-soft text-accent"
                      : bloquee
                        ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"
                        : "bg-surface-2 text-ink-faint"
                }`}
              >
                {faite ? (
                  <Check className="size-3.5" />
                ) : courante ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : bloquee ? (
                  <CircleAlert className="size-3.5" />
                ) : (
                  <span className="text-[11px] tabular-nums">{i + 1}</span>
                )}
              </span>
              <span className={faite || courante ? "text-ink" : "text-ink-muted"}>{libelleEtape(i)}</span>
              {courante && etude.tentatives > 0 ? (
                <span className="text-xs text-[var(--color-warn)]">
                  nouvel essai ({etude.tentatives}/{TENTATIVES_MAX})
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {etude.erreur ? (
        <p className="mt-4 text-xs leading-relaxed text-ink-muted">
          <span className="font-semibold text-ink">Dernier incident : </span>
          {etude.erreur}
        </p>
      ) : null}
    </Section>
  );
}

/* ────────────────────────── La synthèse ────────────────────────── */

function Synthese({ etude }: { etude: Etude }) {
  const s = etude.synthese!;
  const Position = ICONE_POSITION;
  return (
    <>
      {s.verdict ? (
        <div className="animate-rise rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 p-5 text-white shadow-[0_24px_48px_-24px_rgba(16,24,40,0.45)] print:bg-none print:text-ink">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/80 print:text-ink-muted">Le verdict</p>
          <div className="mt-1 text-lg font-semibold leading-snug [&_a]:text-white [&_a]:underline">
            <MarkdownSimple texte={s.verdict} citations />
          </div>
        </div>
      ) : null}
      <Section title="Synthèse" description="Ce qu'il faut retenir, en quelques phrases.">
        <div className="text-sm leading-relaxed text-ink">
          <MarkdownSimple texte={s.resume} citations />
        </div>
      </Section>

      {s.position ? (
        <Section
          title="Votre position"
          description={`D'après vos propres données${etude.interne ? ` (${etude.interne.periode} : ${etude.interne.lectures.join(", ")})` : ""}.`}
        >
          <div className="flex gap-4">
            <span className="hidden size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted sm:grid">
              <Position className="size-4" />
            </span>
            <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink">
              <MarkdownSimple texte={s.position} citations />
            </div>
          </div>
        </Section>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ["Forces", s.swot.forces],
            ["Faiblesses", s.swot.faiblesses],
            ["Opportunités", s.swot.opportunites],
            ["Menaces", s.swot.menaces],
          ] as const
        ).map(([titre, items]) => (
          <div key={titre} className="rounded-2xl border border-line bg-surface p-4">
            <SectionLabel>{titre}</SectionLabel>
            {items.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-ink">
                {items.map((it, i) => (
                  <li key={i}>{it}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">Rien d&apos;établi.</p>
            )}
          </div>
        ))}
      </div>

      <Section title="Recommandations" description="Classées par priorité, rattachées à la décision à éclairer.">
        {s.recommandations.length > 0 ? (
          <ol className="space-y-3">
            {s.recommandations.map((r, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 w-6 shrink-0 text-sm font-semibold tabular-nums text-ink-faint">
                  {i + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    {r.titre}
                    <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${PRIORITE[r.priorite] ?? PRIORITE.moyenne}`}>
                      priorité {r.priorite}
                    </span>
                  </p>
                  <div className="mt-1 text-sm leading-relaxed text-ink-muted">
                    <MarkdownSimple texte={r.detail} citations />
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-ink-muted">Aucune recommandation n&apos;a pu être formulée.</p>
        )}
      </Section>

      {s.limites.length > 0 ? (
        <Section title="Limites de l'étude" description="Ce que les sources n'ont pas permis d'établir.">
          <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
            {s.limites.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
