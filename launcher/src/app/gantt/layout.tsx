import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { SidebarGantt } from "@/components/gantt/sidebar";
import { CopiloteGantt } from "@/components/gantt/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "Projets" };

export const dynamic = "force-dynamic";

/**
 * Les logiciels compris dans le forfait, en clés d'URL.
 *
 * ⚠️  Calculé côté SERVEUR, comme les écrans retirés, et pour la même raison :
 *     `planAllows` lit la grille des forfaits, que le navigateur n'a pas à
 *     connaître. L'assistant s'en sert pour ne pas proposer un écran — ni créer
 *     une tâche — dans un logiciel que le client n'a pas acheté.
 */
const BASES_DU_FORFAIT = ["erp", "rh", "gantt", "crm", "sessions", "mail"] as const;

function basesDuForfait(plan: PlanId): string[] {
  return BASES_DU_FORFAIT.filter((b) => planAllows(plan, b));
}


/** Gabarit des Projets — identique à ceux de l'ERP et du RH. */
export default async function LayoutGantt({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;

  // Écrans retirés par le Dirigeant. Lus ICI et transmis à la barre latérale :
  // elle est un composant client, elle ne peut pas interroger la base.
  // Le Dirigeant n'est jamais restreint.
  const refusees = await ecransRetiresPour(session);

  if (!planAllows(plan, "gantt")) redirect("/apps");

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarGantt refusees={refusees} estDirigeant={Boolean(session?.isManager)} />
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="gantt" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile (`BarreMobile`),
          sinon la dernière ligne d'une liste reste cachée dessous. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">{children}</main>
      <CopiloteGantt ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
    </div>
  );
}
