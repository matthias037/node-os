"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Dumbbell, ExternalLink, Loader2, MousePointerClick, RotateCcw, SearchCheck, XCircle } from "lucide-react";

import type { ExerciceDeCours } from "@/config/courses";
import { lancerGuide } from "@/components/formations/lanceur-de-guides";
import type { EtatExercice } from "@/lib/formations/suivi";

/**
 * Un exercice de formation, dans le vrai logiciel (demande du 19/10/2026 :
 * « de vrais exercices »).
 *
 * La consigne, le guide « Montrez-moi » qui fait le geste avec la personne sur
 * l'écran réel puis la ramène ici, et « Vérifier », qui regarde dans les
 * données si c'est fait — par elle, depuis l'ouverture de l'exercice.
 *
 * ── Ouvert en s'affichant ───────────────────────────────────────────────────
 *
 * L'heure d'ouverture est l'heure à partir de laquelle on cherche : elle est
 * retenue dès que l'exercice paraît à l'écran, une fois pour toutes. De retour
 * du « Montrez-moi », l'exercice se vérifie seul.
 */

type Resultat = { fait: boolean | null; etat?: EtatExercice; validee?: boolean };

async function appeler(courseId: string, exerciceId: string, action: "commencer" | "verifier"): Promise<Resultat | null> {
  try {
    const r = await fetch("/api/ia/cours/exercice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, exerciceId, action }),
    });
    return r.ok ? ((await r.json()) as Resultat) : null;
  } catch {
    return null;
  }
}

