/**
 * Ce qu'on accepte d'écrire dans NØDE Discussions.
 *
 * Module PUR, testé sans base. Chaque fonction rend la valeur normalisée, ou
 * `null` quand la saisie est irrecevable — c'est l'appelant qui choisit le
 * message d'erreur.
 */

export const LONGUEUR_MESSAGE_MAX = 4000;
export const LONGUEUR_NOM_MAX = 40;
export const LONGUEUR_SUJET_MAX = 300;

/** Le texte d'un message : fins de ligne unifiées, bords nettoyés. */
export function normaliserContenu(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const texte = valeur.replace(/\r\n?/g, "\n").trim();
  if (!texte || texte.length > LONGUEUR_MESSAGE_MAX) return null;
  return texte;
}

/**
 * Retire les accents, sans perdre les lettres liées du français.
 *
 * `œ` et `æ` ne se décomposent pas en NFD : sans leur remplacement explicite,
 * « cœur » deviendrait « cur ». La plage `\u0300-\u036f` est écrite en
 * échappements — des diacritiques littéraux dans une expression régulière sont
 * invisibles à la relecture et disparaissent au premier copier-coller.
 */
function sansAccents(texte: string): string {
  return texte
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "AE")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Un nom de salon, à la manière de Discord : minuscules, chiffres, tirets.
 *
 * « Équipe Ventes » devient `equipe-ventes`. La base porte la même règle en
 * contrainte : un nom qui passerait ici sans la respecter serait refusé là.
 */
export function normaliserNomSalon(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const nom = sansAccents(valeur)
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+/, "")
    .slice(0, LONGUEUR_NOM_MAX)
    .replace(/-+$/, "");
  return /^[a-z0-9][a-z0-9_-]{0,39}$/.test(nom) ? nom : null;
}

/**
 * Un nom de rôle, libre — sauf « Tout le monde », qui est réservé.
 *
 * Laisser créer un second « Tout le monde » ferait croire qu'on règle le rôle
 * de toute l'équipe en réglant un rôle ordinaire.
 */
export function normaliserNomRole(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const nom = valeur.replace(/\s+/g, " ").trim();
  if (!nom || nom.length > LONGUEUR_NOM_MAX) return null;
  if (sansAccents(nom).toLowerCase() === "tout le monde") return null;
  return nom;
}

export function estCouleur(valeur: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(valeur);
}
