import type { Metadata } from "next";
import { Desinscription } from "@/components/rgpd/desinscription";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Se désinscrire",
  description: "Ne plus recevoir la lettre d'information de NØDE OS.",
  // Une page de désinscription n'a rien à faire dans un moteur de recherche :
  // elle n'a de sens que depuis le lien d'un message reçu.
  robots: { index: false, follow: false },
};

/**
 * Page publique de désinscription.
 *
 * ── Pourquoi elle demande confirmation ──────────────────────────────────────
 *
 * ⚠️  Elle NE désinscrit PAS à l'ouverture. Les antivirus de passerelle, les
 *     pré-chargeurs de liens et les prévisualisations de sécurité visitent les
 *     adresses contenues dans les messages : désinscrire sur simple affichage
 *     retirerait de la liste des gens qui n'ont rien demandé, et personne ne
 *     comprendrait pourquoi.
 *
 *     Un clic sur un bouton, en revanche, ne peut venir que d'un humain.
 *
 * ── Et pourquoi elle ne demande RIEN d'autre ────────────────────────────────
 *
 * Ni compte, ni mot de passe, ni ressaisie de l'adresse. Le retrait du
 * consentement doit être aussi simple que son recueil : faire retaper son
 * adresse pour ne plus la donner serait un obstacle, et un obstacle est
 * exactement ce que la loi refuse ici.
 */
export default async function DesinscriptionPage({
  searchParams,
}: {
  searchParams: Promise<{ jeton?: string }>;
}) {
  const { jeton } = await searchParams;
  return <Desinscription jeton={jeton ?? ""} />;
}
