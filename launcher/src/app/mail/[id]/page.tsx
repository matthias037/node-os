import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Ancienne adresse d'un message : renvoyée vers l'écran à trois colonnes.
 *
 * ── Pourquoi une redirection plutôt qu'une seconde page ────────────────────
 *
 * Le message se lit désormais DANS la liste, à droite. Garder ici une seconde
 * implémentation du même écran donnerait deux chemins de lecture à maintenir —
 * et c'est le plus oublié des deux qui finirait par servir un message sans
 * vérifier le droit de le lire, ou par afficher son HTML hors du bac à sable.
 *
 * Cette adresse reste vivante parce qu'elle est CITÉE ailleurs : le bloc
 * « Échanges » des fiches ERP et CRM y renvoie, et un lien vers un message a pu
 * être copié ou mis en signet. Une redirection coûte une ligne ; un lien mort
 * coûte la confiance.
 */
export default async function MessagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/mail?message=${encodeURIComponent(decodeURIComponent(id))}`);
}
