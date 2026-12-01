import { lireMaPortee, type MaPortee } from "@/lib/crm/commercial";

/**
 * Ce que la personne connectée voit du CRM, demandé au serveur UNE fois par
 * chargement de page (`/api/crm/portee`).
 *
 * Le formulaire, la liste et l'écriture d'une piste posent la même question :
 * ils attendent la même réponse.
 *
 * ⚠️  `null` veut dire « on ne sait pas », jamais « personne à désigner ».
 *     L'écriture d'une piste s'y arrête (`lib/erp/api.ts`) ; les écrans, eux,
 *     s'affichent comme avant. Un échec n'est pas gardé pour la page : la
 *     prochaine demande reposera la question.
 */

/** Le temps laissé au serveur : au-delà, un clic sur « Enregistrer » ne doit pas rester sans réponse. */
const DELAI_MS = 6_000;

let demande: Promise<MaPortee | null> | null = null;

export function maPortee(): Promise<MaPortee | null> {
  if (!demande) {
    const enCours: Promise<MaPortee | null> = fetch("/api/crm/portee", {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_MS),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(lireMaPortee)
      .catch(() => null);
    demande = enCours;
    void enCours.then((lue) => {
      if (!lue && demande === enCours) demande = null;
    });
  }
  return demande;
}

/** Pour les essais : repartir d'une page neuve. */
export function oublierMaPortee(): void {
  demande = null;
}
