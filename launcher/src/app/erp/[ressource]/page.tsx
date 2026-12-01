import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { ListeErp } from "@/components/erp/liste-view";
import { RESSOURCES_ERP, ressourceParSlug } from "@/config/erp";

/**
 * Liste d'une ressource ERP.
 *
 * `params` est une PROMESSE depuis Next 16 : l'accès synchrone a été retiré
 * (guide de migration 15 → 16, « Async Request APIs »).
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const ressource = ressourceParSlug(slug);
  return { title: ressource ? `${ressource.libelle} — NØDE ERP` : "NØDE ERP" };
}

/**
 * Les treize slugs sont connus à la compilation : les pré-rendre évite qu'un
 * slug inventé atteigne le composant client, où `ressourceParSlug` renverrait
 * `undefined` et ferait tomber la page.
 */
export function generateStaticParams() {
  return RESSOURCES_ERP.map((r) => ({ ressource: r.slug }));
}

export default async function PageListe({
  params,
  searchParams,
}: {
  params: Promise<{ ressource: string }>;
  searchParams: Promise<{ onglet?: string | string[] }>;
}) {
  const { ressource: slug } = await params;
  const { onglet } = await searchParams;
  if (!ressourceParSlug(slug)) notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();

  // `?onglet=retard` : la liste s'ouvre sur cet onglet (tuiles du tableau de bord).
  return <ListeErp slug={slug} ongletDemande={typeof onglet === "string" ? onglet.slice(0, 40) : undefined} />;
}
