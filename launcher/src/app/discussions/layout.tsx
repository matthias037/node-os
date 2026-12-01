import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "Discussions" };

export const dynamic = "force-dynamic";

/**
 * Gabarit de NØDE Discussions.
 *
 * Plein cadre, comme la conversation et l'atelier : un fil de discussion vit
 * dans la hauteur de la fenêtre, et c'est lui qui défile, pas la page. Pas de
 * barre de raccourcis du bas — elle recouvrirait la zone de saisie sur
 * téléphone, précisément là où l'on tape.
 *
 * La garde protège l'AFFICHAGE ; chaque route d'API porte son propre
 * `requireFeature("discussions")`. L'absence de session se traite avant le
 * forfait — sinon un visiteur déconnecté serait renvoyé vers /apps avec un
 * refus de forfait pour toute explication.
 */
export default async function LayoutDiscussions({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!planAllows(session.plan, "discussions")) redirect("/apps");

  return (
    <>
      {children}
      <SuiviEcran application="discussions" />
    </>
  );
}
