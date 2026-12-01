import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerEtudes } from "@/lib/marketseek/depot";
import { ListeEtudes } from "@/components/marketseek/liste-etudes";

export const dynamic = "force-dynamic";

export default async function ToutesLesEtudes() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const etudes = await listerEtudes(session.tenantId, 200);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Toutes les études</h1>
        <p className="text-sm text-ink-muted">
          {etudes.length} étude{etudes.length > 1 ? "s" : ""} lancée{etudes.length > 1 ? "s" : ""}.
        </p>
      </header>
      <ListeEtudes etudes={etudes} />
    </div>
  );
}
