/**
 * Ce que la veille des marchés publics dit HORS de l'écran des marchés : la
 * pastille du menu du CRM, et la marque posée sur la fiche d'une affaire.
 *
 * ⚠️  CE MODULE N'IMPORTE RIEN, et c'est voulu. Le menu est monté sur TOUTES les
 *     pages du CRM, la fiche sur toutes les fiches : y faire entrer
 *     `affichage.ts` y ferait entrer le référentiel du BOAMP (trente kilo-octets
 *     de métiers et de départements) pour afficher un nombre. Un essai suit les
 *     imports du menu et de la fiche, de proche en proche, et le refuse.
 *
 * ⚠️  PUR.
 */

/** Pourquoi un marché suivi a bougé, en trois mots. Les clés sont celles de `MotifDeSuite`. */
export const MOTIFS_EN_CLAIR = {
  rectifie: "avis rectifié",
  annule: "avis annulé",
  resultat: "résultat publié",
  // Un avis de la même consultation paru après la date limite : rouverte, ou relancée autrement — on ne tranche pas.
  relance: "nouvel avis paru",
} as const;

export type MotifAffiche = keyof typeof MOTIFS_EN_CLAIR;

export const estUnMotif = (v: unknown): v is MotifAffiche => typeof v === "string" && Object.hasOwn(MOTIFS_EN_CLAIR, v);

// La veille note un INSTANT : le jour se lit à Paris, là où l'on travaille.
const JOUR_A_PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" });

/** Sur la fiche d'une affaire : ce qui est arrivé à son avis, et quand la veille l'a vu. « Avis rectifié · vu le 12 oct. » */
export function bougeEnClair(bouge: { le: unknown; motif: unknown } | null | undefined): string {
  if (!bouge || !estUnMotif(bouge.motif)) return "";
  const mots = MOTIFS_EN_CLAIR[bouge.motif];
  const instant = typeof bouge.le === "string" ? Date.parse(bouge.le) : Number.NaN;
  return `${mots.charAt(0).toUpperCase()}${mots.slice(1)}${Number.isNaN(instant) ? "" : ` · vu le ${JOUR_A_PARIS.format(new Date(instant))}`}`;
}

/**
 * La pastille du menu : le nombre à montrer, et la phrase qui le dit (lue par
 * les lecteurs d'écran, montrée au survol). `null` : rien à montrer.
 */
export function pastilleDuMenu(n: { nouveaux: number; bouges: number } | null): { nombre: number; dit: string } | null {
  if (!n) return null;
  const nouveaux = Math.max(0, Math.trunc(n.nouveaux) || 0);
  const bouges = Math.max(0, Math.trunc(n.bouges) || 0);
  if (nouveaux + bouges === 0) return null;
  const dits = [
    nouveaux > 0 ? `${nouveaux} nouveau${nouveaux > 1 ? "x" : ""} marché${nouveaux > 1 ? "s" : ""}` : "",
    bouges > 0 ? `${bouges} marché${bouges > 1 ? "s" : ""} suivi${bouges > 1 ? "s" : ""} ${bouges > 1 ? "ont" : "a"} bougé` : "",
  ].filter(Boolean);
  return { nombre: nouveaux + bouges, dit: dits.join(", ") };
}
