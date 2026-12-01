import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { lireSequence } from "@/lib/growth/depot";
import { audiencesProposables } from "@/lib/growth/validation";
import { FormulaireSequence } from "@/components/growth/formulaire-sequence";

export const dynamic = "force-dynamic";

export default async function PageModifierSequence({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const { id } = await params;
  const sequence = await lireSequence(session.tenantId, id);
  if (!sequence) notFound();
  // Une séquence active se met en pause avant d'être modifiée : la fiche le dit.
  if (sequence.statut === "active") redirect(`/growth/${id}`);

  const boites = await boitesProposables(session.tenantId, sequence.createur ?? session.userId);
  const audiences = audiencesProposables({
    crm: planAllows(session.plan, "crm"),
    erp: planAllows(session.plan, "erp"),
  }).map((a) => a.cle);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Modifier la séquence</h1>
        <p className="text-sm text-ink-muted">{sequence.nom}</p>
      </header>
      <FormulaireSequence boites={boites} audiences={audiences} solde={session.creditsBalance} initiale={sequence} />
    </div>
  );
}
