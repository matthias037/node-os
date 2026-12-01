import "server-only";

import { estAnnulee, identifiantValide, jourDeParis, lireAnnonce, type Annonce } from "@/lib/marches/annonce";
import { lireResultat, type ResultatDeMarche } from "@/lib/marches/attribution";
import type { ProfilMarches } from "@/lib/marches/profil";
import {
  ANNEES_DE_RESULTATS,
  JOURS_DE_REPECHAGE,
  LIGNES_PAR_APPEL,
  MOIS_DE_GAGNANTS,
  NUMEROS_PAR_QUESTION,
  RESULTATS_PAR_APPEL,
  adresseDAppel,
  adresseDesOrigines,
  adresseDesResultats,
  adresseDesSuites,
  clauseDesAttributionsDe,
  clauseDesGagnants,
  clauseDesIdentifiants,
  clauseDesRectificatifsDuProfil,
  clauseDesSuites,
  clauseDesVoisinsDe,
  clauseDuProfil,
} from "@/lib/marches/requete";
import { appliquerLesSuites, corrigerLaListe, lireSuite, rattacher, type Suite } from "@/lib/marches/suites";

/**
 * La lecture du BOAMP — le seul endroit du logiciel qui parle à son portail.
 *
 * ── Ce qu'on sait de ce service (relevé le 12/10/2026) ──────────────────────
 *
 * Données ouvertes de la DILA, gratuites, sans clé, sous licence ouverte. De
 * nouvelles annonces chaque jour. Cent lignes au plus par appel ; un quota
 * journalier PARTAGÉ entre tous les appelants anonymes (deux millions d'appels,
 * dont un demi-million étaient consommés à midi ce jour-là). La page de l'API
 * la dit « en version bêta ».
 *
 * ── Ce qu'on en tire ────────────────────────────────────────────────────────
 *
 *   • On garde les réponses vingt minutes, en mémoire, par QUESTION : dix
 *     menuisiers de Normandie qui ouvrent la page font un appel, pas dix. Les
 *     annonces sont publiques ; la question ne dit pas qui la pose.
 *   • Une question en cours n'est pas reposée : le second écran attend le
 *     premier.
 *   • Une panne se DIT (`BoampIndisponible`) : l'écran affiche « le BOAMP ne
 *     répond pas », jamais une liste vide qui se lirait « aucun marché ».
 *
 * ⚠️  Rien n'est écrit en base. Vingt minutes de mémoire ne sont pas une copie
 *     du BOAMP : un redémarrage, et tout est relu.
 */

export class BoampIndisponible extends Error {
  /** Vrai quand le portail dit « trop d'appels » : attendre, ne pas insister. */
  readonly sature: boolean;

  constructor(message: string, sature = false) {
    super(message);
    this.name = "BoampIndisponible";
    this.sature = sature;
  }
}

const DELAI_MS = 12_000;
const GARDE_MS = 20 * 60_000;
/** Trois appels au plus pour une liste : au-delà de 300 annonces, ce n'est plus un tri, c'est un profil à resserrer. */
const APPELS_MAX = 3;
const QUESTIONS_GARDEES = 200;

export interface Lot {
  annonces: Annonce[];
  /** Ce que le BOAMP dit avoir, quand c'est plus que ce qu'on a lu. */
  total: number;
  /** Vrai quand `total` dépasse ce qui a été lu. */
  tronque: boolean;
  /** L'instant de la lecture (ms) : l'écran dit de quand datent les annonces. */
  lueLe: number;
}

const garde = new Map<string, { lot: Lot; expire: number }>();
const enCours = new Map<string, Promise<Lot>>();

async function appeler(adresse: string): Promise<{ total: number; lignes: unknown[] }> {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(DELAI_MS), cache: "no-store" });
  } catch (err) {
    throw new BoampIndisponible(`le portail du BOAMP n'a pas répondu (${err instanceof Error ? err.name : "erreur"})`);
  }
  if (reponse.status === 429) throw new BoampIndisponible("le portail du BOAMP refuse les appels pour l'instant (quota)", true);
  if (!reponse.ok) throw new BoampIndisponible(`le portail du BOAMP a répondu ${reponse.status}`);
  const corps = (await reponse.json().catch(() => null)) as { total_count?: unknown; results?: unknown } | null;
  if (!corps || !Array.isArray(corps.results)) throw new BoampIndisponible("réponse du BOAMP illisible");
  return { total: typeof corps.total_count === "number" ? corps.total_count : corps.results.length, lignes: corps.results };
}

