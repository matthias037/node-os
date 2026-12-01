import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DangerZoneCard } from "@/components/settings/danger-zone-card";
import { EnTeteReglage } from "@/components/settings/en-tete-reglage";
import { getSessionOrNull } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Supprimer l'espace",
};

/**
 * La fermeture définitive de l'espace, sur sa propre page : elle n'est plus au
 * pied d'une longue page de réglages, où l'on tombait dessus en cherchant
 * autre chose. Réservée au Dirigeant ; c'est `requireManager()` qui refuse.
 */
export default async function EspacePage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <EnTeteReglage
        titre="Supprimer l'espace"
        description="Fermer définitivement l'espace de l'entreprise. Rien ne pourra être récupéré."
      />
      <DangerZoneCard companyName={session.tenantName} />
    </div>
  );
}
