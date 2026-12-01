import type { ImputationRecherche } from "@/lib/web/recherche-mistral";

/**
 * La BRIDE du secours payant de la recherche web — Brave Search en direct, ou
 * à défaut le connecteur de Mistral : la même pour les deux, tenue ici, le seul
 * endroit par où passe la dépense.
 *
 * Demandé par le propriétaire le 16/10/2026 : « limite à une la recherche web,
 * car 4 avec Mistral = 10 centimes, donc ça va chiffrer vite ». Un assistant
 * enchaîne volontiers trois ou quatre recherches pour une même question : quand
 * les moteurs gratuits refusent, chacune partait chez le fournisseur payant.
 * D'où deux bornes :
 *
 *   • UNE recherche payante par personne toutes les cinq minutes : c'est « une
 *     par demande », une demande de l'assistant tenant dans ce temps-là ;
 *   • un plafond par entreprise et par jour (`RECHERCHE_MISTRAL_PAR_JOUR`,
 *     10 par défaut), pour qu'aucune boucle ni aucun usage acharné ne fasse une
 *     facture. Le nom du réglage est resté celui du premier secours : il est
 *     posé sur le serveur, et le renommer le ferait oublier en silence.
 *
 * Au-delà, le secours ne part pas : l'appelant dit « le moteur ne répond pas »,
 * comme avant le 15/10. La mémoire est celle du processus — un redémarrage
 * remet les compteurs à zéro, ce qui ne coûte au pire qu'une recherche.
 */

/** Une demande de l'assistant tient dans ce délai : au-delà, c'est une autre question. */
export const INTERVALLE_PAR_PERSONNE_MS = 5 * 60_000;

const plafondDuJour = (): number => {
  const v = Number(process.env.RECHERCHE_MISTRAL_PAR_JOUR);
  return Number.isInteger(v) && v >= 0 ? v : 10;
};

const derniereParPersonne = new Map<string, number>();
const parEntreprise = new Map<string, { jour: string; n: number }>();

/**
 * La recherche payante est-elle permise maintenant — et si oui, elle est
 * RÉSERVÉE avant l'appel : deux recherches lancées ensemble par la même boucle
 * ne passent pas toutes les deux.
 */
export function reserverRecherche(imputation: ImputationRecherche, maintenant: number): boolean {
  const personne = `${imputation.tenantId}:${imputation.userId ?? "-"}`;
  const derniere = derniereParPersonne.get(personne);
  if (derniere !== undefined && maintenant - derniere < INTERVALLE_PAR_PERSONNE_MS) return false;

  const jour = new Date(maintenant).toISOString().slice(0, 10);
  const compte = parEntreprise.get(imputation.tenantId);
  const n = compte && compte.jour === jour ? compte.n : 0;
  if (n >= plafondDuJour()) return false;

  derniereParPersonne.set(personne, maintenant);
  parEntreprise.set(imputation.tenantId, { jour, n: n + 1 });
  // La mémoire reste petite : une entrée vieille de plus d'un intervalle ne bride plus rien.
  if (derniereParPersonne.size > 1000) {
    for (const [cle, le] of derniereParPersonne) if (maintenant - le >= INTERVALLE_PAR_PERSONNE_MS) derniereParPersonne.delete(cle);
  }
  return true;
}
