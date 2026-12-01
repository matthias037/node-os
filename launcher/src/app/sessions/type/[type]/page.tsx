import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerSessions } from "@/lib/sessions/depot";
import { modeleSession } from "@/config/sessions";
import { ListeSessions } from "@/components/sessions/liste-sessions";

export const dynamic = "force-dynamic";

export default async function PageParType({
  params,
}: {
  params: Promise<{ type: string }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const acces = { userId: session.userId, isManager: session.isManager };

  const { type } = await params;
  const modele = modeleSession(type);
  if (!modele) notFound();

  // Filtrage en mémoire : une PME compte des dizaines de sessions, pas des
  // dizaines de milliers. Un index par type serait de l'optimisation prématurée.
  const toutes = await listerSessions(session.tenantId, acces, 200);
  const sessions = toutes.filter((s) => s.type === modele.id);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {modele.libelle}
        </h1>
        <p className="text-sm text-ink-muted">{modele.description}</p>
      </header>
      <ListeSessions
        sessions={sessions}
        vide={{
          titre: `Aucune session de type « ${modele.libelleSingulier} »`,
          description: modele.description,
        }}
      />
    </div>
  );
}
