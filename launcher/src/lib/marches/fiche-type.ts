/**
 * La FICHE d'un marché : ce que l'assistant en dit d'avance, pour tous.
 *
 * Des types et trois libellés, rien d'autre : ce fichier monte dans la liste
 * des marchés et dans le dossier, côté navigateur. Les règles (la consigne, la
 * relecture, les garde-fous) sont dans `fiche.ts`, que seul le serveur charge.
 */

/** Ce que le CODE a lu de l'avis — jamais le modèle : c'est sur ces chiffres qu'on décide. */
export interface FaitsDuMarche {
  /** « 150 000 € estimés » ; vide quand l'avis ne l'écrit pas. */
  montant: string;
  /** « 48 mois » ; vide quand l'avis ne l'écrit pas. */
  duree: string;
  /** Le nombre de lots ; zéro pour un marché d'un seul tenant. */
  lots: number;
  /** « 60 % », puis « Prix, puis Valeur technique 40 % » ; vides quand l'avis n'écrit pas ses critères. */
  jugement: { valeur: string; precision: string };
  /** L'avis impose une visite du site. */
  visite: boolean;
}

/** Ce que l'ASSISTANT a écrit de l'avis, une fois pour toutes les entreprises. */
export interface FicheDeMarche {
  /** Ce qu'on achète, en quelques mots de tous les jours. */
  titre: string;
  /** Une phrase : qui achète ou fait faire quoi. Rien de plus — ni pourquoi, ni combien. */
  enClair: string;
  /** Le genre d'entreprise qui fait ce travail ; vide quand l'assistant ne l'a pas dit. */
  pourQui: string;
  faits: FaitsDuMarche;
}

/** La phrase « votre métier » tient en quatre cents caractères : la même borne à l'écran, à la route et en base. */
export const LONGUEUR_DU_METIER_AFFICHEE = 400;

export const AVIS_POUR_VOUS = ["oui", "peut-etre", "non"] as const;
export type AvisPourVous = (typeof AVIS_POUR_VOUS)[number];

/** L'avis de l'assistant sur UN marché pour UNE entreprise : est-ce son métier ? */
export interface Pertinence {
  avis: AvisPourVous;
  /** Pourquoi, en quelques mots ; vide quand l'assistant ne l'a pas dit. */
  raison: string;
}

/**
 * Les mots de l'écran. « Pas votre métier » plutôt que « Pas pour vous » : c'est
 * tout ce que l'assistant juge — ni le montant, ni la distance, ni les chances.
 */
export const LIBELLES_DE_L_AVIS: Record<AvisPourVous, string> = {
  oui: "Votre métier",
  "peut-etre": "À regarder",
  non: "Pas votre métier",
};

/**
 * L'ordre que l'avis donne à la liste : son métier d'abord, ce qui ne l'est
 * pas à la fin. Un marché pas encore jugé reste au milieu — ne rien savoir
 * n'est pas un « non ».
 */
export const rangDeLAvis = (pertinence: Pertinence | null | undefined): number => (pertinence?.avis === "oui" ? 0 : pertinence?.avis === "non" ? 2 : 1);

// « lot 3 », « lots n° 7 et 8 », « LOT N°02 », « lot 1 bis » — mais ni « 7 lots » (un compte), ni « Lot-et-Garonne »,
// ni « les lots 5.3 et 5.4 » d'un lotissement, ni « îlot 3 », ni « lot 2A ».
//
// ⚠️  Dans le doute, rien. Une suite qu'on ne sait pas lire — « lots 7 8 10 11 », « lots 1 à 6 » — ne donne pas « Lot 7 »
//     ni « Lot 1 » : une puce fausse est pire qu'une puce absente (relevé sur cent objets réels le 13/10/2026).
const NUMERO = String.raw`\d{1,3}(?:\s?bis)?`;
const LOTS_NOMMES = new RegExp(String.raw`(?<![\p{L}-])lots?\s*(?:n[°o]\s*)?(${NUMERO}(?:\s*(?:,\s*et|,|et|&|\/)\s*(?:n[°o]\s*)?${NUMERO}){0,7})(?![\d.,]*\d)(?![\p{L}])(?!\s*(?:(?:à|au|-|–|—|,|et|&|\/)\s*)?(?:n[°o]\s*)?\d)`, "giu");
const RELANCE = /(?<![\p{L}])(?:relance|reconsultation)/iu;

/**
 * Le ou les lots que l'OBJET de l'avis désigne, quand le marché ne porte que
 * sur eux : « Lot 3 », « Relance du lot 3 », « Relance des lots 7 et 8 ».
 * Vide sinon.
 *
 * ⚠️  Lu par le code, pas par le modèle. Relevé sur le vrai modèle le
 *     13/10/2026 : « Réhabilitation et extension de la SMAC … - relance du
 *     lot 3 » devenait « Réhabilitation et extension d'une salle de musique » —
 *     le projet entier, pour un avis qui n'en relance qu'un lot. La consigne
 *     lui interdit le mot « lot » (c'est du vocabulaire de procédure) ; cette
 *     puce le rétablit quand il dit ce qui s'achète.
 *
 * Un seul lot nommé, ou une relance : c'est le marché. Plusieurs lots nommés
 * sans relance (« Lot 1 : Bois - Lot 2 : Plâtre ») : c'est la liste des lots
 * du marché, que la puce « 2 lots » dit déjà.
 */
export function lotVise(objet: string): string {
  const numeros = new Map<string, number>();
  for (const trouve of objet.matchAll(LOTS_NOMMES)) {
    for (const brut of trouve[1].split(/\s*(?:,\s*et|,|et|&|\/)\s*/i)) {
      const n = /(\d{1,3})(\s?bis)?/i.exec(brut);
      if (n) numeros.set(`${Number(n[1])}${n[2] ? " bis" : ""}`, Number(n[1]));
    }
  }
  const relance = RELANCE.test(objet);
  if (numeros.size === 0 || (numeros.size > 1 && !relance) || numeros.size > 8) return "";
  const noms = [...numeros.entries()].sort((a, b) => a[1] - b[1]).map(([nom]) => nom);
  const liste = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
  if (relance) return noms.length === 1 ? `Relance du lot ${liste}` : `Relance des lots ${liste}`;
  return `Lot ${liste}`;
}

/** Les faits d'un marché en puces courtes, dans l'ordre où on les lit : combien, combien de temps, en combien de parts, jugé sur quoi. */
export function faitsEnPuces(faits: FaitsDuMarche): string[] {
  return [
    faits.montant,
    faits.duree,
    faits.lots > 0 ? `${faits.lots} lot${faits.lots > 1 ? "s" : ""}` : "",
    // « 60 % » seul ne dit pas de quoi : le premier mot de la précision le nomme (« Prix », « Valeur technique »).
    /^\d/.test(faits.jugement.valeur) && faits.jugement.precision ? `${faits.jugement.precision.split(",")[0]} ${faits.jugement.valeur}` : "",
    faits.visite ? "Visite obligatoire" : "",
  ].filter(Boolean);
}

