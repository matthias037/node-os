import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TeamRolesCard } from "@/components/settings/team-roles-card";
import { EnTeteReglage } from "@/components/settings/en-tete-reglage";
import { getSessionOrNull } from "@/lib/auth/session";
import { loadTeam } from "@/lib/tenancy/team";

export const metadata: Metadata = {
  title: "Membres et rôles",
};

/**
 * L'équipe : qui est là, qui est invité, et le rôle de chacun dans chaque
 * logiciel. Pour tout le monde — un salarié y voit ses collègues ; seul le
 * Dirigeant invite et change les rôles (la carte et les routes le tranchent).
 */
export default async function EquipePage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const team = await loadTeam({
    tenantId: session.tenantId,
    plan: session.plan,
    maxSeats: session.maxSeats,
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <EnTeteReglage
        titre="Membres et rôles"
        description="Invitez un collaborateur, et choisissez ce qu'il peut faire dans chaque logiciel."
      />
      <TeamRolesCard
        initialTeam={{
          ...team,
          viewer: {
            userId: session.userId,
            isManager: session.isManager,
            companyName: session.tenantName,
          },
        }}
      />
    </div>
  );
}
