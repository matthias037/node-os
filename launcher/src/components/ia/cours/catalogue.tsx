import Link from "next/link";
import { ArrowRight, Award, BookOpen, Clock, Dumbbell } from "lucide-react";
import { etapes, exercicesDe, PASSING_SCORE, type CourseEntry } from "@/config/courses";

/**
 * Les briques du catalogue des formations — une carte par logiciel, une étape
 * numérotée par cours du parcours IA.
 *
 * Dans leur propre fichier, sans `server-only` ni état : la page témoin
 * `/admin/design` les rend avec des données fictives pour juger l'apparence,
 * la page réelle les rend avec la progression lue en base.
 */

export interface Avancement {
  step_index: number;
  quiz_score: number | null;
  completed_at?: Date | null;
}

export type Etat = "validee" | "en_cours" | "a_commencer";

/**
 * Validée : examen réussi ET exercices faits — c'est ce que dit `completed_at`
 * (19/10/2026). Un examen réussi, exercices en attente, reste « en cours ».
 * `completed_at` absent (la planche de design) : l'examen seul en décide.
 */
export function etatDe(entry: CourseEntry, p: Avancement | undefined): { etat: Etat; pourcent: number } {
  const total = etapes(entry);
  const examen = (p?.quiz_score ?? -1) >= PASSING_SCORE;
  if (p?.completed_at || (examen && p?.completed_at === undefined)) return { etat: "validee", pourcent: 100 };
  if (examen) return { etat: "en_cours", pourcent: 95 };
  if ((p?.step_index ?? 0) > 0) {
    return { etat: "en_cours", pourcent: Math.min(95, Math.round(((p!.step_index + 1) / total) * 100)) };
  }
  return { etat: "a_commencer", pourcent: 0 };
}

export function EnTete({ icone, titre, texte }: { icone: React.ReactNode; titre: string; texte: string }) {
  return (
    <div className="space-y-1">
      <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
        {icone}
        {titre}
      </h3>
      <p className="text-sm text-ink-muted">{texte}</p>
    </div>
  );
}

function Pastille({ etat }: { etat: Etat }) {
  if (etat === "validee") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-ok)]">
        <Award className="size-3" />
        Validée
      </span>
    );
  }
  if (etat === "en_cours") {
    return (
      <span className="rounded-full bg-[color-mix(in_oklab,var(--color-warn)_12%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warn)]">
        En cours
      </span>
    );
  }
  return null;
}

/** « 3 exercices » : ce qui se fait dans le vrai logiciel, et se vérifie. */
function Exercices({ entry }: { entry: CourseEntry }) {
  const n = exercicesDe(entry.course).length;
  if (n === 0) return null;
  return (
    <span className="flex items-center gap-1 whitespace-nowrap">
      <Dumbbell className="size-3" />
      {n} exercice{n > 1 ? "s" : ""}
    </span>
  );
}

function Jauge({ pourcent }: { pourcent: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden>
      <div
        className={`h-full rounded-full transition-all ${pourcent >= 100 ? "bg-[var(--color-ok)]" : "bg-accent"}`}
        style={{ width: `${pourcent}%` }}
      />
    </div>
  );
}

export function CarteCours({ entry, avancement }: { entry: CourseEntry; avancement: { etat: Etat; pourcent: number } }) {
  const Icone = entry.icone;
  return (
    <Link
      href={`/ia/cours/${entry.id}`}
      className="group flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xs transition-colors hover:border-line-strong hover:bg-surface-2"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Icone className="size-5" />
        </span>
        <Pastille etat={avancement.etat} />
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-ink">{entry.title}</p>
        <p className="text-[13px] leading-relaxed text-ink-muted">{entry.outcome}</p>
      </div>
      <div className="mt-auto space-y-2">
        <Jauge pourcent={avancement.pourcent} />
        <div className="flex items-center justify-between text-[11px] text-ink-faint">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1 whitespace-nowrap"><BookOpen className="size-3" />{entry.level}</span>
            <span className="flex items-center gap-1 whitespace-nowrap"><Clock className="size-3" />{entry.duration}</span>
            <span className="whitespace-nowrap">{etapes(entry)} étapes</span>
            <Exercices entry={entry} />
          </span>
          <span className="flex items-center gap-1 font-semibold text-accent opacity-0 transition-opacity group-hover:opacity-100">
            {avancement.etat === "validee" ? "Revoir" : avancement.etat === "en_cours" ? "Reprendre" : "Commencer"}
            <ArrowRight className="size-3" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function EtapeParcours({
  entry,
  numero,
  avancement,
}: {
  entry: CourseEntry;
  numero: number;
  avancement: { etat: Etat; pourcent: number };
}) {
  const Icone = entry.icone;
  const validee = avancement.etat === "validee";
  return (
    <li className="relative">
      <span
        className={`absolute -left-9 top-4 grid size-8 place-items-center rounded-full border text-[12px] font-bold tabular-nums sm:-left-11 sm:size-10 sm:text-[13px] ${
          validee
            ? "border-[var(--color-ok)] bg-[var(--color-ok)] text-white"
            : avancement.etat === "en_cours"
              ? "border-accent bg-accent text-white"
              : "border-line-strong bg-surface text-ink-muted"
        }`}
      >
        {validee ? <Award className="size-4" /> : numero}
      </span>
      <Link
        href={`/ia/cours/${entry.id}`}
        className="group flex items-start gap-4 rounded-2xl border border-line bg-surface p-4 shadow-xs transition-colors hover:border-line-strong hover:bg-surface-2"
      >
        <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent sm:grid">
          <Icone className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-ink">{entry.title}</p>
            <Pastille etat={avancement.etat} />
          </div>
          <p className="text-[13px] leading-relaxed text-ink-muted">{entry.outcome}</p>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-faint">
            <span className="flex items-center gap-1 whitespace-nowrap"><BookOpen className="size-3" />{entry.level}</span>
            <span className="flex items-center gap-1 whitespace-nowrap"><Clock className="size-3" />{entry.duration}</span>
            <Exercices entry={entry} />
            {entry.audience === "manager" ? <span>Dirigeant</span> : null}
          </div>
          {avancement.etat === "en_cours" ? <Jauge pourcent={avancement.pourcent} /> : null}
        </div>
        <ArrowRight className="mt-1 size-4 shrink-0 text-ink-faint transition-colors group-hover:text-accent" />
      </Link>
    </li>
  );
}
