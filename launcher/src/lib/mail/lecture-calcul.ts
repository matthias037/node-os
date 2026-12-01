import { instantFrappe } from "@/lib/pointage/horloge";

/**
 * Ce qui décide qu'un message est « nouveau » (pas encore ouvert) — sans base
 * ni Frappe, donc éprouvable (`tests/mail-lecture.test.mts`).
 *
 * Demandé par le propriétaire le 20/10/2026 : « on ne voit pas quand un mail a
 * déjà été ouvert et est nouveau ». `lib/mail/lecture.ts` lit et écrit l'état ;
 * la règle est ici. Voir la migration 094.
 */

/** Au-delà, un message n'est plus jamais « nouveau » — et sa ligne se purge. */
export const HORIZON_NOUVEAU_JOURS = 365;

export interface ALire {
  recu: boolean;
  /** `Communication.creation` : l'heure MURALE du site (Europe/Paris). */
  entreLe: string | null;
  /** La boîte, côté Frappe (`email_account`). */
  boite: string;
}

/**
 * Ce message est-il nouveau pour cette personne ?
 *
 * - Un geste de sa part l'emporte : ouvert (`true`), ou remis en non lu
 *   (`false`).
 * - Sinon, il est nouveau s'il est REÇU, entré après la découverte de sa boîte
 *   par la personne, et depuis moins d'un an.
 *
 * ⚠️  Sans repère de découverte, il n'est PAS nouveau. C'est la règle de la
 *     pastille (`lib/mail/vus.ts`) : une boîte qu'on découvre ne s'affiche pas
 *     en 854 messages non lus.
 *
 * ⚠️  `entreLe` est une heure murale de Paris, le repère un instant :
 *     `instantFrappe` les met sur la même échelle. Comparés tels quels, les
 *     messages des deux dernières heures ne seraient jamais nouveaux en été.
 */
export function estNouveau(
  m: ALire,
  geste: boolean | undefined,
  decouverteLe: Date | undefined,
  maintenant: number = Date.now(),
): boolean {
  if (geste !== undefined) return !geste;
  if (!m.recu || !m.entreLe || !decouverteLe) return false;
  const entre = instantFrappe(m.entreLe);
  if (!Number.isFinite(entre)) return false;
  if (entre < maintenant - HORIZON_NOUVEAU_JOURS * 86_400_000) return false;
  return entre > decouverteLe.getTime();
}
