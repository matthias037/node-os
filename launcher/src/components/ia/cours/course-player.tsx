"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Dumbbell,
  ExternalLink,
  Lightbulb,
  ListChecks,
  Play,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { exercicesDe, flatSteps, PASSING_SCORE, stepCount, type Course, type CourseBlock } from "@/config/courses";
import { Exercice, QuestionEclair } from "@/components/ia/cours/exercice";
import type { EtatExercice } from "@/lib/formations/suivi";

/**
 * Lecteur de cours — rend n'importe quel cours écrit dans le modèle de données.
 *
 * ── Deux colonnes, un seul fil ──────────────────────────────────────────────
 *
 * À gauche, le sommaire : chapitres et étapes, ce qui est fait, où l'on est,
 * l'examen au bout. À droite, l'étape courante, bloc par bloc. Sur téléphone,
 * le sommaire se replie dans un volet dépliable au-dessus du contenu.
 *
 * ── La progression part au serveur ──────────────────────────────────────────
 *
 * À chaque étape franchie, et à la fin de l'examen. L'échec de cet envoi
 * n'interrompt PAS la lecture : perdre une position est ennuyeux, bloquer une
 * formation l'est davantage.
 *
 * ── Validée : l'examen ET les exercices (19/10/2026) ────────────────────────
 *
 * Une formation se valide en ayant FAIT, pas seulement en ayant répondu : c'est
 * le serveur qui le dit (`validee`), une fois l'examen réussi et chaque
 * exercice constaté dans les données.
 */
