import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerSessions } from "@/lib/sessions/depot";
import { ListeSessions } from "@/components/sessions/liste-sessions";

export const dynamic = "force-dynamic";

export default async function ToutesLesSessions() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const acces = { userId: session.userId, isManager: session.isManager };

  const sessions = await listerSessions(session.tenantId, acces, 200);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Toutes les sessions
        </h1>
        <p className="text-sm text-ink-muted">
          {sessions.length} session{sessions.length > 1 ? "s" : ""} enregistrée
          {sessions.length > 1 ? "s" : ""}.
        </p>
      </header>
      <ListeSessions sessions={sessions} />
    </div>
  );
}
