import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { ListeErp } from "@/components/erp/liste-view";
import { RESSOURCES_RH } from "@/config/rh";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  return { title: r ? `${r.libelle} — NØDE RH` : "NØDE RH" };
}

export function generateStaticParams() {
  return RESSOURCES_RH.map((r) => ({ ressource: r.slug }));
}

/**
 * Liste d'une ressource RH.
 *
 * `ListeErp` sert les deux applications : le nom est resté celui de l'ERP, où
 * il est né. Le renommer aurait touché quinze imports pour un gain nul.
 */
export default async function PageListeRh({
  params,
}: {
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "rh") notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <ListeErp slug={slug} />;
}
