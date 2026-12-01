import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ConsommationCard } from "@/components/settings/consommation-card";
import { EnTeteReglage } from "@/components/settings/en-tete-reglage";
import { getSessionOrNull } from "@/lib/auth/session";
import { releveConsommation } from "@/lib/tenancy/consommation";

export const metadata: Metadata = {
  title: "Consommation",
};

/** Réservée au Dirigeant : un salarié n'a pas à savoir ce que ses collègues consomment. */
export default async function ConsommationPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  const consommation = await releveConsommation(session.tenantId, 30);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <EnTeteReglage
        titre="Consommation"
        description="Qui utilise les crédits IA de l'entreprise, et dans quel logiciel."
      />
      <ConsommationCard initial={consommation} />
    </div>
  );
}
