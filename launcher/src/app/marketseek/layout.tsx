import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { SidebarMarketSeek } from "@/components/marketseek/sidebar";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "MarketSeek" };

export const dynamic = "force-dynamic";

/**
 * Gabarit de NØDE MarketSeek — identique à ceux des autres logiciels.
 *
 * ── Ce que cette garde protège, et ce qu'elle ne protège pas ────────────────
 *
 * Elle empêche l'AFFICHAGE du module à un forfait qui ne l'inclut pas ; les
 * routes d'API portent leur propre `requireFeature("marketseek")`. Une page ne
 * protège jamais une ressource.
 *
 * Pas de copilote ici : il n'existe pas d'agent MarketSeek sur la plateforme,
 * et un bouton qui ouvrirait un assistant muet serait pire qu'aucun bouton.
 */
export default async function LayoutMarketSeek({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const plan = session.plan as PlanId;
  // Vers /apps et non un 404 : le client A un espace, MarketSeek fait
  // simplement partie d'un forfait supérieur. Le hub le lui dit.
  if (!planAllows(plan, "marketseek")) redirect("/apps");

  return (
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarMarketSeek />
      <SuiviEcran application="marketseek" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">
        {children}
      </main>
    </div>
  );
}
