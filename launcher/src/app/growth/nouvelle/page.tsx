import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { audiencesProposables } from "@/lib/growth/validation";
import { FormulaireSequence } from "@/components/growth/formulaire-sequence";

export const dynamic = "force-dynamic";

export default async function PageNouvelleSequence() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const boites = await boitesProposables(session.tenantId, session.userId);
  const audiences = audiencesProposables({
    crm: planAllows(session.plan, "crm"),
    erp: planAllows(session.plan, "erp"),
  }).map((a) => a.cle);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Nouvelle séquence</h1>
        <p className="text-sm text-ink-muted">
          À qui écrire, quoi leur dire, et quand s&apos;arrêter. La séquence est créée en brouillon :
          rien ne part avant que vous ne l&apos;activiez.
        </p>
      </header>
      <FormulaireSequence boites={boites} audiences={audiences} solde={session.creditsBalance} />
    </div>
  );
}
