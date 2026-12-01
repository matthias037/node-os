import "server-only";

import { markdownEnTexte } from "@/lib/mail/texte";

/**
 * Le texte d'un message, débarrassé de la formule d'appel et de la signature
 * qu'un modèle y ajoute par habitude — le code pose les siennes.
 *
 * ── Pourquoi le code signe, et pas le modèle ────────────────────────────────
 *
 * Laissé libre, un modèle signe « Marie Durand et Jean Martin, fondateurs » —
 * Jean Martin n'existe pas — ou ajoute une adresse de contact de son cru
 * (banc d'essai du 02/10/2026). Le prénom et le nom de la personne sont ceux de
 * son compte : il n'y a rien à rédiger, donc rien à inventer.
 *
 * Deux appelants : les messages à plusieurs contacts de l'atelier
 * (`atelier/outils/email`), et les brouillons qu'un compte-rendu de réunion
 * propose (`sessions/rapport`).
 */
export function sansFormules(texte: string): string {
  const lignes = markdownEnTexte(texte).split("\n");
  // En tête : « Bonjour, », « Madame, Monsieur, »…
  while (lignes.length && (!lignes[0].trim() || /^(?:bonjour|bonsoir|madame|monsieur|cher|chère|chers)\b[^.!?]{0,60}[,!]?\s*$/i.test(lignes[0].trim()))) {
    lignes.shift();
  }
  // En pied : tout ce qui suit la formule de politesse est une signature.
  const politesse = lignes.findIndex((l) =>
    /^(?:bien )?(?:cordialement|sincèrement|respectueusement)|^(?:sincères |meilleures )?salutations|^bien à vous|^dans l['’]attente\b.{0,60}$/i.test(l.trim()),
  );
  const corps = politesse >= 0 ? lignes.slice(0, politesse) : lignes;
  while (corps.length && !corps[corps.length - 1].trim()) corps.pop();
  return corps.join("\n").trim();
}
