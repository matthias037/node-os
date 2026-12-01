import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FormulaireErp } from "@/components/erp/formulaire-view";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `Modifier ${decodeURIComponent(id)} — NØDE Projets` };
}

export default async function PageModifierGantt({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}) {
  const { ressource: slug, id } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "gantt" || r.champs.length === 0) notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <FormulaireErp slug={slug} nom={decodeURIComponent(id)} />;
}
