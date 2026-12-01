import { PageHeader } from "@/components/ui/page-header";
import { DiagrammeGantt } from "@/components/gantt/diagramme";

/**
 * Accueil du module Projets.
 *
 * Le DIAGRAMME, et non un tableau de bord de chiffres. C'est la différence avec
 * l'ERP et le RH : ce qu'on vient chercher dans un planning, c'est de voir — un
 * chevauchement, un retard, un trou. Des indicateurs le diraient moins bien que
 * la vue elle-même.
 */
export default async function PagePlanning({
  searchParams,
}: {
  /** `?vue=calendrier&jour=AAAA-MM-JJ` : ouvert sur le calendrier, au mois de ce jour (la carte de NØDE Mail y mène). */
  searchParams: Promise<{ vue?: string; jour?: string }>;
}) {
  const { vue, jour } = await searchParams;
  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Planning"
        description="Votre semaine heure par heure : rendez-vous, relances du CRM, congés. Et le Gantt de vos projets."
      />
      <DiagrammeGantt
        vueInitiale={vue === "calendrier" || vue === "mois" ? "mois" : vue === "chronologie" || vue === "gantt" ? "chronologie" : "semaine"}
        jourInitial={jour}
      />
    </div>
  );
}
