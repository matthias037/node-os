import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { ListeErp } from "@/components/erp/liste-view";
import { RESSOURCES_CRM } from "@/config/crm";
import { ressourceParSlug } from "@/config/ressources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  return { title: r ? `${r.libelle} — NØDE CRM` : "NØDE CRM" };
}

export function generateStaticParams() {
  return RESSOURCES_CRM.map((r) => ({ ressource: r.slug }));
}

/**
 * Liste d'une ressource CRM.
 *
 * ⚠️  C'est le MÊME `ListeErp` que l'ERP, le RH et les projets — recherche, tri,
 *     pagination, colonnes secondaires masquées sous 1024px, squelette de
 *     chargement compris. Recopier ces écrans pour le CRM aurait produit une
 *     quatrième variante qui aurait dérivé au premier correctif ; c'est
 *     précisément ce que le kit existe pour empêcher.
 */
export default async function PageListeCrm({
  params,
}: {
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "crm") notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();
  return <ListeErp slug={slug} />;
}