export function CoursePlayer({
  course,
  initialStep,
  initialScore,
  initialValidee = false,
  initialExercices = {},
  prerequis = [],
}: {
  course: Course;
  initialStep: number;
  initialScore: number | null;
  /** Examen réussi et exercices faits — dit par le serveur. */
  initialValidee?: boolean;
  initialExercices?: Record<string, EtatExercice>;
  prerequis?: Array<{ id: string; title: string }>;
}) {
  const steps = useMemo(() => flatSteps(course), [course]);
  const total = stepCount(course);
  const exercices = useMemo(() => exercicesDe(course), [course]);
  const [etats, setEtats] = useState<Record<string, EtatExercice>>(initialExercices);
  const [validee, setValidee] = useState(initialValidee);
  const surEtat = useCallback((id: string, etat: EtatExercice, fini: boolean) => {
    setEtats((e) => ({ ...e, [id]: etat }));
    if (fini) setValidee(true);
  }, []);
  const restants = exercices.filter((e) => !etats[e.id]?.faitLe);
  /** L'étape qui porte chaque exercice : pour y revenir. */
  const etapeDe = (exerciceId: string) => steps.findIndex((s) => s.blocks.some((b) => b.kind === "exercice" && b.id === exerciceId));

  const [index, setIndex] = useState(Math.min(initialStep, total - 1));
  const [atteint, setAtteint] = useState(Math.min(initialStep, total - 1));
  const [showQuiz, setShowQuiz] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [bestScore, setBestScore] = useState<number | null>(initialScore);

  const save = useCallback(
    async (payload: { stepIndex?: number; quizScore?: number }) => {
      try {
        const r = await fetch("/api/ia/cours/progress", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ courseId: course.id, ...payload }),
        });
        const corps = (await r.json().catch(() => null)) as { validee?: boolean } | null;
        if (corps?.validee) setValidee(true);
      } catch {
        // Silencieux, délibérément : la lecture continue même hors ligne.
      }
    },
    [course.id],
  );

  const goTo = (next: number) => {
    const bounded = Math.max(0, Math.min(next, total - 1));
    setIndex(bounded);
    setShowQuiz(false);
    if (bounded > atteint) {
      setAtteint(bounded);
      void save({ stepIndex: bounded });
    }
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const score = useMemo(() => {
    if (!submitted) return 0;
    const good = course.quiz.filter((q) => answers[q.id] === q.answerIndex).length;
    return Math.round((good / course.quiz.length) * 100);
  }, [submitted, answers, course.quiz]);

  const submitQuiz = () => {
    setSubmitted(true);
    const good = course.quiz.filter((q) => answers[q.id] === q.answerIndex).length;
    const s = Math.round((good / course.quiz.length) * 100);
    setBestScore((prev) => (prev === null || s > prev ? s : prev));
    void save({ stepIndex: total - 1, quizScore: s });
  };

  const step = steps[index];
  const valide = validee;
  const pourcent = showQuiz ? 100 : Math.round(((index + 1) / (total + 1)) * 100);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* ── En-tête ──────────────────────────────────────────────────────── */}
      <div className="space-y-3">
        <Link href="/ia/cours" className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink">
          <ArrowLeft className="size-3.5" />
          Toutes les formations
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{course.title}</h1>
          {valide ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-ok)]">
              <Award className="size-3" />
              Validée{bestScore !== null ? ` — ${bestScore} %` : ""}
            </span>
          ) : null}
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">{course.outcome}</p>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-faint">
          <span className="flex items-center gap-1"><BookOpen className="size-3" />{course.level}</span>
          <span className="flex items-center gap-1"><Clock className="size-3" />{course.duration}</span>
          <span>
            {total} étapes
            {exercices.length > 0 ? ` · ${exercices.length - restants.length}/${exercices.length} exercices faits` : ""} · {course.quiz.length} questions
          </span>
        </div>
        {prerequis.length > 0 ? (
          <p className="text-xs text-ink-muted">
            Mieux vaut avoir suivi :{" "}
            {prerequis.map((p, i) => (
              <span key={p.id}>
                {i > 0 ? ", " : ""}
                <Link href={`/ia/cours/${p.id}`} className="font-medium text-accent hover:underline">{p.title}</Link>
              </span>
            ))}
            .
          </p>
        ) : null}
      </div>

      {/* ── Jauge ────────────────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-ink-faint">
          <span>{showQuiz ? "Examen" : step.chapterTitle}</span>
          <span>{showQuiz ? "Dernière étape" : `Étape ${index + 1} sur ${total}`}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pourcent}%` }} />
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[17rem_1fr] lg:items-start lg:gap-8">
        {/* ── Sommaire ─────────────────────────────────────────────────── */}
        <details className="group mb-4 rounded-2xl border border-line bg-surface lg:mb-0 lg:sticky lg:top-6 lg:open:block" open>
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-ink-faint lg:cursor-default">
            Sommaire
            <span className="text-ink-faint lg:hidden">{showQuiz ? "examen" : `${index + 1}/${total}`}</span>
          </summary>
          <nav className="border-t border-line px-2 pb-2 pt-1">
            {course.chapters.map((ch) => (
              <div key={ch.id} className="py-1.5">
                <p className="px-2 py-1 text-[11px] font-semibold text-ink-muted">{ch.title}</p>
                <ol>
                  {ch.steps.map((s) => {
                    const i = steps.findIndex((x) => x.id === s.id && x.chapterTitle === ch.title);
                    const fait = i < atteint || valide;
                    const courante = i === index && !showQuiz;
                    const aFaire = s.blocks.filter((b): b is Extract<CourseBlock, { kind: "exercice" }> => b.kind === "exercice");
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => goTo(i)}
                          aria-current={courante ? "step" : undefined}
                          className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
                            courante ? "bg-accent-soft font-medium text-accent" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                          }`}
                        >
                          <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[10px] ${fait ? "bg-[var(--color-ok)] text-white" : courante ? "bg-accent text-white" : "bg-surface-2 text-ink-faint"}`}>
                            {fait ? <Check className="size-2.5" /> : i + 1}
                          </span>
                          <span className="min-w-0 flex-1 leading-snug">{s.title}</span>
                          {aFaire.length > 0 ? (
                            <Dumbbell
                              className={`mt-0.5 size-3.5 shrink-0 ${aFaire.every((e) => etats[e.id]?.faitLe) ? "text-[var(--color-ok)]" : "text-accent"}`}
                              aria-label={aFaire.every((e) => etats[e.id]?.faitLe) ? "Exercice fait" : "Exercice à faire"}
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
            <button
              type="button"
              onClick={() => { setShowQuiz(true); setSubmitted(false); }}
              className={`mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] font-medium transition-colors ${
                showQuiz ? "bg-accent-soft text-accent" : "text-ink hover:bg-surface-2"
              }`}
            >
              <ClipboardCheck className="size-4" />
              Examen{valide ? " · validé" : ""}
            </button>
          </nav>
        </details>

        {/* ── Contenu ──────────────────────────────────────────────────── */}
        {!showQuiz ? (
          <article className="space-y-6 rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-7">
            <header className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{step.chapterTitle}</p>
              <h2 className="text-xl font-semibold tracking-tight text-ink">{step.title}</h2>
              <p className="flex items-start gap-2 text-[13px] text-accent">
                <Play className="mt-0.5 size-3.5 shrink-0 fill-current" />
                {step.objective}
              </p>
            </header>

            <div className="space-y-4">
              {step.blocks.map((block, i) =>
                block.kind === "exercice" ? (
                  <Exercice
                    key={`${step.id}-${block.id}`}
                    exercice={block}
                    courseId={course.id}
                    etape={index}
                    etat={etats[block.id]}
                    surEtat={surEtat}
                  />
                ) : block.kind === "question" ? (
                  <QuestionEclair key={`${step.id}-${i}`} {...block} />
                ) : (
                  <Block key={`${step.id}-${i}`} block={block} />
                ),
              )}
            </div>

            <footer className="flex items-center justify-between border-t border-line pt-4">
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index === 0}
                className="inline-flex items-center gap-2 rounded-xl border border-line px-3.5 py-2 text-[13px] font-medium text-ink-muted hover:text-ink disabled:opacity-40"
              >
                <ArrowLeft className="size-4" />
                Précédent
              </button>
              {index < total - 1 ? (
                <button
                  type="button"
                  onClick={() => goTo(index + 1)}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white hover:bg-accent-hover"
                >
                  Suivant
                  <ArrowRight className="size-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setShowQuiz(true); setSubmitted(false); }}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white hover:bg-accent-hover"
                >
                  <ClipboardCheck className="size-4" />
                  Passer l&apos;examen
                </button>
              )}
            </footer>
          </article>
        ) : (
          <Quiz
            course={course}
            validee={valide}
            restants={restants.map((e) => ({ id: e.id, titre: e.titre, etape: etapeDe(e.id) }))}
            surExercice={goTo}
            answers={answers}
            setAnswers={setAnswers}
            submitted={submitted}
            score={score}
            onSubmit={submitQuiz}
            onRetry={() => { setAnswers({}); setSubmitted(false); }}
            onBack={() => { setShowQuiz(false); setSubmitted(false); }}
          />
        )}
      </div>
    </div>
  );
}

// ── Rendu d'un bloc ──────────────────────────────────────────────────────────

function Block({ block }: { block: CourseBlock }) {
  switch (block.kind) {
    case "text":
      return <p className="text-[15px] leading-relaxed text-ink">{block.content}</p>;

    case "key":
      return (
        <div className="flex gap-3 rounded-xl border border-accent/25 bg-accent-soft p-4">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" />
          <div className="space-y-1">
            <p className="text-[13px] font-semibold text-ink">{block.title}</p>
            <p className="text-[13px] leading-relaxed text-ink">{block.content}</p>
          </div>
        </div>
      );

    case "pitfall":
      return (
        <div className="flex gap-3 rounded-xl border border-[var(--color-warn)]/40 bg-[color-mix(in_oklab,var(--color-warn)_10%,transparent)] p-4">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          <div className="space-y-1">
            <p className="text-[13px] font-semibold text-ink">Le piège : {block.title}</p>
            <p className="text-[13px] leading-relaxed text-ink">{block.content}</p>
          </div>
        </div>
      );

    case "doIt":
      return (
        <div className="space-y-3 rounded-xl border border-line bg-canvas p-4">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Play className="size-3.5 fill-current text-accent" />
            À vous : {block.title}
          </p>
          <ol className="space-y-2">
            {block.steps.map((s, i) => (
              <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-ink">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white">{i + 1}</span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
          {block.href ? (
            /* Vers l'écran RÉEL, dans un nouvel onglet : la personne suit une
               manipulation, la renvoyer hors du cours lui ferait perdre sa place. */
            <a
              href={block.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-accent hover:bg-surface-hover"
            >
              {block.hrefLabel ?? "Ouvrir l'écran"}
              <ExternalLink className="size-3" />
            </a>
          ) : null}
        </div>
      );

    case "prompt":
      return <Prompt label={block.label} content={block.content} />;

    case "compare":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 rounded-xl border border-line bg-surface-2 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{block.badLabel}</p>
            <p className="text-[13px] leading-relaxed text-ink-muted">{block.bad}</p>
          </div>
          <div className="space-y-1 rounded-xl border border-[var(--color-ok)]/40 bg-[color-mix(in_oklab,var(--color-ok)_8%,transparent)] p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ok)]">{block.goodLabel}</p>
            <p className="text-[13px] leading-relaxed text-ink">{block.good}</p>
          </div>
        </div>
      );

    case "checklist":
      return <Checklist title={block.title} items={block.items} />;

    // Rendus à part, avec l'état de la personne (`exercice.tsx`).
    case "exercice":
    case "question":
      return null;

    case "source":
      return (
        <a
          href={block.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong hover:bg-surface-2"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
            <ExternalLink className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-ink">{block.label}</span>
            {block.note ? <span className="block text-xs leading-relaxed text-ink-muted">{block.note}</span> : null}
            <span className="mt-0.5 block truncate text-[11px] text-ink-faint">{domaine(block.url)}</span>
          </span>
        </a>
      );
  }
}

function domaine(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Prompt({ label, content }: { label: string; content: string }) {
  const [copie, setCopie] = useState(false);
  async function copier() {
    try {
      await navigator.clipboard.writeText(content);
      setCopie(true);
      setTimeout(() => setCopie(false), 1_500);
    } catch {
      // Presse-papiers refusé : le texte reste sélectionnable à la main.
    }
  }
  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{label}</p>
        <button type="button" onClick={() => void copier()} className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-ink">
          {copie ? <Check className="size-3 text-[var(--color-ok)]" /> : <Copy className="size-3" />}
          {copie ? "Copié" : "Copier"}
        </button>
      </div>
      <p className="whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed text-ink">{content}</p>
    </div>
  );
}

function Checklist({ title, items }: { title: string; items: string[] }) {
  const [coches, setCoches] = useState<Set<number>>(new Set());
  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-surface p-4">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <ListChecks className="size-3.5 text-accent" />
        {title}
      </p>
      <ul className="space-y-1.5">
        {items.map((item, i) => {
          const coche = coches.has(i);
          return (
            <li key={i}>
              <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-relaxed text-ink">
                <input
                  type="checkbox"
                  checked={coche}
                  onChange={() => setCoches((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
                  className="mt-1 size-3.5 accent-[var(--color-accent)]"
                />
                <span className={coche ? "text-ink-muted line-through" : ""}>{item}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── Examen ───────────────────────────────────────────────────────────────────

function Quiz({
  course, validee, restants, surExercice, answers, setAnswers, submitted, score, onSubmit, onRetry, onBack,
}: {
  course: Course;
  /** Examen réussi ET exercices faits. */
  validee: boolean;
  /** Les exercices pas encore faits, et l'étape qui les porte. */
  restants: Array<{ id: string; titre: string; etape: number }>;
  surExercice: (etape: number) => void;
  answers: Record<string, number>;
  setAnswers: (a: Record<string, number>) => void;
  submitted: boolean;
  score: number;
  onSubmit: () => void;
  onRetry: () => void;
  onBack: () => void;
}) {
  const allAnswered = course.quiz.every((q) => answers[q.id] !== undefined);
  const passed = score >= PASSING_SCORE;
  const dateDuJour = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date());

  return (
    <div className="space-y-6">
      {submitted && passed && !validee && restants.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-accent/40 bg-accent-soft/40 p-5">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <Dumbbell className="size-4 text-accent" />
            Examen réussi — il reste {restants.length === 1 ? "un exercice" : `${restants.length} exercices`} pour valider la formation
          </p>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Une formation aux logiciels se valide en les ayant utilisés : chaque exercice se fait dans le vrai logiciel, et se vérifie en un clic.
          </p>
          <ul className="space-y-1.5">
            {restants.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => surExercice(e.etape)} className="inline-flex items-center gap-2 text-[13px] font-semibold text-accent hover:underline">
                  <ArrowRight className="size-3.5" />
                  {e.titre}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {submitted && passed && (validee || restants.length === 0) ? (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--color-ok)]/40 bg-[color-mix(in_oklab,var(--color-ok)_8%,transparent)] p-6 text-center">
          <Award className="mx-auto size-10 text-[var(--color-ok)]" />
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Formation validée</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-ink">{course.title}</h2>
          <p className="mt-1 text-sm text-ink-muted">{score} % de bonnes réponses · {dateDuJour}</p>
          <p className="mt-3 text-xs text-ink-faint">Votre avancement est enregistré ; le dirigeant voit les formations validées par l&apos;équipe.</p>
          <Link href="/ia/cours" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white hover:bg-accent-hover">
            Retour aux formations
            <ArrowRight className="size-4" />
          </Link>
        </div>
      ) : null}

      <div className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-7">
        <header className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-ink">Examen</h2>
          <p className="text-[13px] text-ink-muted">
            {course.quiz.length} questions — {PASSING_SCORE}{" "}% de bonnes réponses pour valider{restants.length > 0 ? ", et les exercices faits" : ""}. L&apos;explication de chaque réponse apparaît après validation.
          </p>
        </header>

        {course.quiz.map((q, qi) => {
          const chosen = answers[q.id];
          return (
            <div key={q.id} className="space-y-2 border-t border-line pt-4 first:border-t-0 first:pt-0">
              <p className="text-[15px] font-medium text-ink">{qi + 1}. {q.question}</p>
              <div className="space-y-1.5">
                {q.options.map((opt, oi) => {
                  const isChosen = chosen === oi;
                  const isRight = oi === q.answerIndex;
                  let tone = "border-line bg-surface hover:bg-surface-2";
                  if (submitted && isRight) tone = "border-[var(--color-ok)] bg-[color-mix(in_oklab,var(--color-ok)_10%,transparent)]";
                  else if (submitted && isChosen) tone = "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)]";
                  else if (isChosen) tone = "border-accent bg-accent-soft";
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={submitted}
                      onClick={() => setAnswers({ ...answers, [q.id]: oi })}
                      className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-[13px] text-ink transition-colors ${tone}`}
                    >
                      {submitted && isRight ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" /> : null}
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
              {submitted ? (
                <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink-muted">{q.explanation}</p>
              ) : null}
            </div>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-xl border border-line px-3.5 py-2 text-[13px] font-medium text-ink-muted hover:text-ink">
            <ArrowLeft className="size-4" />
            Revoir le cours
          </button>
          {!submitted ? (
            <button type="button" onClick={onSubmit} disabled={!allAnswered} className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white hover:bg-accent-hover disabled:opacity-40">
              <ClipboardCheck className="size-4" />
              Valider mes réponses
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${passed ? "bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] text-[var(--color-ok)]" : "bg-[color-mix(in_oklab,var(--color-warn)_12%,transparent)] text-[var(--color-warn)]"}`}>
                {passed ? <Award className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                {score} % — {passed ? "validé" : `il faut ${PASSING_SCORE} %`}
              </span>
              {!passed ? (
                <button type="button" onClick={onRetry} className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-white hover:bg-accent-hover">
                  <RotateCcw className="size-4" />
                  Recommencer
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
