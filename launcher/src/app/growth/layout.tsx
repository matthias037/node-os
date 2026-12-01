import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { basesDuForfait } from "@/lib/atelier/logiciels";
import { SidebarGrowth } from "@/components/growth/sidebar";
import { CopiloteGrowth } from "@/components/growth/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "Growth Engine" };

export const dynamic = "force-dynamic";

/**
 * Gabarit de NØDE Growth Engine — identique à ceux des autres logiciels.
 *
 * La garde protège l'AFFICHAGE ; les routes d'API portent leur propre
 * `requireFeature("growth")`.
 *
 * ── L'assistant marketing (02/10/2026) ──────────────────────────────────────
 *
 * Ce gabarit n'avait pas d'assistant : « une séquence se règle, elle ne se
 * discute pas ». C'est toujours vrai des séquences. Mais le marketing commence
 * AVANT elles — trouver à qui écrire —, et c'est ce travail-là que l'assistant
 * fait : chercher sur le web, lire les pages, créer les pistes, écrire.
 */
export default async function LayoutGrowth({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!planAllows(session.plan, "growth")) redirect("/apps");

  // Les écrans retirés par le Dirigeant, et les logiciels du forfait : l'assistant
  // ne propose ni un écran fermé à cette personne, ni un logiciel non acheté.
  const refusees = await ecransRetiresPour(session);

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarGrowth />
      <SuiviEcran application="growth" />
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">
        {children}
      </main>
      <CopiloteGrowth ecransRetires={refusees} basesAutorisees={basesDuForfait(session.plan as PlanId)} />
    </div>
  );
}
