import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerSequences } from "@/lib/growth/depot";
import { ListeSequences } from "@/components/growth/liste-sequences";

export const dynamic = "force-dynamic";

export default async function ToutesLesSequences() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const sequences = await listerSequences(session.tenantId, 200);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Toutes les séquences</h1>
        <p className="text-sm text-ink-muted">
          {sequences.length} séquence{sequences.length > 1 ? "s" : ""}, les actives d&apos;abord.
        </p>
      </header>
      <ListeSequences sequences={sequences} />
    </div>
  );
}
