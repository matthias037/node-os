import { horodatageFrappe } from "@/lib/pointage/horloge";

/**
 * Ce que la pastille des nouveaux messages CALCULE — sans base ni Frappe.
 *
 * `lib/mail/vus.ts` parle aux deux ; les trois règles qui décident sont ici,
 * donc éprouvables (`tests/mail-nouveautes.test.mts`).
 */

/** Au-delà, la pastille cesse de compter : « 99+ ». */
export const PLAFOND_PASTILLE = 99;

/**
 * Les filtres de la liste, restreints à ce qui est ARRIVÉ depuis un repère.
 *
 * ⚠️  LE PIÈGE EST LE FUSEAU, et il ne se voit pas : il décale la pastille
 *     d'une à deux heures. `Communication.creation` est une heure MURALE sans
 *     fuseau, écrite à l'heure du site (Europe/Paris) ; notre repère est un
 *     `timestamptz` que PostgreSQL rend en UTC. Comparés tels quels en été, les
 *     messages des deux dernières heures ne seraient JAMAIS comptés comme
 *     nouveaux — et personne ne verrait d'erreur, seulement une pastille
 *     paresseuse. D'où `horodatageFrappe`, qui traduit l'instant en heure
 *     murale du site.
 *
 * ⚠️  Et on repart des filtres de la LISTE (`filtresListe`), jamais d'une
 *     requête maison : la pastille doit compter exactement ce que la personne
 *     verra en ouvrant la boîte — donc sans la corbeille ni les indésirables.
 *     Un compteur qui annonce un message introuvable dans la liste est pire
 *     qu'un compteur absent.
 */
export function filtresDepuis(base: readonly unknown[], vuLe: Date): unknown[] {
  return [...base, ["creation", ">", horodatageFrappe(vuLe)]];
}

/** Le total de la pastille du logiciel : la somme de ses boîtes. */
export function cumul(boites: readonly { nouveaux: number }[]): number {
  return boites.reduce((n, b) => n + (b.nouveaux > 0 ? b.nouveaux : 0), 0);
}

/**
 * Le texte d'une pastille.
 *
 * Zéro ne s'écrit pas : une pastille « 0 » attire l'œil pour dire qu'il n'y a
 * rien. C'est l'appelant qui n'affiche alors aucune pastille — cette fonction
 * rend la chaîne vide, pour qu'un oubli ne produise pas « 0 ».
 */
export function texteDeLaPastille(nouveaux: number): string {
  if (!Number.isFinite(nouveaux) || nouveaux <= 0) return "";
  return nouveaux > PLAFOND_PASTILLE ? `${PLAFOND_PASTILLE}+` : String(Math.trunc(nouveaux));
}

/** « 3 nouveaux messages », pour l'avis en tête de liste et la bannière. */
export function phraseDesNouveaux(nouveaux: number): string {
  if (nouveaux <= 0) return "";
  return nouveaux === 1 ? "1 nouveau message" : `${nouveaux} nouveaux messages`;
}
