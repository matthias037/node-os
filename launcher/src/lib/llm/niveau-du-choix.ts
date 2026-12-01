import { AI_MODELS } from "@/types/conversation-types";
import { niveauDe, type NiveauIA } from "@/config/modeles-ia";

/**
 * Le niveau correspondant à ce que le client a choisi — ou à ce que le routeur
 * a décidé pour lui.
 *
 * ⚠️  On passe par le CATALOGUE COMMERCIAL, pas par le catalogue technique. Le
 *     client achète « Approfondi » à 2 crédits : ce qu'il a acheté est le niveau
 *     `fort`, pas un identifiant de modèle. Le régulateur sert ensuite le
 *     meilleur modèle réellement disponible à ce niveau — aujourd'hui
 *     `ministral-14b`, puisque la clé refuse `mistral-large` ; `mistral-large`
 *     de nouveau le jour où l'abonnement le permettra, sans changer une ligne.
 *
 * ⚠️  « Mistral Large » a été RETIRÉ du catalogue commercial le 04/09/2026 :
 *     il y était vendu alors que la clé le refuse en 403. Les anciens onglets
 *     peuvent encore l'envoyer — la route les refuse par 400, ce qui est le
 *     comportement voulu (jamais de repli sur le modèle le plus cher).
 *
 * ⚠️  Repli sur « moyen » pour un identifiant inconnu, jamais « fort ». Un onglet
 *     resté ouvert avec un ancien script ne doit pas obtenir le niveau le plus
 *     cher — c'est le défaut de facturation déjà corrigé une fois dans le chat.
 */
export function niveauDuChoix(id: string): NiveauIA {
  return AI_MODELS.find((m) => m.id === id)?.niveau ?? niveauDe(id);
}
