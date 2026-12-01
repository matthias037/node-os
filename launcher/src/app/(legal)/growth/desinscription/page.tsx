import type { Metadata } from "next";
import { DesinscriptionGrowth } from "@/components/growth/desinscription";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ne plus recevoir de messages",
  description: "Ne plus recevoir les messages commerciaux d'une entreprise cliente de NØDE OS.",
  // Une page de désinscription n'a rien à faire dans un moteur de recherche.
  robots: { index: false, follow: false },
};

/**
 * Page publique du lien « ne plus recevoir de messages » porté par chaque
 * message d'une séquence.
 *
 * ⚠️  Elle NE désinscrit PAS à l'ouverture — les pré-chargeurs de liens et les
 *     antivirus de passerelle visitent les adresses des messages. Un clic sur
 *     un bouton ne peut venir que d'un humain. Et elle ne demande rien d'autre :
 *     ni compte, ni ressaisie de l'adresse — le jeton suffit.
 */
export default async function DesinscriptionGrowthPage({
  searchParams,
}: {
  searchParams: Promise<{ j?: string }>;
}) {
  const { j } = await searchParams;
  return <DesinscriptionGrowth jeton={j ?? ""} />;
}
