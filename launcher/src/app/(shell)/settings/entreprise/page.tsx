import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, planOf } from "@/config/plans";
import { lireEntreprise } from "@/lib/tenancy/entreprise";
import { EntrepriseForm } from "@/components/settings/entreprise-form";

export const metadata: Metadata = {
  title: "Paramètres de l'entreprise",
  description: "Raison sociale, devise et exercice comptable de votre entreprise.",
};

/**
 * Écran des paramètres de l'entreprise.
 *
 * ── Pourquoi une page dédiée, et non une carte de plus ──────────────────────
 *
 * L'écran des réglages porte déjà le compte, la facturation, l'équipe, les
 * accès, la consommation et la zone sensible. Y ajouter huit champs de plus
 * ferait une page qu'on parcourt au lieu de la lire. La navigation depuis
 * « Administration générale » reste la même — c'est la destination qui change :
 * un écran NØDE OS au lieu du Desk de Frappe.
 *
 * ── Le refus est un 404, pas une redirection ────────────────────────────────
 *
 * Un salarié qui tape l'adresse ne doit pas apprendre que l'écran existe et lui
 * est refusé. `notFound()` ne dit rien de plus que « il n'y a rien ici ».
 */
export default async function EntreprisePage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  // Sans ERPNext, il n'y a pas de société à régler : on l'explique plutôt que
  // d'afficher un formulaire vide qui échouerait à l'enregistrement.
  if (!planAllows(session.plan, "erp")) {
    return <HorsForfait plan={planOf(session.plan).labelFr} />;
  }

  const entreprise = await lireEntreprise(session.tenantName);
  if (!entreprise) return <EnCoursDeCreation />;

  return <EntrepriseForm initial={entreprise} retourLibelle="Paramètres" />;
}

function HorsForfait({ plan }: { plan: string }) {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-5">
        <Lock className="mt-0.5 size-4 shrink-0 text-ink-faint" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-ink">
            Paramètres comptables indisponibles
          </p>
          <p className="text-sm leading-relaxed text-ink-muted">
            Raison sociale, devise et exercice comptable appartiennent au module de
            gestion, absent du forfait {plan}. Ils seront disponibles dès le passage à
            un forfait qui l&apos;inclut, sans reconfiguration de votre part.
          </p>
        </div>
      </div>
    </div>
  );
}

function EnCoursDeCreation() {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <p className="text-sm font-medium text-ink">
          Votre espace comptable est en cours de préparation
        </p>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          La société n&apos;est pas encore créée sur votre espace. Cela prend quelques
          minutes après la souscription ; rechargez cette page dans un instant.
        </p>
      </div>
    </div>
  );
}
