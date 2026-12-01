import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FicheErp } from "@/components/erp/fiche-erp";
import { ressourceParSlug } from "@/config/erp";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `${decodeURIComponent(id)} — NØDE ERP` };
}

export default async function PageDocument({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}) {
  const { ressource: slug, id } = await params;
  if (!ressourceParSlug(slug)) notFound();
  if (masqueParConformite(slug)) notFound();

  // « Écrire » ouvre la messagerie interne quand le forfait la comprend, sinon
  // le logiciel de courrier du poste.
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;
  return <FicheErp slug={slug} nom={decodeURIComponent(id)} messagerie={planAllows(plan, "mail")} />;
}
