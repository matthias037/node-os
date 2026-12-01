import { PERMISSIONS } from "@/lib/discussions/permissions";

/**
 * Les personnes d'une discussion — traduites en exceptions de salon.
 *
 * « Choisir les personnes dedans » (Matthias, 23/10/2026). Plutôt qu'une
 * seconde règle d'accès à côté de celle des salons, on l'EXPRIME avec elle :
 *
 *   • « tout le monde » ne voit pas la discussion (refus de VOIR et ÉCRIRE) ;
 *   • chaque participant la voit et y écrit (autorisation sur sa personne) ;
 *   • celui qui l'a ouverte peut aussi la régler (GÉRER) — nom, projet,
 *     personnes, archive — dans CETTE discussion seulement.
 *
 * Le moteur de droits (`permissions.ts`) reste ainsi la seule porte : la liste
 * des salons, la lecture, l'envoi et la passerelle en direct appliquent déjà
 * ces exceptions.
 *
 * ⚠️  Le Dirigeant voit TOUT, toujours (il est le « propriétaire » au sens de
 *     Discord). L'écran le dit : une discussion à quelques personnes n'est pas
 *     une conversation privée pour lui.
 *
 * Aucune liste de personnes = toute l'équipe : personne n'est refusé, et seul
 * le créateur reçoit le droit de régler.
 *
 * ⚠️  Module PUR : ni base, ni `server-only`.
 */

/** Ce qu'un participant reçoit : voir et écrire. */
export const DROITS_PARTICIPANT = PERMISSIONS.VOIR_SALON | PERMISSIONS.ENVOYER_MESSAGES;

/** Ce que le créateur reçoit en plus, dans sa discussion : la régler. */
export const DROITS_CREATEUR = DROITS_PARTICIPANT | PERMISSIONS.GERER_SALONS;

export const LONGUEUR_TITRE_MAX = 80;
export const PARTICIPANTS_MAX = 100;

export interface ExceptionCalculee {
  roleId: string | null;
  userId: string | null;
  autorise: number;
  refuse: number;
}

/** Un titre libre : espaces resserrés, 1 à 80 caractères, ou `null`. */
export function normaliserTitre(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const titre = valeur.replace(/\s+/g, " ").trim();
  return titre.length >= 1 && titre.length <= LONGUEUR_TITRE_MAX ? titre : null;
}

/**
 * La liste des participants envoyée par l'écran : `null` (toute l'équipe) ou
 * des identifiants, sans doublon. `undefined` : rien de demandé.
 */
export function lireParticipants(valeur: unknown, estUuid: (v: unknown) => v is string): string[] | null | undefined {
  if (valeur === undefined) return undefined;
  if (valeur === null) return null;
  if (!Array.isArray(valeur) || valeur.length > PARTICIPANTS_MAX || !valeur.every(estUuid)) {
    throw new TypeError("participants_invalides");
  }
  return [...new Set(valeur)];
}

/**
 * Les exceptions qui font d'un salon la discussion de ces personnes.
 *
 * ⚠️  Le créateur est TOUJOURS dedans : ouvrir une discussion dont on serait
 *     exclu la ferait disparaître de son propre écran à l'instant même.
 */
export function exceptionsDeParticipants(o: {
  toutLeMonde: string;
  participants: readonly string[] | null;
  createur: string | null;
}): ExceptionCalculee[] {
  const exceptions: ExceptionCalculee[] = [];
  if (o.participants !== null) {
    exceptions.push({ roleId: o.toutLeMonde, userId: null, autorise: 0, refuse: DROITS_PARTICIPANT });
    const personnes = new Set(o.participants);
    if (o.createur) personnes.add(o.createur);
    for (const userId of personnes) {
      exceptions.push({ roleId: null, userId, autorise: userId === o.createur ? DROITS_CREATEUR : DROITS_PARTICIPANT, refuse: 0 });
    }
  } else if (o.createur) {
    exceptions.push({ roleId: null, userId: o.createur, autorise: DROITS_CREATEUR, refuse: 0 });
  }
  return exceptions;
}

/**
 * Les participants d'un salon, lus dans ses exceptions : `null` si toute
 * l'équipe le voit, sinon les personnes qui y sont autorisées à voir.
 */
export function participantsDe(
  exceptions: ReadonlyArray<{ role_id: string | null; user_id: string | null; autorise: number; refuse: number }>,
  toutLeMonde: string | undefined,
): string[] | null {
  const ferme = exceptions.some((e) => e.role_id !== null && e.role_id === toutLeMonde && (e.refuse & PERMISSIONS.VOIR_SALON) !== 0);
  if (!ferme) return null;
  return exceptions
    .filter((e) => e.user_id !== null && (e.autorise & PERMISSIONS.VOIR_SALON) !== 0)
    .map((e) => e.user_id as string);
}
