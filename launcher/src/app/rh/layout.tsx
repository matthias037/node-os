import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { SidebarRh } from "@/components/rh/sidebar";
import { CopiloteRh } from "@/components/rh/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "RH" };

/** Rendu dynamique obligatoire : la page dépend du cookie de session. */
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


/**
 * Gabarit du RH — strictement calqué sur celui de l'ERP.
 *
 * La garde protège l'AFFICHAGE, pas les données : les écrans interrogent Frappe
 * depuis le navigateur, et ce sont les rôles HRMS qui décident de ce qui est
 * lisible. Une page ne protège jamais une ressource.
 */
export default async function LayoutRh({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;

  // Écrans retirés par le Dirigeant. Lus ICI et transmis à la barre latérale :
  // elle est un composant client, elle ne peut pas interroger la base.
  // Le Dirigeant n'est jamais restreint.
  const refusees = await ecransRetiresPour(session);

  if (!planAllows(plan, "rh")) redirect("/apps");

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarRh refusees={refusees} />
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="rh" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile (`BarreMobile`),
          sinon la dernière ligne d'une liste reste cachée dessous. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">{children}</main>
      <CopiloteRh ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
    </div>
  );
}
