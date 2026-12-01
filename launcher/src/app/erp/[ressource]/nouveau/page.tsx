import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FormulaireErp } from "@/components/erp/formulaire-view";
import { ressourceParSlug } from "@/config/erp";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string }>;
}): Promise<Metadata> {
  const { ressource: slug } = await params;
  const ressource = ressourceParSlug(slug);
  return { title: ressource ? `${ressource.nouveauLibelle} — NØDE ERP` : "NØDE ERP" };
}

/**
 * Création d'un document.
 *
 * Ce segment statique `nouveau` est résolu par Next AVANT le segment dynamique
 * `[id]` voisin : aucun risque qu'un document nommé « nouveau » le détourne.
 */
export default async function PageNouveau({
  params,
}: {
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const ressource = ressourceParSlug(slug);

  // Une ressource sans champ déclaré est en lecture seule : afficher un
  // formulaire vide laisserait croire à une création possible.
  if (!ressource || ressource.champs.length === 0) notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();

  return <FormulaireErp slug={slug} />;
}
