import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FormulaireErp } from "@/components/erp/formulaire-view";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  return { title: r ? `${r.nouveauLibelle} — NØDE Projets` : "NØDE Projets" };
}

export default async function PageNouveauGantt({
  params,
}: {
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "gantt" || r.champs.length === 0) notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <FormulaireErp slug={slug} />;
}