const heure = (iso: string) => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function Exercice({
  exercice,
  courseId,
  etape,
  etat,
  surEtat,
}: {
  exercice: ExerciceDeCours;
  courseId: string;
  /** L'étape du cours qui le porte : on y revient après « Montrez-moi ». */
  etape: number;
  etat: EtatExercice | undefined;
  /** Stable (`useCallback` du lecteur) : l'effet d'ouverture en dépend. */
  surEtat: (exerciceId: string, etat: EtatExercice, validee: boolean) => void;
}) {
  const [verification, setVerification] = useState<"en-cours" | "pas-encore" | "impossible" | null>(null);
  const [gestes, setGestes] = useState(false);
  const fait = Boolean(etat?.faitLe);
  const ouvert = useRef(false);

  const verifier = useCallback(
    async (discret = false) => {
      setVerification("en-cours");
      const r = await appeler(courseId, exercice.id, "verifier");
      if (r?.etat) surEtat(exercice.id, r.etat, Boolean(r.validee));
      if (r?.fait === true) setVerification(null);
      else setVerification(discret ? null : r?.fait === false ? "pas-encore" : "impossible");
    },
    [courseId, exercice.id, surEtat],
  );

  // ── Ouvert à l'affichage ; déjà ouvert : on regarde s'il a été fait ───────
  //
  // ⚠️  « Une fois » se marque DANS la minuterie, pas avant : un nouveau rendu
  //     annule la minuterie (le nettoyage de l'effet) et l'effet la repose.
  //     Marqué avant, l'effet reposé s'arrêtait net — et, de retour du
  //     « Montrez-moi », l'exercice ne se vérifiait jamais. Vu sur un vrai
  //     écran, le 19/10/2026.
  useEffect(() => {
    if (ouvert.current || fait) return;
    const t = window.setTimeout(() => {
      if (ouvert.current) return;
      ouvert.current = true;
      if (etat) void verifier(true);
      else void appeler(courseId, exercice.id, "commencer").then((r) => r?.etat && surEtat(exercice.id, r.etat, false));
    }, 0);
    return () => window.clearTimeout(t);
  }, [etat, fait, courseId, exercice.id, surEtat, verifier]);

  return (
    <section
      aria-label={`Exercice : ${exercice.titre}`}
      className={`space-y-3 rounded-2xl border-2 p-4 sm:p-5 ${fait ? "border-[var(--color-ok)]/50 bg-[color-mix(in_oklab,var(--color-ok)_6%,transparent)]" : "border-accent/40 bg-accent-soft/40"}`}
    >
      <div className="flex items-start gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-white ${fait ? "bg-[var(--color-ok)]" : "bg-accent"}`} aria-hidden>
          {fait ? <CheckCircle2 className="size-5" /> : <Dumbbell className="size-5" />}
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">Exercice</p>
          <h3 className="text-[15px] font-semibold leading-snug text-ink">{exercice.titre}</h3>
          <p className="text-[13.5px] leading-relaxed text-ink">{exercice.consigne}</p>
        </div>
      </div>

      {fait ? (
        <p className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-[13px] font-medium text-[var(--color-ok)]">
          <CheckCircle2 className="size-4 shrink-0" />
          Fait{etat?.detail ? ` · ${etat.detail}` : ""}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {exercice.guide ? (
              <button
                type="button"
                onClick={() => lancerGuide({ source: "geste", id: exercice.guide!, retour: `/ia/cours/${courseId}?etape=${etape}` })}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
              >
                <MousePointerClick className="size-4" />
                Montrez-moi
              </button>
            ) : null}
            {exercice.ecran ? (
              <a
                href={exercice.ecran.href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[13px] font-semibold text-ink hover:bg-surface-hover"
              >
                {exercice.ecran.libelle}
                <ExternalLink className="size-3.5" />
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => void verifier()}
              disabled={verification === "en-cours"}
              className="inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-surface px-3.5 py-2 text-[13px] font-semibold text-accent hover:bg-surface-hover disabled:opacity-60"
            >
              {verification === "en-cours" ? <Loader2 className="size-4 animate-spin" /> : <SearchCheck className="size-4" />}
              Vérifier
            </button>
          </div>

          {verification === "pas-encore" ? (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink">
              <XCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
              Pas encore : rien de fait par vous{etat ? ` depuis ${heure(etat.commenceLe)}` : ""}, l&apos;heure où l&apos;exercice s&apos;est ouvert. Faites-le, puis vérifiez.
            </p>
          ) : verification === "impossible" ? (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink">
              <RotateCcw className="mt-0.5 size-4 shrink-0 text-ink-muted" />
              Impossible de vérifier pour l&apos;instant : le logiciel ne répond pas. Réessayez dans un moment.
            </p>
          ) : null}

          <div>
            <button
              type="button"
              onClick={() => setGestes((g) => !g)}
              aria-expanded={gestes}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-ink-muted hover:text-ink"
            >
              <ChevronDown className={`size-3.5 transition-transform ${gestes ? "rotate-180" : ""}`} />
              Le pas-à-pas
            </button>
            {gestes ? (
              <ol className="mt-2 space-y-1.5">
                {exercice.gestes.map((g, i) => (
                  <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-ink">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white">{i + 1}</span>
                    <span>{g}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** Une question éclair : on répond, la correction et son pourquoi s'affichent aussitôt. */
export function QuestionEclair({ question, options, reponse, explication }: { question: string; options: string[]; reponse: number; explication: string }) {
  const [choix, setChoix] = useState<number | null>(null);
  const juste = choix === reponse;
  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-surface p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Question éclair</p>
      <p className="text-[14px] font-medium leading-snug text-ink">{question}</p>
      <div className="space-y-1.5">
        {options.map((o, i) => {
          const choisie = choix === i;
          const ton =
            choix === null
              ? "border-line bg-surface hover:bg-surface-2"
              : i === reponse
                ? "border-[var(--color-ok)] bg-[color-mix(in_oklab,var(--color-ok)_10%,transparent)]"
                : choisie
                  ? "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)]"
                  : "border-line bg-surface opacity-70";
          return (
            <button
              key={i}
              type="button"
              disabled={choix !== null}
              onClick={() => setChoix(i)}
              className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-[13px] text-ink transition-colors ${ton}`}
            >
              {choix !== null && i === reponse ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" /> : null}
              <span>{o}</span>
            </button>
          );
        })}
      </div>
      {choix !== null ? (
        <div className="space-y-2">
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink">
            <span className={`font-semibold ${juste ? "text-[var(--color-ok)]" : "text-[var(--color-warn)]"}`}>{juste ? "Juste. " : "Pas tout à fait. "}</span>
            {explication}
          </p>
          {!juste ? (
            <button type="button" onClick={() => setChoix(null)} className="inline-flex items-center gap-1 text-[12px] font-medium text-ink-muted hover:text-ink">
              <RotateCcw className="size-3" />
              Réessayer
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
