/**
 * Les droits de NØDE Discussions — le calcul de Discord, à l'identique.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE MODÈLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un droit est un bit. Les droits d'une personne dans un salon ne sont stockés
 * nulle part : ils sont RECALCULÉS depuis trois sources — le rôle « tout le
 * monde », les rôles qu'elle porte, et les exceptions posées sur le salon.
 * Changer un rôle change donc l'accès partout, immédiatement, sans rien migrer.
 *
 * L'algorithme suit la documentation publique de Discord (« Permissions ») :
 *
 *   1. base = « tout le monde » | chacun de ses rôles
 *   2. si la base contient ADMINISTRATEUR → tous les droits, exceptions ignorées
 *   3. exception « tout le monde » : on retire ses refus, puis on ajoute ses
 *      autorisations
 *   4. exceptions des rôles portés : refus cumulés retirés, puis autorisations
 *      cumulées ajoutées
 *   5. exception propre à la personne : refus retirés, puis autorisations
 *      ajoutées
 *
 * ⚠️  L'ORDRE N'EST PAS UN DÉTAIL. « Refuser VOIR_SALON à tout le monde,
 *     l'autoriser au rôle Direction » ferme un salon à tous sauf la Direction
 *     PARCE QUE l'étape 4 passe après l'étape 3. Les inverser rouvrirait le
 *     salon à tout le monde, sans erreur et sans que rien ne le montre.
 *
 * ── Trois règles propres à NØDE OS ──────────────────────────────────────────
 *
 * • Le propriétaire est le DIRIGEANT, et une entreprise peut en compter
 *   plusieurs. Comme le propriétaire d'un serveur Discord, il a tous les
 *   droits : aucun salon ne lui est fermé. L'écran le dit — un salon
 *   « restreint » n'est pas « privé » vis-à-vis de lui.
 *
 * • Sans VOIR_SALON, tous les droits du salon tombent. Discord l'applique aussi
 *   (« permissions implicites ») : pouvoir écrire dans un salon qu'on ne voit
 *   pas n'a pas de sens, et c'est la porte d'une fuite par l'API.
 *
 * • Une exception de salon ne touche que des droits DE SALON. ADMINISTRATEUR et
 *   GERER_ROLES sont des droits d'entreprise : les accorder dans un salon
 *   ouvrirait une élévation de privilèges à qui ne gère que ce salon.
 *
 * ⚠️  Module PUR : ni base, ni `server-only`. Il est importé par le serveur,
 *     par l'écran (pour griser un bouton), et par les tests, qui rejouent les
 *     cas de la documentation de Discord.
 */

export const PERMISSIONS = {
  ADMINISTRATEUR: 1 << 0,
  VOIR_SALON: 1 << 1,
  ENVOYER_MESSAGES: 1 << 2,
  GERER_MESSAGES: 1 << 3,
  GERER_SALONS: 1 << 4,
  GERER_ROLES: 1 << 5,
} as const;

export type NomPermission = keyof typeof PERMISSIONS;

/** Tous les droits connus. Un bit hors de ce masque est ignoré, partout. */
export const TOUS_LES_DROITS: number = Object.values(PERMISSIONS).reduce(
  (acc, bit) => acc | bit,
  0,
);

/** Les seuls droits qu'une exception de salon peut autoriser ou refuser. */
export const DROITS_DE_SALON: number =
  PERMISSIONS.VOIR_SALON |
  PERMISSIONS.ENVOYER_MESSAGES |
  PERMISSIONS.GERER_MESSAGES |
  PERMISSIONS.GERER_SALONS;

/** Ce que porte le rôle « tout le monde » à la création d'un espace. */
export const DROITS_PAR_DEFAUT: number = PERMISSIONS.VOIR_SALON | PERMISSIONS.ENVOYER_MESSAGES;

/** L'ordre d'affichage : du plus courant au plus puissant. */
export const ORDRE_DES_DROITS: NomPermission[] = [
  "VOIR_SALON",
  "ENVOYER_MESSAGES",
  "GERER_MESSAGES",
  "GERER_SALONS",
  "GERER_ROLES",
  "ADMINISTRATEUR",
];

