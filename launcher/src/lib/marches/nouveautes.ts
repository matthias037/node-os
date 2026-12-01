import type { Annonce } from "@/lib/marches/annonce";
import type { MotifDeSuite, Suivi } from "@/lib/marches/suivis";

/**
 * Ce qui est NOUVEAU pour une personne dans les marchés publics — la pastille
 * du menu du CRM.
 *
 * Demandé par le propriétaire le 12/10/2026 : être prévenu des nouveaux marchés
 * sans avoir à « venir voir ». Son choix : une pastille dans le CRM, pas
 * d'e-mail.
 *
 * ── Ce qu'elle compte ───────────────────────────────────────────────────────
 *
 *   • les marchés ouverts de SON métier qu'elle n'avait pas sous les yeux à sa
 *     dernière visite — et que l'équipe n'a ni suivis ni écartés depuis ;
 *   • les marchés SUIVIS qui ont bougé depuis cette visite : avis rectifié,
 *     annulé, résultat publié.
 *
 * ── Pourquoi des numéros, et pas une date ───────────────────────────────────
 *
 * Le BOAMP ne dit qu'un JOUR de parution. « Paru depuis ma visite de ce matin »
 * ne se lit pas dans une date : on se souvient donc des numéros vus, et tout
 * numéro qui n'en est pas est nouveau.
 *
 * ⚠️  Qui n'est jamais venu n'a rien vu : tout est nouveau pour lui. C'est
 *     vrai, et cela se remet à zéro dès sa première visite. Des marchés suivis,
 *     en revanche, on ne lui raconte pas toute l'histoire : seulement ce qui a
 *     bougé depuis deux semaines (`JOURS_POUR_UN_NOUVEAU_VENU`).
 *
 * ⚠️  PUR : partagé par les routes et les essais.
 */

/** Ce que l'équipe a décidé d'une annonce — ou d'une version précédente du même avis, qu'elle remplace. */
export function decisionDe(annonce: Pick<Annonce, "id" | "evolution">, suivis: ReadonlyMap<string, Suivi>): Suivi | null {
  return suivis.get(annonce.id) ?? (annonce.evolution?.remplace ?? []).map((id) => suivis.get(id)).find((s) => s !== undefined) ?? null;
}

/** Les numéros des annonces que la personne n'a jamais eues sous les yeux et dont l'équipe n'a rien décidé. */
export function nouveauxPour(annonces: readonly Pick<Annonce, "id" | "evolution">[], vues: ReadonlySet<string>, suivis: ReadonlyMap<string, Suivi>): string[] {
  return annonces
    // Un avis republié n'est pas nouveau si l'on avait vu la version qu'il remplace.
    .filter((a) => !vues.has(a.id) && !(a.evolution?.remplace ?? []).some((id) => vues.has(id)) && decisionDe(a, suivis) === null)
    .map((a) => a.id);
}

export interface Bouge {
  annonce: string;
  affaire: string | null;
  motif: MotifDeSuite;
  /** Quand la veille l'a vu bouger (ISO). */
  le: string;
}

/** Ce qu'on montre à qui n'est jamais venu : ce qui a bougé depuis quatorze jours, pas tout ce qui a bougé un jour. */
export const JOURS_POUR_UN_NOUVEAU_VENU = 14;

/** Les marchés suivis qui ont bougé depuis la dernière visite de la personne, les plus récents d'abord. */
export function bougesDepuis(suivis: ReadonlyMap<string, Suivi>, vuLe: string | null, maintenant: Date): Bouge[] {
  const depuis = vuLe ?? new Date(maintenant.getTime() - JOURS_POUR_UN_NOUVEAU_VENU * 86_400_000).toISOString();
  return [...suivis.entries()]
    .filter(([, s]) => s.etat === "suivie" && s.bouge && s.bouge.le > depuis)
    .map(([annonce, s]) => ({ annonce, affaire: s.affaire, motif: s.bouge!.motif, le: s.bouge!.le }))
    .sort((a, b) => (a.le < b.le ? 1 : a.le > b.le ? -1 : 0));
}

/** Tous les numéros qu'une liste montre : ceux des annonces, et ceux des versions qu'elles remplacent. */
export const numerosMontres = (annonces: readonly Pick<Annonce, "id" | "evolution">[]): string[] => annonces.flatMap((a) => [a.id, ...(a.evolution?.remplace ?? [])]);
