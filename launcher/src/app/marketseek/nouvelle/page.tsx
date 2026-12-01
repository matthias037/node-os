import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { NouvelleEtude } from "@/components/marketseek/nouvelle-etude";

export const dynamic = "force-dynamic";

export default async function PageNouvelleEtude() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  // Les données de l'entreprise ne se croisent que s'il y en a : sans ERP ni
  // CRM au forfait, la case n'a rien à proposer et n'est pas montrée.
  const donneesPossibles = planAllows(session.plan, "erp") || planAllows(session.plan, "crm");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Nouvelle étude</h1>
        <p className="text-sm text-ink-muted">
          Décrivez le marché à étudier. L&apos;étude se documente sur le web, section par
          section, et vous prévient quand elle est prête.
        </p>
      </header>
      <NouvelleEtude donneesPossibles={donneesPossibles} solde={session.creditsBalance} />
    </div>
  );
}
