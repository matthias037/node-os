import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { ListeErp } from "@/components/erp/liste-view";
import { RESSOURCES_GANTT } from "@/config/gantt";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  return { title: r ? `${r.libelle} — NØDE Projets` : "NØDE Projets" };
}

export function generateStaticParams() {
  return RESSOURCES_GANTT.map((r) => ({ ressource: r.slug }));
}

/**
 * Liste d'une ressource Projets.
 *
 * `ListeErp` sert les deux applications : le nom est resté celui de l'ERP, où
 * il est né. Le renommer aurait touché quinze imports pour un gain nul.
 */
export default async function PageListeGantt({
  params,
}: {
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "gantt") notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <ListeErp slug={slug} />;
}
