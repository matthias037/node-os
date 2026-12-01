/**
 * Les dossiers de la messagerie — ce qui se décide sans base ni réseau.
 *
 * Un dossier a un NOM (qu'on peut changer) et une ÉTIQUETTE (fixée à sa
 * création) : c'est l'étiquette que portent ses messages chez Frappe, dans
 * `_user_tags`, comme les onglets de la réception (`tri-regles.ts`). Renommer
 * ne touche donc aucun message.
 */

/** Le début de toute étiquette de dossier. Distinct de `nodeos-tri-` (les onglets). */
export const PREFIXE_DOSSIER = "nodeos-dossier-";

/** Le motif `LIKE` qui attrape n'importe quel dossier : la réception les exclut tous. */
export const MOTIF_TOUT_DOSSIER = `%${PREFIXE_DOSSIER}%`;

const ETIQUETTE = /^nodeos-dossier-[a-z0-9]{8}$/;

export const NOM_MAX = 60;

/** L'étiquette d'un nouveau dossier, tirée de son identifiant (uuid). */
export function etiquetteDepuisId(id: string): string {
  const court = id.replace(/[^a-f0-9]/gi, "").toLowerCase().slice(0, 8);
  if (court.length !== 8) throw new Error("Identifiant de dossier illisible.");
  return `${PREFIXE_DOSSIER}${court}`;
}

export function estEtiquetteDeDossier(v: unknown): v is string {
  return typeof v === "string" && ETIQUETTE.test(v);
}

/**
 * Les étiquettes de dossier posées sur un message, lues dans `_user_tags`
 * (« ,a,b,c »). Plusieurs sont possibles (deux personnes qui rangent en même
 * temps) : on les rend toutes, pour que ranger ailleurs les retire toutes.
 */
export function dossiersPoses(userTags: string | null | undefined): string[] {
  return (userTags ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(estEtiquetteDeDossier);
}

/** Le nom d'un dossier, nettoyé — ou la raison de son refus. */
export function nomDeDossier(saisie: unknown): { nom: string } | { erreur: string } {
  const nom = (typeof saisie === "string" ? saisie : "").replace(/\s+/g, " ").trim();
  if (!nom) return { erreur: "Donnez un nom au dossier." };
  if (nom.length > NOM_MAX) return { erreur: `Un nom de dossier tient en ${NOM_MAX} caractères.` };
  // Une virgule casserait la lecture de `_user_tags` si le nom y passait un
  // jour ; elle n'y passe pas (seule l'étiquette y va), mais le nom s'affiche
  // dans des listes séparées par des virgules — on la refuse, simplement.
  if (nom.includes(",")) return { erreur: "Le nom d'un dossier ne peut pas contenir de virgule." };
  return { nom };
}

/** Ordre d'affichage : par nom, sans tenir compte des accents ni de la casse. */
export function trierDossiers<D extends { nom: string }>(dossiers: readonly D[]): D[] {
  return [...dossiers].sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
}
