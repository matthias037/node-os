import { joursRestants, type Annonce } from "@/lib/marches/annonce";
import type { ProfilMarches } from "@/lib/marches/profil";
import { nomDuDepartement } from "@/lib/marches/referentiel";

/**
 * Le tri des annonces d'après le profil de l'entreprise — et ce qu'on en dit.
 *
 * ── La règle, en une phrase ─────────────────────────────────────────────────
 *
 * Passe devant l'annonce qui parle le plus de VOS métiers et le moins des
 * autres ; puis celle de VOTRE département ; puis celle qui laisse le temps de
 * répondre.
 *
 * ── Pourquoi « le moins des autres » ────────────────────────────────────────
 *
 * Une réfection d'hôtel de ville en douze lots cite la menuiserie parmi onze
 * autres métiers ; « remplacement des menuiseries de l'école » ne cite qu'elle.
 * Les deux « correspondent ». Pour un menuisier, la seconde est SON marché, la
 * première est un lot à aller chercher. Compter les métiers reconnus ne suffit
 * donc pas : on regarde aussi la part qu'ils prennent dans l'annonce.
 *
 * ── Ce que la note n'est pas ────────────────────────────────────────────────
 *
 * Ni une probabilité de gagner, ni un avis sur le marché. C'est un ordre de
 * lecture, et chaque annonce dit POURQUOI elle est là (`raisons`) : un tri
 * qu'on ne peut pas s'expliquer, on cesse de le croire.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

export interface AnnonceNotee extends Annonce {
  /** De 0 à 100 : l'ordre de lecture, pas une promesse. */
  note: number;
  /** Les métiers du profil que l'annonce cite, dans l'ordre où elle les cite. */
  metiersReconnus: string[];
  /** Ses départements qui sont dans la zone du profil — nommés. */
  lieux: string[];
  /** Jours calendaires avant la date limite ; `null` sans date. */
  joursRestants: number | null;
}

/** En dessous, on n'a plus le temps de monter un dossier : l'annonce reste, mais derrière. */
export const DELAI_COURT = 5;

export function noter(annonce: Annonce, profil: ProfilMarches, maintenant: Date): AnnonceNotee {
  const miens = new Set(profil.descripteurs);
  const reconnus = annonce.descripteurs.filter((d) => miens.has(d.code));
  const zone = new Set(profil.departements);
  const lieux = annonce.departements.filter((d) => zone.size === 0 || zone.has(d));
  const jours = joursRestants(annonce.jourLimite, maintenant);

  // Combien de mes métiers elle cite : le premier compte le plus, les suivants de moins en moins.
  const ampleur = reconnus.length === 0 ? 0 : 1 - 1 / (1 + reconnus.length);
  // La part de mes métiers dans tout ce qu'elle cite.
  const part = annonce.descripteurs.length === 0 ? 0 : reconnus.length / annonce.descripteurs.length;
  // Le temps de répondre : nul si c'est passé, plein à partir de trois semaines.
  const temps = jours === null ? 0.5 : jours < 0 ? 0 : jours < DELAI_COURT ? 0.25 : Math.min(1, jours / 21);
  // Chez soi d'abord : un artisan répond plus volontiers à dix kilomètres qu'à cent.
  const proximite = profil.siege && annonce.departements.includes(profil.siege) ? 1 : lieux.length > 0 ? 0.4 : 0;

  const note = Math.round(100 * (0.45 * part + 0.3 * ampleur + 0.15 * proximite + 0.1 * temps));
  return {
    ...annonce,
    note,
    metiersReconnus: reconnus.map((d) => d.libelle),
    lieux: lieux.map(nomDuDepartement),
    joursRestants: jours,
  };
}

export type OrdreDeTri = "pertinence" | "echeance" | "parution";

/**
 * L'ordre d'affichage. Toujours TOTAL : deux annonces de même note se
 * départagent par l'échéance, puis par l'identifiant — sans quoi la liste
 * changerait d'ordre d'un rechargement à l'autre.
 */
export function trier(annonces: readonly AnnonceNotee[], ordre: OrdreDeTri = "pertinence"): AnnonceNotee[] {
  const echeance = (a: AnnonceNotee) => (a.joursRestants === null ? Number.MAX_SAFE_INTEGER : a.joursRestants);
  const parId = (a: AnnonceNotee, b: AnnonceNotee) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const comparer: Record<OrdreDeTri, (a: AnnonceNotee, b: AnnonceNotee) => number> = {
    pertinence: (a, b) => b.note - a.note || echeance(a) - echeance(b) || parId(a, b),
    echeance: (a, b) => echeance(a) - echeance(b) || b.note - a.note || parId(a, b),
    parution: (a, b) => (a.parution < b.parution ? 1 : a.parution > b.parution ? -1 : 0) || b.note - a.note || parId(a, b),
  };
  return [...annonces].sort(comparer[ordre]);
}

/** Ce que l'en-tête de l'écran annonce : combien, et combien ferment bientôt. */
export function resumer(annonces: readonly AnnonceNotee[]): { total: number; cetteSemaine: number } {
  return {
    total: annonces.length,
    cetteSemaine: annonces.filter((a) => a.joursRestants !== null && a.joursRestants >= 0 && a.joursRestants <= 7).length,
  };
}
