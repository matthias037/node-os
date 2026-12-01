import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FormulaireErp } from "@/components/erp/formulaire-view";
import { ressourceParSlug } from "@/config/erp";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `Modifier ${decodeURIComponent(id)} — NØDE ERP` };
}

/**
 * Modification d'un document.
 *
 * Même composant que la création : le formulaire bascule sur la présence de
 * `nom`. Deux écrans distincts auraient divergé au premier champ ajouté.
 *
 * La garde « document validé » n'est PAS ici mais sur la fiche, qui masque le
 * bouton : elle a besoin du `docstatus`, donc du document, que cette page
 * serveur ne lit pas. Un client qui forcerait l'URL verrait simplement ERPNext
 * refuser sa modification — le vrai verrou est là, et il est chez Frappe.
 */
export default async function PageModifier({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}) {
  const { ressource: slug, id } = await params;
  const ressource = ressourceParSlug(slug);
  if (!ressource || ressource.champs.length === 0) notFound();
  // Un ordre de fabrication ne se modifie pas : son brouillon se supprime et se
  // recrée (`RessourceErp.gestesRetires`). La fiche ne propose pas le bouton —
  // l'adresse tapée à la main ne doit pas ouvrir le formulaire pour autant.
  if (ressource.gestesRetires?.includes("modifier")) notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();

  return <FormulaireErp slug={slug} nom={decodeURIComponent(id)} />;
}