export const LIBELLES_DES_DROITS: Record<NomPermission, { titre: string; detail: string }> = {
  VOIR_SALON: {
    titre: "Voir le salon",
    detail: "Le trouver dans la liste et lire ses messages.",
  },
  ENVOYER_MESSAGES: {
    titre: "Écrire",
    detail: "Publier des messages dans le salon.",
  },
  GERER_MESSAGES: {
    titre: "Gérer les messages",
    detail: "Supprimer les messages des autres.",
  },
  GERER_SALONS: {
    titre: "Gérer les salons",
    detail: "Créer, renommer, archiver, et régler qui voit quoi.",
  },
  GERER_ROLES: {
    titre: "Gérer les rôles",
    detail: "Créer des rôles et les attribuer, jamais au-delà de ses propres droits.",
  },
  ADMINISTRATEUR: {
    titre: "Administrateur",
    detail: "Tous les droits, dans tous les salons, sans exception.",
  },
};

export interface Exception {
  autorise: number;
  refuse: number;
}

export interface ContexteDroits {
  /** Le Dirigeant. Tous les droits, comme le propriétaire d'un serveur. */
  estProprietaire: boolean;
  /** Les droits du rôle « tout le monde ». */
  toutLeMonde: number;
  /** Les droits de chacun des autres rôles que la personne porte. */
  roles: number[];
}

export interface ExceptionsDuSalon {
  toutLeMonde?: Exception | null;
  /** Les exceptions des rôles QUE LA PERSONNE PORTE — pas celles des autres. */
  roles?: Exception[];
  membre?: Exception | null;
}

/** Les droits d'une personne dans l'entreprise, avant tout salon. */
export function droitsDeBase(contexte: ContexteDroits): number {
  if (contexte.estProprietaire) return TOUS_LES_DROITS;

  let droits = contexte.toutLeMonde;
  for (const role of contexte.roles) droits |= role;

  if (droits & PERMISSIONS.ADMINISTRATEUR) return TOUS_LES_DROITS;
  return droits & TOUS_LES_DROITS;
}

/** Les droits d'une personne dans un salon, exceptions comprises. */
export function droitsDansSalon(
  contexte: ContexteDroits,
  exceptions: ExceptionsDuSalon = {},
): number {
  const base = droitsDeBase(contexte);
  // Couvre aussi le propriétaire : `TOUS_LES_DROITS` contient ADMINISTRATEUR.
  if (base & PERMISSIONS.ADMINISTRATEUR) return TOUS_LES_DROITS;

  let droits = base;

  // 3. « tout le monde »
  if (exceptions.toutLeMonde) {
    droits &= ~(exceptions.toutLeMonde.refuse & DROITS_DE_SALON);
    droits |= exceptions.toutLeMonde.autorise & DROITS_DE_SALON;
  }

  // 4. Les rôles portés, cumulés : un rôle qui autorise l'emporte sur un autre
  //    qui refuse, parce que les autorisations sont appliquées après les refus.
  let autorise = 0;
  let refuse = 0;
  for (const exception of exceptions.roles ?? []) {
    autorise |= exception.autorise;
    refuse |= exception.refuse;
  }
  droits &= ~(refuse & DROITS_DE_SALON);
  droits |= autorise & DROITS_DE_SALON;

  // 5. La personne elle-même, en dernier : elle a le dernier mot.
  if (exceptions.membre) {
    droits &= ~(exceptions.membre.refuse & DROITS_DE_SALON);
    droits |= exceptions.membre.autorise & DROITS_DE_SALON;
  }

  if (!(droits & PERMISSIONS.VOIR_SALON)) return 0;
  return droits & TOUS_LES_DROITS;
}

export function possede(droits: number, permission: number): boolean {
  return (droits & permission) === permission;
}

/**
 * Peut-on accorder — ou retirer — ces droits ?
 *
 * ⚠️  Jamais au-delà des siens. Sans cette règle, quiconque peut gérer les
 *     rôles se donnerait ADMINISTRATEUR en deux clics. Discord l'impose par la
 *     hiérarchie des rôles ; ici, par les bits eux-mêmes.
 */
export function accordable(droitsDeLActeur: number, demandes: number): boolean {
  if (droitsDeLActeur & PERMISSIONS.ADMINISTRATEUR) return true;
  return (demandes & ~droitsDeLActeur & TOUS_LES_DROITS) === 0;
}

/** Un entier de droits valide, ramené aux bits connus — ou `null`. */
export function normaliserDroits(valeur: unknown): number | null {
  if (typeof valeur !== "number" || !Number.isInteger(valeur) || valeur < 0) return null;
  return valeur & TOUS_LES_DROITS;
}
