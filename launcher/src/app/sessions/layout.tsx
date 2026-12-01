import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { SidebarSessions } from "@/components/sessions/sidebar";
import { CopiloteSessions } from "@/components/sessions/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "Sessions IA" };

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


/** Gabarit des Sessions IA — identique à ceux de l'ERP, du RH et des Projets. */
export default async function LayoutSessions({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;

  const refusees = await ecransRetiresPour(session);

  if (!planAllows(plan, "sessions")) redirect("/apps");

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarSessions refusees={refusees} />
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="sessions" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile (`BarreMobile`),
          sinon la dernière ligne d'une liste reste cachée dessous. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">{children}</main>
      <CopiloteSessions ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
    </div>
  );
}
