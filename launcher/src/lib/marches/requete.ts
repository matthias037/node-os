import { CHAMPS_DE_LISTE, identifiantValide } from "@/lib/marches/annonce";
import { CHAMPS_D_UN_RESULTAT } from "@/lib/marches/attribution";
import { normaliserProfil, type ProfilMarches } from "@/lib/marches/profil";
import { CHAMPS_D_UNE_SUITE } from "@/lib/marches/suites";

/**
 * La question posée au BOAMP, écrite dans son langage de requête (ODSQL).
 *
 * ── Ce qui part, et rien d'autre ────────────────────────────────────────────
 *
 * Des codes de descripteurs, des codes de départements, des genres de marchés :
 * trois listes fermées, relues contre le référentiel avant d'arriver ici
 * (`normaliserProfil`). Aucun texte saisi par une personne n'entre dans la
 * requête — ni le nom de l'entreprise, ni son SIREN. Le portail apprend qu'un
 * serveur s'intéresse à la menuiserie dans le Calvados, pas qui.
 *
 * Une exception, et une seule : le NOM D'UN ACHETEUR, pour retrouver les
 * marchés qu'il a déjà attribués (`clauseDesAttributionsDe`). Ce nom est celui
 * que le BOAMP lui-même donne à l'acheteur dans l'avis — jamais un texte venu
 * du navigateur — et il entre dans la requête ÉCHAPPÉ (`litteral`).
 *
 * ⚠️  Les listes sont refermées ICI une seconde fois (`normaliserProfil`,
 *     `identifiantValide`) : une requête se compose par collage de texte, et
 *     une valeur non relue y serait une injection. Mesuré le 12/10/2026 : un
 *     nom laissé tel quel, `x" or "1"="1`, rend les 1 715 343 lignes du jeu.
 *
 * ⚠️  PUR : partagé par le serveur et les essais.
 */

export const ADRESSE_DU_JEU = "https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records";

/** Le portail refuse au-delà de 100 lignes par appel (400, relevé le 12/10/2026). */
export const LIGNES_PAR_APPEL = 100;

const entreGuillemets = (valeurs: readonly (string | number)[]) => valeurs.map((v) => `"${v}"`).join(", ");

/** Les annonces encore ouvertes qui portent un des métiers du profil, dans sa zone. */
export function clauseDuProfil(profil: ProfilMarches): string {
  return ["datelimitereponse > now()", ...clausesDuMetier(profil)].join(" and ");
}

/** Les métiers, la zone et les genres du profil — sans la condition « encore ouvert ». */
function clausesDuMetier(profil: ProfilMarches): string[] {
  const p = normaliserProfil(profil);
  const clauses: string[] = [];
  if (p.descripteurs.length > 0) clauses.push(`descripteur_code in (${entreGuillemets(p.descripteurs)})`);
  if (p.departements.length > 0) clauses.push(`code_departement in (${entreGuillemets(p.departements)})`);
  if (p.types.length > 0) clauses.push(`type_marche in (${entreGuillemets(p.types)})`);
  return clauses;
}

/**
 * Les avis qui DÉSIGNENT ceux-là : rectificatifs, annulations, résultats. Le
 * lien ne va que dans ce sens (`lib/marches/suites.ts`) ; la question porte des
 * numéros d'avis relus, et rien d'autre.
 */
export function clauseDesSuites(ids: readonly string[]): string {
  const surs = [...new Set(ids.filter(identifiantValide))];
  return surs.length > 0 ? `annonce_lie in (${entreGuillemets(surs)})` : "";
}

/** Cent numéros par question : deux kilo-octets d'adresse, loin de ce que le portail refuse. */
export const NUMEROS_PAR_QUESTION = 100;

/** Six semaines de rectificatifs : au-delà, un marché repoussé est clos ou reparu autrement. */
export const JOURS_DE_REPECHAGE = 45;