async function lire(clause: string): Promise<Lot> {
  const annonces: Annonce[] = [];
  let total = 0;
  for (let appel = 0; appel < APPELS_MAX; appel += 1) {
    const page = await appeler(adresseDAppel(clause, { decalage: appel * LIGNES_PAR_APPEL }));
    total = page.total;
    for (const ligne of page.lignes) {
      if (estAnnulee(ligne)) continue;
      const a = lireAnnonce(ligne);
      if (a) annonces.push(a);
    }
    if (page.lignes.length < LIGNES_PAR_APPEL) break;
  }
  // Un rectificatif reparaît sous un autre numéro, mais une même page peut rendre deux fois la même ligne
  // si une annonce paraît entre deux appels : on ne garde chaque identifiant qu'une fois.
  const uniques = [...new Map(annonces.map((a) => [a.id, a])).values()];
  return { annonces: uniques, total, tronque: total > APPELS_MAX * LIGNES_PAR_APPEL, lueLe: Date.now() };
}

function gardee(clause: string): Promise<Lot> {
  const connu = garde.get(clause);
  if (connu && connu.expire > Date.now()) return Promise.resolve(connu.lot);
  const deja = enCours.get(clause);
  if (deja) return deja;

  const promesse = lire(clause)
    .then((lot) => {
      // La plus ancienne question sort quand la mémoire est pleine : une `Map` rend ses clés dans l'ordre d'arrivée.
      if (garde.size >= QUESTIONS_GARDEES) garde.delete(garde.keys().next().value as string);
      garde.set(clause, { lot, expire: Date.now() + GARDE_MS });
      return lot;
    })
    .finally(() => enCours.delete(clause));
  enCours.set(clause, promesse);
  return promesse;
}

/** Les annonces ouvertes qui correspondent au profil. */
export const annoncesDuProfil = (profil: ProfilMarches): Promise<Lot> => gardee(clauseDuProfil(profil));

/** Des annonces nommées — suivies ou écartées —, qu'elles soient encore ouvertes ou non. */
export async function annoncesNommees(ids: readonly string[]): Promise<Annonce[]> {
  const clause = clauseDesIdentifiants(ids.slice(0, APPELS_MAX * LIGNES_PAR_APPEL));
  return clause ? (await gardee(clause)).annonces : [];
}

/**
 * Une annonce AVEC son corps — pour la faire résumer.
 *
 * ⚠️  Jamais gardée : le corps porte des données personnelles (l'agent qui suit
 *     le marché), et il ne sert qu'une fois.
 */
export async function annonceEntiere(id: string): Promise<{ annonce: Annonce; corps: unknown } | null> {
  if (!identifiantValide(id)) return null;
  const { lignes } = await appeler(adresseDAppel(clauseDesIdentifiants([id]), { decalage: 0, avecLeCorps: true }));
  const ligne = lignes[0] as Record<string, unknown> | undefined;
  const annonce = ligne ? lireAnnonce(ligne) : null;
  if (!annonce || !ligne) return null;
  let corps: unknown = null;
  try {
    corps = typeof ligne.donnees === "string" ? JSON.parse(ligne.donnees) : (ligne.donnees ?? null);
  } catch {
    corps = null;
  }
  return { annonce, corps };
}

export interface MarchesAttribues {
  /** Combien de résultats le BOAMP dit avoir pour cet acheteur sur la période. */
  total: number;
  /** Les plus récents, lus. */
  resultats: ResultatDeMarche[];
  /** Le jour depuis lequel on a cherché, « AAAA-MM-JJ ». */
  depuis: string;
}

/**
 * Les marchés que cet acheteur a attribués ces dernières années : qui les a
 * emportés, à quel prix, contre combien d'offres — pour savoir à qui l'on a
 * affaire avant de répondre.
 *
 * `acheteur` est le nom que le BOAMP donne à l'acheteur dans SON avis : il ne
 * vient jamais du navigateur (`clauseDesAttributionsDe` l'échappe quand même).
 *
 * ⚠️  Jamais gardé : chaque résultat est lu avec son corps, qui peut porter le
 *     nom d'un entrepreneur individuel. C'est relu à la demande.
 */
