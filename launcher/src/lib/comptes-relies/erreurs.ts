/**
 * Les refus d'un fournisseur, rangés par ce qu'ils obligent à faire.
 *
 * Deux moments, deux classes : le point de JETON refuse de renouveler une
 * liaison (`RefusDeJeton`) ; l'API refuse un appel fait avec un jeton que nous
 * tenions pour bon (`ErreurDeFournisseur`). Microsoft et Google n'emploient ni
 * les mêmes codes ni les mêmes statuts : chacun traduit les siens dans ces
 * natures-ci, et tout ce qui est au-dessus — la garde des jetons, le miroir
 * d'agenda — ne connaît qu'elles.
 *
 * ⚠️  Aucun jeton, aucun message brut du fournisseur ne doit entrer dans ces
 *     erreurs : elles finissent dans des journaux.
 */

/**
 * Ce qu'un refus du point de jeton veut dire — et qui doit agir.
 *
 *   • `rompue`      la liaison de CETTE personne ne vaut plus rien (jeton
 *                   révoqué, expiré, mot de passe réinitialisé). Elle doit
 *                   relier de nouveau ;
 *   • `accord`      l'autorisation manque ou a été retirée ;
 *   • `application` c'est NOTRE inscription chez le fournisseur qui est refusée
 *                   — secret expiré, identifiant faux. Aucun client n'y peut
 *                   rien, et surtout aucune liaison ne doit être marquée
 *                   rompue pour autant ;
 *   • `passager`    le fournisseur est indisponible ou demande d'attendre.
 */
export type NatureDuRefus = "rompue" | "accord" | "application" | "passager";

export class RefusDeJeton extends Error {
  readonly nature: NatureDuRefus;
  /** Le code OAuth (`invalid_grant`…), ou « http_503 », « reseau ». */
  readonly code: string;
  /** Les numéros d'erreur du fournisseur, quand il en donne (AADSTS chez Microsoft). */
  readonly numeros: readonly number[];

  constructor(nature: NatureDuRefus, code: string, numeros: readonly number[] = []) {
    super(`Le fournisseur a refusé (${code}${numeros.length > 0 ? ` ${numeros.join(",")}` : ""}).`);
    this.name = "RefusDeJeton";
    this.nature = nature;
    this.code = code;
    this.numeros = numeros;
  }
}

export type NatureDErreur =
  /** Le jeton n'est pas (ou plus) accepté. */
  | "jeton"
  /** L'autorisation manque : accord retiré, ou jamais donné pour cela. */
  | "droit"
  /** Ce qu'on vise n'existe pas — ou plus. */
  | "absent"
  /** Le compte n'a pas de boîte : ni agenda, ni contacts (Microsoft). */
  | "boite"
  | "conflit"
  /** Le fournisseur demande d'attendre. */
  | "trop"
  | "panne"
  /** C'est chez NOUS : requête mal formée, ou service non activé pour notre application. */
  | "requete";

export class ErreurDeFournisseur extends Error {
  readonly nature: NatureDErreur;
  readonly statut: number;
  readonly code: string;
  readonly attendreS: number | null;

  constructor(nature: NatureDErreur, statut: number, code: string, attendreS: number | null = null) {
    super(`Le fournisseur a répondu ${statut}${code ? ` (${code})` : ""}.`);
    this.name = "ErreurDeFournisseur";
    this.nature = nature;
    this.statut = statut;
    this.code = code;
    this.attendreS = attendreS;
  }
}

/** Ce qu'un fournisseur rend à l'échange d'un code, ou à un renouvellement. */
export interface Jetons {
  acces: string;
  /** Absent d'une réponse = on garde celui qu'on a. */
  rafraichissement: string | null;
  dureeSecondes: number;
  /** Ce que le fournisseur a accordé, tel qu'il l'écrit. */
  portees: string[];
}

export interface IdentiteReliee {
  compte: string;
  nom: string | null;
  /** Identifiant immuable de la personne chez le fournisseur. */
  identifiant: string;
  /** Identifiant de l'annuaire de son entreprise — vide quand le fournisseur n'en a pas (Google). */
  annuaire: string;
}

/** Ce qu'il faut pour renouveler un jeton, quel que soit le fournisseur. */
export interface DemandeDeRenouvellement {
  clientId: string;
  clientSecret: string;
  annuaire: string;
  rafraichissement: string;
  portees: readonly string[];
}

export type Renouvellement = (o: DemandeDeRenouvellement) => Promise<Jetons>;