/**
 * Les rectificatifs récents des métiers et de la zone du profil : de quoi
 * REPÊCHER un marché dont la date a été repoussée APRÈS son ancienne échéance —
 * il n'est plus « ouvert » d'après sa propre ligne, qui n'est jamais corrigée.
 * `depuis` : « AAAA-MM-JJ ». Vide sans métier ni zone : on ne relit pas tous les rectificatifs de France.
 */
export function clauseDesRectificatifsDuProfil(profil: ProfilMarches, depuis: string): string {
  const metier = clausesDuMetier(profil);
  if (metier.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(depuis)) return "";
  return [`nature="RECTIFICATIF"`, ...metier, `dateparution >= date'${depuis}'`].join(" and ");
}

/**
 * L'adresse qui relit des avis NOMMÉS avec leur nature : pour repêcher un marché
 * repoussé, il faut savoir que la ligne est bien un appel d'offres, et non un
 * rectificatif de plus.
 */
export function adresseDesOrigines(clause: string): string {
  const parametres = new URLSearchParams({ where: clause, select: [...CHAMPS_DE_LISTE, "nature"].join(","), order_by: "dateparution desc, idweb desc", limit: String(LIGNES_PAR_APPEL), offset: "0" });
  return `${ADRESSE_DU_JEU}?${parametres.toString()}`;
}

/** L'adresse d'un appel aux suites : sans leur corps pour les trouver, avec pour y lire une date. */
export function adresseDesSuites(clause: string, options: { corps?: boolean; decalage?: number } = {}): string {
  const champs = CHAMPS_D_UNE_SUITE.filter((c) => options.corps || c !== "donnees");
  const parametres = new URLSearchParams({
    where: clause,
    select: champs.join(","),
    order_by: "dateparution desc, idweb desc",
    limit: String(options.corps ? RESULTATS_PAR_APPEL : LIGNES_PAR_APPEL),
    offset: String(Math.max(0, Math.trunc(options.decalage ?? 0))),
  });
  return `${ADRESSE_DU_JEU}?${parametres.toString()}`;
}

/** Des annonces nommées — celles qu'une entreprise suit ou a écartées —, ouvertes ou non. */
export function clauseDesIdentifiants(ids: readonly string[]): string {
  const surs = [...new Set(ids.filter(identifiantValide))];
  return surs.length > 0 ? `idweb in (${entreGuillemets(surs)})` : "";
}

/**
 * Un texte pour un littéral du langage de requête : entre guillemets doubles,
 * la barre oblique inverse et le guillemet échappés, les caractères de contrôle
 * retirés. Vérifié sur le portail : `\"` y est lu comme un guillemet du nom.
 */