export async function attributionsDe(acheteur: string, maintenant: Date): Promise<MarchesAttribues> {
  const depuis = jourDeParis(new Date(Date.UTC(maintenant.getUTCFullYear() - ANNEES_DE_RESULTATS, maintenant.getUTCMonth(), maintenant.getUTCDate())));
  const clause = clauseDesAttributionsDe(acheteur, depuis);
  if (!clause) return { total: 0, resultats: [], depuis };
  const { total, lignes } = await appeler(adresseDesResultats(clause));
  return { total, resultats: lignes.map(lireResultat).filter((r) => r !== null), depuis };
}

/**
 * Les marchés du MÊME MÉTIER que cet avis (ses descripteurs) que l'acheteur a
 * attribués ces dernières années : de quoi trouver un marché voisin, et savoir
 * combien d'offres il reçoit pour ce genre d'achat. Un seul appel, les vingt
 * plus récents.
 *
 * ⚠️  Jamais gardé, comme `attributionsDe`. `acheteur` et `descripteurs`
 *     viennent de l'avis relu au BOAMP, jamais du navigateur.
 */
export async function attributionsDuMetierDe(acheteur: string, descripteurs: readonly number[], maintenant: Date): Promise<MarchesAttribues> {
  const depuis = jourDeParis(new Date(Date.UTC(maintenant.getUTCFullYear() - ANNEES_DE_RESULTATS, maintenant.getUTCMonth(), maintenant.getUTCDate())));
  const clause = clauseDesVoisinsDe(acheteur, descripteurs, depuis);
  if (!clause) return { total: 0, resultats: [], depuis };
  const { total, lignes } = await appeler(adresseDesResultats(clause, RESULTATS_PAR_APPEL));
  return { total, resultats: lignes.map(lireResultat).filter((r) => r !== null), depuis };
}

/** Trois appels au plus : soixante résultats lus avec leur corps, c'est déjà près d'un méga-octet. */
const APPELS_DE_RESULTATS = 3;

/**
 * Les résultats de marchés des deux dernières années pour les métiers et la
 * zone de ce profil — de quoi voir qui gagne.
 *
 * ⚠️  Jamais gardé, comme `attributionsDe` : relu quand la personne ouvre
 *     l'onglet. Soixante résultats au plus sont lus ; `total` dit combien le
 *     BOAMP en a, et l'écran dit sur combien il a compté.
 */
export async function gagnantsDuProfil(profil: ProfilMarches, maintenant: Date): Promise<MarchesAttribues> {
  const depuis = jourDeParis(new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - MOIS_DE_GAGNANTS, maintenant.getUTCDate())));
  const clause = clauseDesGagnants(profil, depuis);
  if (!clause) return { total: 0, resultats: [], depuis };
  const resultats: ResultatDeMarche[] = [];
  let total = 0;
  for (let appel = 0; appel < APPELS_DE_RESULTATS; appel += 1) {
    const page = await appeler(adresseDesResultats(clause, RESULTATS_PAR_APPEL, appel * RESULTATS_PAR_APPEL));
    total = page.total;
    for (const ligne of page.lignes) {
      const r = lireResultat(ligne);
      if (r) resultats.push(r);
    }
    if (page.lignes.length < RESULTATS_PAR_APPEL) break;
  }
  // Un résultat qui paraît entre deux appels décale les pages : chaque avis n'est gardé qu'une fois.
  return { total, resultats: [...new Map(resultats.map((r) => [r.id, r])).values()], depuis };
}

/* ───────────────── Ce qui est arrivé aux avis depuis leur parution ───────────────── */

/** Deux cents suites par question : au-delà, on ne lit pas plus loin. */
const PAGES_DE_SUITES = 2;
/** Deux tours : les suites des avis, puis celles de leurs rectificatifs (un second rectificatif désigne parfois le premier). */
const TOURS_DE_SUITES = 2;
const MINUTE = 60_000;

const parLots = <T>(liste: readonly T[], taille: number): T[][] => Array.from({ length: Math.ceil(liste.length / taille) }, (_, i) => liste.slice(i * taille, (i + 1) * taille));
const numeroDe = (ligne: unknown): string => String(((ligne ?? {}) as Record<string, unknown>).idweb ?? "");

/** Toutes les lignes d'une question aux suites, SANS leur corps. */
async function lignesDesSuites(clause: string): Promise<unknown[]> {
  const lignes: unknown[] = [];
  for (let page = 0; page < PAGES_DE_SUITES; page += 1) {
    const rendu = await appeler(adresseDesSuites(clause, { decalage: page * LIGNES_PAR_APPEL }));
    lignes.push(...rendu.lignes);
    if (rendu.lignes.length < LIGNES_PAR_APPEL) break;
  }
  return lignes;
}

