import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { missionParCle } from "@/config/growth-missions";
import { missionsOuvertes } from "@/lib/growth/missions-requete";
import { LancerMission } from "@/components/growth/lancer-mission";

export const dynamic = "force-dynamic";

/** Une mission de Growth : voir qui recevra, relire, lancer. */
export default async function PageMission({ params }: { params: Promise<{ cle: string }> }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const mission = missionParCle((await params).cle);
  if (!mission || !missionsOuvertes(session.plan).some((m) => m.cle === mission.cle)) notFound();
  return <LancerMission cle={mission.cle} />;
}