export function litteral(valeur: string): string {
  const propre = valeur.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  return `"${propre.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Trois ans de résultats : assez pour voir à qui un acheteur attribue, assez peu pour que ce soit encore vrai. */
export const ANNEES_DE_RESULTATS = 3;

/**
 * Les résultats de marchés publiés par cet acheteur depuis `depuis`
 * (« AAAA-MM-JJ »). Vide quand il n'y a pas de nom — ou pas de date lisible.
 *
 * ⚠️  Le BOAMP n'a PAS d'identifiant d'acheteur dans sa liste : seulement le nom
 *     sous lequel il publie, comparé à la lettre près, casse comprise (relevé :
 *     « Ville de Caen » 328 résultats, « VILLE DE CAEN » 4). On demande donc le
 *     nom tel qu'écrit, en capitales et en minuscules. Un acheteur qui a publié
 *     sous un AUTRE nom (« Conseil Général du Calvados », « DEPARTEMENT DU
 *     CALVADOS ») n'est pas retrouvé : l'écran le dit.
 */
export function clauseDesAttributionsDe(acheteur: string, depuis: string): string {
  const nom = acheteur.replace(/\s+/g, " ").trim();
  if (!nom || !/^\d{4}-\d{2}-\d{2}$/.test(depuis)) return "";
  const ecritures = [...new Set([nom, nom.toUpperCase(), nom.toLowerCase()])].map(litteral);
  return `nature="ATTRIBUTION" and nomacheteur in (${ecritures.join(", ")}) and dateparution >= date'${depuis}'`;
}

/**
 * Les résultats de CET acheteur qui citent un des métiers de l'avis (ses
 * descripteurs) : là où chercher un marché « voisin ».
 *
 * ⚠️  Le métier vient du classement du BOAMP, pas des mots. Mesuré le
 *     13/10/2026 sur 58 avis réels : rapprocher deux objets par leurs seuls
 *     mots donnait pour voisin d'une pose de volets roulants la fourniture des
 *     repas de la même école (« groupe », « scolaire » et son nom), et pour
 *     voisin d'un marché informatique l'achat du carburant de la même
 *     agglomération. Vide sans nom, sans date ou sans métier.
 */
export function clauseDesVoisinsDe(acheteur: string, descripteurs: readonly number[], depuis: string): string {
  const deLAcheteur = clauseDesAttributionsDe(acheteur, depuis);
  const codes = [...new Set(descripteurs.filter((n) => Number.isInteger(n) && n > 0))];
  return deLAcheteur && codes.length > 0 ? `${deLAcheteur} and descripteur_code in (${entreGuillemets(codes)})` : "";
}

/** Deux ans de résultats pour « qui gagne » : assez pour voir revenir les mêmes noms, assez peu pour qu'ils soient encore en activité. */
export const MOIS_DE_GAGNANTS = 24;

/**
 * Les résultats de marchés qui citent un des métiers du profil, dans sa zone,
 * depuis `depuis`. Vide sans métier — on ne demande pas « tous les résultats de
 * France » — ou sans date lisible. Rien d'autre que des codes n'y entre.
 */
export function clauseDesGagnants(profil: ProfilMarches, depuis: string): string {
  const p = normaliserProfil(profil);
  if (p.descripteurs.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(depuis)) return "";
  const clauses = ['nature="ATTRIBUTION"', `descripteur_code in (${entreGuillemets(p.descripteurs)})`];
  if (p.departements.length > 0) clauses.push(`code_departement in (${entreGuillemets(p.departements)})`);
  if (p.types.length > 0) clauses.push(`type_marche in (${entreGuillemets(p.types)})`);
  clauses.push(`dateparution >= date'${depuis}'`);
  return clauses.join(" and ");
}

/** Un appel aux résultats ne rend jamais plus de vingt lignes : chacune vient avec son corps (dix kilo-octets en moyenne, quatre-vingts au pire). */
export const RESULTATS_PAR_APPEL = 20;

/** L'adresse d'un appel aux résultats, les plus récents d'abord, AVEC leur corps. */
export function adresseDesResultats(clause: string, limite = 10, decalage = 0): string {
  const parametres = new URLSearchParams({
    where: clause,
    select: CHAMPS_D_UN_RESULTAT.join(","),
    order_by: "dateparution desc, idweb desc",
    limit: String(Math.min(Math.max(1, Math.trunc(limite)), RESULTATS_PAR_APPEL)),
    offset: String(Math.max(0, Math.trunc(decalage))),
  });
  return `${ADRESSE_DU_JEU}?${parametres.toString()}`;
}

export interface Page {
  decalage: number;
  /** Le corps de l'annonce en plus : pour UN avis, quand on le fait résumer. */
  avecLeCorps?: boolean;
}

/** L'adresse complète d'un appel. Les plus récentes d'abord : c'est l'ordre dans lequel le portail les rend le mieux. */
export function adresseDAppel(clause: string, page: Page = { decalage: 0 }): string {
  const champs = page.avecLeCorps ? [...CHAMPS_DE_LISTE, "donnees"] : CHAMPS_DE_LISTE;
  const parametres = new URLSearchParams({
    where: clause,
    select: champs.join(","),
    order_by: "dateparution desc, idweb desc",
    limit: String(LIGNES_PAR_APPEL),
    offset: String(page.decalage),
  });
  return `${ADRESSE_DU_JEU}?${parametres.toString()}`;
}