/**
 * Ce qui fait suite à ces avis — rectificatifs, annulations, résultats, relances —,
 * rattaché à chacun (`lib/marches/suites.ts`).
 *
 * ⚠️  Le corps d'une suite n'est demandé que pour les rectificatifs NATIONAUX,
 *     seuls à y écrire leur nouvelle date ; il n'est ni gardé ni rendu : on en
 *     tire un jour et une heure.
 *
 * Lève `BoampIndisponible` : « je n'ai pas pu savoir » n'est pas « rien n'a changé ».
 */
export async function suitesDe(ids: readonly string[]): Promise<Map<string, Suite[]>> {
  const racines = [...new Set(ids.filter(identifiantValide))];
  const lignes = new Map<string, unknown>();
  let aChercher = racines;
  for (let tour = 0; tour < TOURS_DE_SUITES && aChercher.length > 0; tour += 1) {
    const rendues = (await Promise.all(parLots(aChercher, NUMEROS_PAR_QUESTION).map((lot) => lignesDesSuites(clauseDesSuites(lot))))).flat();
    const rectificatifs: string[] = [];
    for (const ligne of rendues) {
      const suite = lireSuite(ligne);
      if (!suite || lignes.has(suite.id)) continue;
      lignes.set(suite.id, ligne);
      if (suite.genre === "rectificatif" && !racines.includes(suite.id)) rectificatifs.push(suite.id);
    }
    aChercher = rectificatifs;
  }

  const nationaux = [...lignes.entries()].filter(([, l]) => String((l as Record<string, unknown>).nature ?? "").toUpperCase() === "RECTIFICATIF").map(([id]) => id);
  const avecCorps = (await Promise.all(parLots(nationaux, RESULTATS_PAR_APPEL).map((lot) => appeler(adresseDesSuites(clauseDesIdentifiants(lot), { corps: true }))))).flatMap((r) => r.lignes);
  for (const ligne of avecCorps) if (lignes.has(numeroDe(ligne))) lignes.set(numeroDe(ligne), ligne);

  return rattacher(racines, [...lignes.values()].map(lireSuite).filter((s): s is Suite => s !== null));
}

/** Les suites de chaque avis, gardées vingt minutes comme les listes. Un avis sans suite y figure aussi (liste vide). */
const suitesConnues = new Map<string, { suites: Suite[]; expire: number }>();
const SUITES_GARDEES = 2_000;

function garderLesSuites(racines: readonly string[], parAvis: ReadonlyMap<string, Suite[]>): void {
  const expire = Date.now() + GARDE_MS;
  for (const id of racines) {
    // Réinscrit en fin de `Map` : c'est le plus ancien qui sort quand elle est pleine.
    suitesConnues.delete(id);
    if (suitesConnues.size >= SUITES_GARDEES) suitesConnues.delete(suitesConnues.keys().next().value as string);
    suitesConnues.set(id, { suites: parAvis.get(id) ?? [], expire });
  }
}

/**
 * Les suites de ces avis, pour un ÉCRAN : ce qui a été lu il y a moins de vingt
 * minutes n'est pas redemandé au BOAMP. La liste, les onglets « Suivis » et
 * « Écartés », le dossier et le geste « Suivre » se partagent cette mémoire.
 *
 * ⚠️  La veille de fond, elle, appelle `suitesDe` : elle décide d'écritures dans
 *     un CRM, et ne se fie pas à une mémoire.
 */
export async function suitesGardees(ids: readonly string[]): Promise<Map<string, Suite[]>> {
  const racines = [...new Set(ids.filter(identifiantValide))];
  const maintenant = Date.now();
  const rendu = new Map<string, Suite[]>();
  const manquants: string[] = [];
  for (const id of racines) {
    const connu = suitesConnues.get(id);
    if (connu && connu.expire > maintenant) {
      if (connu.suites.length > 0) rendu.set(id, connu.suites);
    } else manquants.push(id);
  }
  if (manquants.length > 0) {
    const lues = await suitesDe(manquants);
    garderLesSuites(manquants, lues);
    for (const [id, suites] of lues) rendu.set(id, suites);
  }
  return rendu;
}

/**
 * Les marchés à REPÊCHER : ceux que leur propre ligne dit clos, mais qu'un
 * rectificatif récent a repoussés. On part des rectificatifs du métier, on
 * relit les avis qu'ils désignent — `corrigerLaListe` ne gardera que ceux dont
 * la date en vigueur est encore à venir.
 */
