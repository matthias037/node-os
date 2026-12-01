import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { inscritsDeSequence, lireSequence } from "@/lib/growth/depot";
import { FicheSequence } from "@/components/growth/fiche-sequence";

export const dynamic = "force-dynamic";

export default async function PageSequence({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const { id } = await params;
  const sequence = await lireSequence(session.tenantId, id);
  if (!sequence) notFound();
  const inscrits = await inscritsDeSequence(session.tenantId, id, 300);

  return (
    <FicheSequence
      initiale={sequence}
      inscritsInitiaux={inscrits}
      peutGerer={session.isManager || sequence.createur === session.userId}
      monEmail={session.email}
    />
  );
}
