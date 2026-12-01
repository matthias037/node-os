import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { lireEtude } from "@/lib/marketseek/depot";
import { FicheEtude } from "@/components/marketseek/fiche-etude";

export const dynamic = "force-dynamic";

export default async function PageEtude({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const { id } = await params;
  const etude = await lireEtude(session.tenantId, id);
  if (!etude) notFound();

  return (
    <FicheEtude
      initiale={etude}
      peutSupprimer={session.isManager || etude.userId === session.userId}
    />
  );
}
