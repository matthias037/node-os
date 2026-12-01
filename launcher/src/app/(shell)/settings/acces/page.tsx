import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AccesPagesCard } from "@/components/settings/acces-pages-card";
import { EnTeteReglage } from "@/components/settings/en-tete-reglage";
import { getSessionOrNull } from "@/lib/auth/session";
import { apercuAcces } from "@/lib/tenancy/acces-pages";

export const metadata: Metadata = {
  title: "Accès aux écrans",
};

/** Réservée au Dirigeant : un salarié n'a pas à régler ce que voient ses collègues. */
export default async function AccesPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  const acces = await apercuAcces(session.tenantId);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <EnTeteReglage
        titre="Accès aux écrans"
        description="Retirez des écrans précis du menu d'une personne. Ce sont ses rôles qui protègent vraiment les données."
      />
      <AccesPagesCard initial={acces} />
    </div>
  );
}
