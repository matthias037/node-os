import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { marchesOuvertsA, veilleOuverteA } from "@/lib/marches/ouverture";
import { SidebarCrm } from "@/components/crm/sidebar";
import { CopiloteCrm } from "@/components/crm/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "CRM" };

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

/** Gabarit du CRM — identique à ceux de l'ERP, du RH et des projets. */
export default async function LayoutCrm({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;

  // Écrans retirés par le Dirigeant. Lus ICI et transmis à la barre latérale :
  // elle est un composant client, elle ne peut pas interroger la base.
  // Le Dirigeant n'est jamais restreint.
  const refusees = await ecransRetiresPour(session);

  if (!planAllows(plan, "crm")) redirect("/apps");

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      {/* L'ouverture des marchés publics se lit dans un réglage du serveur : la barre, composant client, la reçoit. */}
      <SidebarCrm refusees={refusees} marches={session ? marchesOuvertsA(session.tenantId) : false} veille={session ? veilleOuverteA(session.tenantId) : false} />
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="crm" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile (`BarreMobile`),
          sinon la dernière ligne d'une liste reste cachée dessous. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">{children}</main>
      <CopiloteCrm ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
    </div>
  );
}
