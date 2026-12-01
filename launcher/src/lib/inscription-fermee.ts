/**
 * L'inscription en ligne est FERMÉE (25/11/2026).
 *
 * NØDE OS ne se vend plus en abonnement : il s'installe chez le client, après
 * une démonstration. Plus personne ne crée d'espace depuis le site — ce qui
 * ferme aussi la porte par laquelle un inconnu obtenait, sans payer, un compte
 * d'administrateur sur un site Frappe (incident du 24/11/2026).
 *
 * ⚠️  Fermé PAR DÉFAUT : il faut poser `NODE_OS_INSCRIPTION_OUVERTE=1` pour
 *     rouvrir, jamais l'inverse. Une variable oubliée doit laisser la porte
 *     close. Les invitations (rejoindre un espace existant) ne passent pas par
 *     ici : les espaces déjà créés continuent de vivre.
 */
export function inscriptionFermee(): boolean {
  return process.env.NODE_OS_INSCRIPTION_OUVERTE !== "1";
}

/** La réponse des routes d'inscription quand la porte est close. */
export const REPONSE_INSCRIPTION_FERMEE = {
  error: "inscription_fermee",
  message:
    "L'inscription en ligne est fermée : NØDE OS s'installe désormais chez vous, après une démonstration. Réservez-la sur /demo.",
} as const;
