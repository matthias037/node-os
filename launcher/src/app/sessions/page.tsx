import { redirect } from "next/navigation";
import Link from "next/link";
import { Clock, ListMusic, Mic, Sparkles } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerSessions, statistiques } from "@/lib/sessions/depot";
import { StatTile } from "@/components/erp/stat-tile";
import { Section, SectionLabel } from "@/components/erp/section";
import { ListeSessions } from "@/components/sessions/liste-sessions";
import { TYPES_SESSION } from "@/config/sessions";

export const dynamic = "force-dynamic";

/**
 * Tableau de bord des Sessions IA.
 *
 * Rendu côté SERVEUR, comme les autres modules : la page s'affiche complète du
 * premier coup, sans cascade de requêtes ni `setState` au montage.
 */
export default async function TableauBordSessions() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const acces = { userId: session.userId, isManager: session.isManager };

  const [stats, recentes] = await Promise.all([
    statistiques(session.tenantId, acces),
    listerSessions(session.tenantId, acces, 8),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Sessions IA</h1>
          <p className="text-sm text-ink-muted">
            Enregistrez vos réunions, entretiens et audits : la transcription et le
            compte-rendu sont produits automatiquement.
          </p>
        </div>
        <Link
          href="/sessions/nouvelle"
          data-visite="sessions-nouveau"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-strong"
        >
          <Mic className="size-4" />
          Nouvel enregistrement
        </Link>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Sessions" value={String(stats.total)} icon={ListMusic} />
        <StatTile
          label="Comptes-rendus"
          value={String(stats.terminees)}
          icon={Sparkles}
          tone={stats.terminees > 0 ? "ok" : "neutral"}
        />
        <StatTile
          label="En traitement"
          value={String(stats.enCours)}
          icon={Clock}
          tone={stats.enCours > 0 ? "warn" : "neutral"}
        />
        <StatTile
          label="Audio traité"
          value={stats.moinsDUneMinute ? "< 1 min" : `${stats.minutesAudio} min`}
          icon={Mic}
          hint="Cumul depuis l'ouverture de l'espace"
        />
      </div>

      <SectionLabel>Par usage</SectionLabel>
      <div data-visite="sessions-usages" className="grid gap-3 sm:grid-cols-3">
        {TYPES_SESSION.map((t) => (
          <Link
            key={t.id}
            href={`/sessions/type/${t.id}`}
            className="group rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-accent/40"
          >
            <span className="grid size-9 place-items-center rounded-lg bg-surface-2 text-ink-muted transition-colors group-hover:text-accent">
              <t.icone className="size-4" />
            </span>
            <p className="mt-2.5 text-sm font-semibold text-ink">{t.libelle}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
              {t.description}
            </p>
            <p className="mt-2 text-xs font-medium text-ink-faint">
              {stats.parType[t.id] ?? 0} session
              {(stats.parType[t.id] ?? 0) > 1 ? "s" : ""}
            </p>
          </Link>
        ))}
      </div>

      <SectionLabel>Dernières sessions</SectionLabel>
      <Section flush>
        <ListeSessions sessions={recentes} />
      </Section>

      {recentes.length > 0 ? (
        <div className="text-center">
          <Link
            href="/sessions/toutes"
            className="text-sm font-medium text-accent hover:underline"
          >
            Voir toutes les sessions
          </Link>
        </div>
      ) : null}
    </div>
  );
}
