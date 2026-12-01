import type { MetierId } from "@/config/metiers";

/**
 * Du code d'activité d'une entreprise (NAF) au métier qu'on lui PROPOSE.
 *
 * ── Ce que ce fichier décide ────────────────────────────────────────────────
 *
 * Le registre des entreprises donne, pour un SIREN, le code de l'activité
 * principale déclarée à l'INSEE. Il suffit à proposer un métier sans rien
 * demander — « 25.62B, mécanique industrielle » est un atelier.
 *
 * ── Ce qu'il ne prétend pas ─────────────────────────────────────────────────
 *
 * ⚠️  C'est une PROPOSITION, montrée comme telle et jamais appliquée seule. Le
 *     code dit l'activité déclarée, pas la façon de travailler : un garage a
 *     un code de commerce et un atelier, un paysagiste un code de services et
 *     des chantiers.
 *
 * ⚠️  La table ne couvre pas toute la nomenclature. Le transport, la
 *     restauration, la santé, l'agriculture n'ont pas (encore) leur métier :
 *     pour eux, RIEN n'est proposé — l'écran laisse choisir, il n'invente pas.
 *     Les holdings (64.20Z) non plus : leur code ne dit pas ce que fait le
 *     groupe.
 *
 * PUR : ni réseau ni base.
 */

/** Le métier proposé à une entreprise, et le code d'activité dont il vient. */
export interface PropositionDeMetier {
  metier: MetierId;
  /** Le code d'activité au registre (« 25.62B »), et son libellé quand on le connaît. */
  naf: string;
  activite: string;
}

/**
 * Préfixe de code, sans point (« 813 » pour « 81.3 ») → métier. Le préfixe le
 * plus LONG qui correspond l'emporte : une ligne précise passe devant la ligne
 * générale de sa division.
 */
const NAF_VERS_METIER: ReadonlyArray<readonly [string, MetierId]> = [
  // ── Industrie manufacturière : divisions 10 à 33 ─────────────────────────
  // ── Les métiers industriels (16/10/2026). Une division est à UN métier : à
  //    longueur égale, le premier lu l'emporte — d'où les divisions retirées
  //    de « atelier ». Dans une division, le préfixe le plus long l'emporte.
  ...divisions(10, 33)
    .filter((d) => !["10", "11", "22", "26", "27", "28", "29", "30"].includes(d))
    .map((d) => [d, "atelier"] as const),
  ["10", "agroalimentaire"],
  ["11", "agroalimentaire"],
  ["22", "plasturgie"],
  ["2562", "usinage"], // décolletage, mécanique industrielle
  ["2573", "usinage"], // outillage
  ["2511", "chaudronnerie"], // structures métalliques
  ["2512", "chaudronnerie"], // portes et fenêtres en métal
  ["2529", "chaudronnerie"], // réservoirs, citernes
  ["2530", "chaudronnerie"], // générateurs de vapeur
  ["3311", "chaudronnerie"], // réparation d'ouvrages en métaux
  ...divisions(26, 30).map((d) => [d, "serie"] as const),
  // 29.20Z : fabrication de carrosseries et remorques (Cornu, 17/10/2026).
  ["2920", "carrosserie-industrielle"],
  // ── Construction ─────────────────────────────────────────────────────────
  ["41", "batiment"],
  ["42", "batiment"],
  ["43", "batiment"],
  // Aménagement paysager : un code de services, des chantiers et des devis de travaux.
  ["813", "batiment"],
  // ── Commerce ─────────────────────────────────────────────────────────────
  ["45", "negoce"],
  // 45.20A / 45.20B : entretien et réparation de véhicules. Le registre ne
  // sépare pas le carrossier du mécanicien ; le dossier de réparation, le
  // chiffrage et l'assurance servent aux deux (17/10/2026).
  ["452", "carrosserie"],
  ["46", "negoce"],
  ["47", "negoce"],
  // ── Information, conseil, services aux entreprises ───────────────────────
  ...divisions(58, 63).map((d) => [d, "conseil"] as const),
  // Activités immobilières : leur métier depuis le 23/10/2026 (avant : « conseil »).
  ["68", "immobilier"],
  ...divisions(69, 74).map((d) => [d, "conseil"] as const),
  ["78", "conseil"],
  ["79", "conseil"],
  ["80", "conseil"],
  ["81", "conseil"],
  ["82", "conseil"],
  ["85", "conseil"],
  // ── Assurance, courtage, conseil financier ───────────────────────────────
  ["65", "assurance"],
  ["66", "assurance"],
];

function divisions(de: number, a: number): string[] {
  return Array.from({ length: a - de + 1 }, (_, i) => String(de + i));
}

/** Les chiffres d'un code tel que le registre l'écrit : « 43.32A » → « 4332 ». */
function chiffresDuCode(naf: string): string {
  const propre = naf.trim().toUpperCase();
  // Deux chiffres, un point facultatif, jusqu'à deux chiffres, une lettre facultative.
  const lu = /^(\d{2})\.?(\d{0,2})[A-Z]?$/.exec(propre);
  return lu ? lu[1] + lu[2] : "";
}

/** Le métier proposé pour ce code d'activité, ou `null` s'il n'en dit rien. */
export function metierDuNaf(naf: string | null | undefined): MetierId | null {
  const chiffres = chiffresDuCode(naf ?? "");
  if (!chiffres) return null;
  let retenu: { prefixe: string; metier: MetierId } | null = null;
  for (const [prefixe, metier] of NAF_VERS_METIER) {
    if (chiffres.startsWith(prefixe) && (!retenu || prefixe.length > retenu.prefixe.length)) {
      retenu = { prefixe, metier };
    }
  }
  return retenu?.metier ?? null;
}