async function marchesARepecher(profil: ProfilMarches, presents: ReadonlySet<string>, maintenant: Date): Promise<Annonce[]> {
  const clause = clauseDesRectificatifsDuProfil(profil, jourDeParis(new Date(maintenant.getTime() - JOURS_DE_REPECHAGE * 24 * 60 * MINUTE)));
  if (!clause) return [];
  const cibles = [...new Set((await lignesDesSuites(clause)).flatMap((l) => lireSuite(l)?.cibles ?? []))].filter((id) => !presents.has(id)).slice(0, NUMEROS_PAR_QUESTION);
  if (cibles.length === 0) return [];
  const { lignes } = await appeler(adresseDesOrigines(clauseDesIdentifiants(cibles)));
  return lignes
    // Un appel d'offres, pas un rectificatif de plus ; et pas un avis annulé.
    .filter((l) => String((l as Record<string, unknown>).nature ?? "").toUpperCase() === "APPEL_OFFRE" && !estAnnulee(l))
    .map(lireAnnonce)
    .filter((a): a is Annonce => a !== null);
}

export interface LotSuivi extends Lot {
  /** Faux quand les suites n'ont pas pu être lues : la liste est rendue SANS ses corrections, et l'écran le dit. */
  suitesLues: boolean;
}

const corrigees = new Map<string, { lot: LotSuivi; expire: number }>();
const correctionsEnCours = new Map<string, Promise<LotSuivi>>();

/**
 * Les annonces ouvertes du profil, telles que leurs suites les laissent : dates
 * limites en vigueur, avis annulés retirés, marchés repoussés repêchés.
 *
 * Gardées vingt minutes comme la liste ; deux minutes seulement quand les
 * suites n'ont pas pu être lues — le temps de ne pas insister, pas plus.
 */
export function annoncesSuivies(profil: ProfilMarches, maintenant: Date): Promise<LotSuivi> {
  const clause = clauseDuProfil(profil);
  const connu = corrigees.get(clause);
  if (connu && connu.expire > Date.now()) return Promise.resolve(connu.lot);
  const deja = correctionsEnCours.get(clause);
  if (deja) return deja;

  const promesse = (async (): Promise<LotSuivi> => {
    const lot = await gardee(clause);
    let rendu: LotSuivi;
    try {
      const toutes = [...lot.annonces, ...(await marchesARepecher(profil, new Set(lot.annonces.map((a) => a.id)), maintenant))];
      const parAvis = await suitesDe(toutes.map((a) => a.id));
      // Le dossier d'un de ces marchés, ou « Suivre », n'auront pas à redemander ses suites.
      garderLesSuites(toutes.map((a) => a.id), parAvis);
      rendu = { ...lot, annonces: corrigerLaListe(toutes, parAvis, maintenant), suitesLues: true };
    } catch (err) {
      if (!(err instanceof BoampIndisponible)) throw err;
      rendu = { ...lot, suitesLues: false };
    }
    if (corrigees.size >= QUESTIONS_GARDEES) corrigees.delete(corrigees.keys().next().value as string);
    corrigees.set(clause, { lot: rendu, expire: Date.now() + (rendu.suitesLues ? GARDE_MS : 2 * MINUTE) });
    return rendu;
  })().finally(() => correctionsEnCours.delete(clause));
  correctionsEnCours.set(clause, promesse);
  return promesse;
}

/** Des annonces nommées, avec ce qui leur est arrivé. Sans leurs suites si le BOAMP ne les rend pas : `suitesLues` le dit. */
export async function annoncesNommeesSuivies(ids: readonly string[]): Promise<{ annonces: Annonce[]; suitesLues: boolean }> {
  const annonces = await annoncesNommees(ids);
  try {
    const parAvis = await suitesGardees(annonces.map((a) => a.id));
    return { annonces: annonces.map((a) => appliquerLesSuites(a, parAvis.get(a.id) ?? [])), suitesLues: true };
  } catch (err) {
    if (!(err instanceof BoampIndisponible)) throw err;
    return { annonces, suitesLues: false };
  }
}

/** Pour les essais : repartir d'une mémoire vide. */
export function oublierLesAnnonces(): void {
  garde.clear();
  enCours.clear();
  corrigees.clear();
  correctionsEnCours.clear();
  suitesConnues.clear();
}
