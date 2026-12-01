import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FicheGantt } from "@/components/gantt/fiche";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `${decodeURIComponent(id)} — NØDE Projets` };
}

export default async function PageDocumentGantt({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}) {
  const { ressource: slug, id } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "gantt") notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <FicheGantt slug={slug} nom={decodeURIComponent(id)} />;
}
