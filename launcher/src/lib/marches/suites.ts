import { echeanceDe, identifiantValide, jourDeParis, urlDeLAvis, type Annonce } from "@/lib/marches/annonce";

/**
 * Ce qui arrive à un avis APRÈS sa parution : l'acheteur le rectifie, l'annule,
 * ou publie son résultat.
 *
 * ── Pourquoi ce module ──────────────────────────────────────────────────────
 *
 * Mesuré sur le BOAMP le 12/10/2026 : en trente jours, 997 rectificatifs pour
 * 7 284 appels d'offres. Un marché sur huit change après sa parution — le plus
 * souvent sa date limite. Or l'avis d'ORIGINE n'est jamais corrigé : sa ligne
 * garde l'ancienne date, sans même un lien vers ce qui le rectifie. Une liste
 * qui ne lit que lui affiche une échéance fausse, puis fait disparaître le
 * marché à l'ancienne date alors qu'il est encore ouvert.
 *
 * ── Comment une suite désigne son avis ──────────────────────────────────────
 *
 * Par `annonce_lie`, la liste des numéros qu'elle complète. Le lien ne va que
 * dans ce sens : c'est en demandant « qui désigne ces numéros ? » qu'on trouve
 * les suites d'un avis. Un second rectificatif désigne parfois le PREMIER, pas
 * l'avis d'origine : les suites se rattachent de proche en proche (`rattacher`).
 *
 * ── Trois façons de dire une nouvelle date limite ───────────────────────────
 *
 *   • avis EUROPÉEN : l'acheteur republie l'avis entier, sous un autre numéro
 *     (`nature` « APPEL_OFFRE », `etat` « RECTIFICATIF » ou « INITIAL » — les
 *     deux, mesuré) ; la date est dans la colonne, comme toujours ;
 *   • avis ADAPTÉ (« MAPA ») : un bloc rangé — `rubDelais`, `lireDate` — ou un
 *     texte libre ;
 *   • avis NATIONAL (« FNS ») : un texte libre, toujours. « La date limite de
 *     remise des offres est reportée au vendredi 30 octobre 2026 à 17 h ».
 *
 * ⚠️  UNE DATE LUE DANS UN TEXTE LIBRE DÉPLACE DES RAPPELS. Elle n'est retenue
 *     que si la phrase parle bien de la remise des offres, qu'elle dit laquelle
 *     des dates est la nouvelle (« lire », « reportée au »…), et qu'elle porte
 *     son année. Dans le doute : `null`. L'affaire ne bouge pas, et la personne
 *     est prévenue qu'un rectificatif est paru — ce qui est toujours vrai.
 *
 * ⚠️  LE TEXTE D'UN RECTIFICATIF N'EST JAMAIS GARDÉ NI RECOPIÉ. Il porte des
 *     noms et des adresses d'agents (vu sur une rubrique « Visite sur site »).
 *     On en tire un jour, une heure, et rien d'autre.
 *
 * ⚠️  PUR : partagé par le serveur et les essais.
 */

export type GenreDeSuite = "rectificatif" | "annulation" | "resultat";

export interface Echeance {
  /** « AAAA-MM-JJ ». */
  jour: string;
  /** « 12:00 », quand elle est écrite et sûre ; `null` sinon. */
  heure: string | null;
}

export interface Suite {
  /** Le numéro de l'avis qui fait suite. */
  id: string;
  genre: GenreDeSuite;
  /** Jour de parution, « AAAA-MM-JJ ». */
  parution: string;
  /** Les avis qu'il désigne. */
  cibles: string[];
  /** La nouvelle date limite, quand un rectificatif la dit sans ambiguïté. */
  echeance: Echeance | null;
  /** La même, comme le BOAMP écrit une date limite (ISO) : pour ordonner et purger, jamais pour afficher une heure. */
  instant: string | null;
  /** Vrai quand la suite est elle-même un avis complet (la consultation republiée) : elle REMPLACE celui qu'elle désigne. */
  republie: boolean;
  url: string;
}

/** Ce qu'on demande au BOAMP pour lire une suite. Le corps (`donnees`) n'est lu que pour y trouver une date. */
export const CHAMPS_D_UNE_SUITE = ["idweb", "etat", "nature", "famille", "annonce_lie", "dateparution", "datelimitereponse", "url_avis", "donnees"] as const;

const texte = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]);
const objet = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const estUnJour = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;

/* ───────────────────── Une date limite écrite en clair ───────────────────── */

const MOIS: Record<string, number> = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
const JOUR_MS = 86_400_000;
const plus = (jour: string, n: number): string => new Date(Date.parse(`${jour}T12:00:00Z`) + n * JOUR_MS).toISOString().slice(0, 10);

/** Sans accents, en minuscules, sans guillemets, les espaces resserrées : le texte tel qu'on le compare. */
const aPlat = (t: string): string =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    // Les espaces insécables (« 30\u00a0octobre », « 12\u202fh ») redeviennent des espaces.
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/["«»“”]/g, " ")
    .replace(/[ \t]+/g, " ");

const SEMAINE = "(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)";

/**
 * « 30/10/2026 », « 30.10.26 », « 1er novembre 2026 » — et « 12 novembre », sans
 * année, que seul le jour de parution du rectificatif permet de situer.
 */
const DATE = /(?<![\d/.])(\d{1,2})(?:er)?\s*(?:[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})(?![\d/])|\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\.?(?:\s+(\d{4}))?(?!\d))/g;

/** L'heure qui suit une date : « à 12h00 », « - 16:00 », « à 14 heures », « Heure locale : 12h00 », « avant 16h », « 17 :00 ». */
const HEURE = /^[\s,;-]*(?:a\s+|avant\s+)?(?:heure\s+locale\s*:?\s*)?(\d{1,2})\s*(?:h(?:eures?)?|:)\s*(\d{2})?(?![\d/])/;

/** Le texte parle de la remise des offres… */
const REMISE = /(?:dates?|heures?)(?:\s+et\s+heures?)?\s+(?:de\s+)?limites?|limites?\s+de\s+(?:remise|reception|depot)|(?:remise|reception|depot)\s+des\s+(?:offres|plis|candidatures|propositions)|\bdlro\b|\bdate\s+de\s+(?:remise|cloture)\b|delai\s+de\s+(?:remise|reception)/g;
/** …ou d'autre chose : une visite, les questions, la réponse de l'acheteur, l'ouverture des plis. */
const AUTRE_CHOSE = /questions?|renseignements|visites?|ouverture|demarrage|debut\b|duree|validite|livraison|execution|notification|attribution|publication|acheteur|adjudicat\w+/g;
/** Une phrase qui finit — sauf si la suivante la continue (« … 16 h. Lire : … »). */
const FIN_DE_PHRASE = /(?:[.;]|\s-)\s+(?!(?:il (?:faut|convient de) )?lire\b|au lieu\b|en lieu\b|nouvelles?\b)/g;

/** Ce qui annonce l'ANCIENNE date, et ce qui annonce la NOUVELLE. Le dernier indice avant une date l'emporte. */
const ANCIENNE = /au lieu d[eu']?(?:\s+lire)?|en lieu et place d[eu']?|initial\w*|precedemment|auparavant|\bet non\b|\bnon (?:pas )?(?:le|au|avant)\b|apres la mention/g;
// « Modification », « rectification » n'en sont pas : ils précèdent aussi bien l'ancienne date (« modification : X est remplacé par Y »).
const NOUVELLE = /(?<!au lieu de )\blire\b|nouvelles?\s+(?:dates?|echeances?)|desormais|(?:report|repouss|prolong|prorog|decal|avanc|recul)\w*|remplace\w*\s+par|\bajouter\b/g;
const DU = new RegExp(`\\bdu\\s+(?:${SEMAINE}\\s+)?$`);
const AU = new RegExp(`\\bau\\s+(?:${SEMAINE}\\s+)?$`);

type Sujet = "remise" | "autre" | null;
type Role = "nouvelle" | "ancienne" | "du" | "neutre";

interface DateLue extends Echeance {
  debut: number;
  fin: number;
}

function datesDe(plat: string, parution: string): DateLue[] {
  const lues: DateLue[] = [];
  for (const m of plat.matchAll(DATE)) {
    const j = String(Number(m[1])).padStart(2, "0");
    const mois = String(m[2] ? Number(m[2]) : MOIS[m[4]]).padStart(2, "0");
    const brut = m[3] ?? m[5];
    let jour: string;
    if (brut) {
      jour = `${brut.length === 2 ? `20${brut}` : brut}-${mois}-${j}`;
    } else {
      // Sans année : la première occurrence à partir de la parution — et seulement si elle est proche.
      const annee = Number(parution.slice(0, 4));
      jour = `${annee}-${mois}-${j}`;
      if (jour < parution) jour = `${annee + 1}-${mois}-${j}`;
      if (jour > plus(parution, 120)) continue;
    }
    if (!estUnJour(jour)) continue;
    const debut = m.index ?? 0;
    const fin = debut + m[0].length;
    const h = HEURE.exec(plat.slice(fin, fin + 40));
    const heures = h ? Number(h[1]) : NaN;
    const minutes = h?.[2] ? Number(h[2]) : 0;
    lues.push({ jour, heure: h && heures <= 23 && minutes <= 59 ? `${String(heures).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` : null, debut, fin });
  }
  return lues;
}

const dernier = (motif: RegExp, t: string): number => [...t.matchAll(motif)].reduce((max, m) => Math.max(max, m.index ?? -1), -1);

/**
 * De quoi parle-t-on en arrivant à une date ? On avance dans le texte : un
 * libellé de remise des offres pose le sujet, un autre mot (visite, questions…)
 * le change, une fin de phrase l'efface. Rend aussi ce qui reste de la phrase
 * en cours — c'est là, et là seulement, qu'on cherche « au lieu de », « lire ».
 */
function avancer(sujet: Sujet, entre: string): { sujet: Sujet; phrase: string; coupe: boolean } {
  const pas: { a: number; fin: number; quoi: "remise" | "autre" | "fin" }[] = [
    ...[...entre.matchAll(REMISE)].map((m) => ({ a: m.index ?? 0, fin: (m.index ?? 0) + m[0].length, quoi: "remise" as const })),
    ...[...entre.matchAll(AUTRE_CHOSE)].map((m) => ({ a: m.index ?? 0, fin: (m.index ?? 0) + m[0].length, quoi: "autre" as const })),
    ...[...entre.matchAll(FIN_DE_PHRASE)].map((m) => ({ a: m.index ?? 0, fin: (m.index ?? 0) + m[0].length, quoi: "fin" as const })),
  ].sort((x, y) => x.a - y.a);
  let depuis = 0;
  let coupe = false;
  for (const e of pas) {
    if (e.quoi === "fin") {
      sujet = null;
      depuis = e.fin;
      coupe = true;
    } else sujet = e.quoi;
  }
  return { sujet, phrase: entre.slice(depuis), coupe };
}

/** Ce que la phrase en cours dit de la date qui arrive. */
function roleDe(phrase: string, precedent: Role | null): Role {
  if (DU.test(phrase)) return "du";
  if (precedent === "du" && AU.test(phrase)) return "nouvelle";
  const ancienne = dernier(ANCIENNE, phrase);
  const nouvelle = dernier(NOUVELLE, phrase);
  if (ancienne < 0 && nouvelle < 0) return "neutre";
  return ancienne > nouvelle ? "ancienne" : "nouvelle";
}

/**
 * La nouvelle date limite de remise des offres qu'un texte de rectification
 * annonce, ou `null` s'il ne le dit pas sans ambiguïté.
 *
 * `parution` : le jour où le rectificatif est paru. Une « nouvelle date »
 * antérieure à ce jour, ou à plus de quatorze mois, n'en est pas une — c'est
 * une faute de frappe de l'acheteur (vu : « lire 13/10/2025 » en octobre 2026).
 */
export function lireEcheanceEcrite(brut: string, parution: string): Echeance | null {
  if (typeof brut !== "string" || !estUnJour(parution)) return null;
  // Les retours à la ligne tombent au milieu d'une phrase, parfois d'une date (« lire le 30↵octobre 2026 ») : ce sont des espaces.
  const plat = ` ${aPlat(brut).replace(/\s+/g, " ").trim()} `;

  let sujet: Sujet = null;
  let curseur = 0;
  let precedent: Role | null = null;
  const nouvelles: DateLue[] = [];
  const neutres: DateLue[] = [];
  for (const d of datesDe(plat, parution)) {
    const pas = avancer(sujet, plat.slice(curseur, d.debut));
    sujet = pas.sujet;
    const role = roleDe(pas.phrase, pas.coupe ? null : precedent);
    // Seule une date dite à propos de la remise des offres compte.
    if (sujet === "remise") {
      if (role === "nouvelle") nouvelles.push(d);
      if (role === "neutre") neutres.push(d);
    }
    precedent = role;
    curseur = d.fin;
  }
  // La date annoncée comme nouvelle ; à défaut, la seule qui ne soit pas dite ancienne.
  // Deux dates différentes (une par lot, par exemple) : on ne choisit pas.
  const retenues = nouvelles.length > 0 ? nouvelles : neutres;
  if (retenues.length === 0 || retenues.some((d) => d.jour !== retenues[0].jour)) return null;
  const { jour } = retenues[0];
  return jour >= parution && jour <= plus(parution, 430) ? { jour, heure: retenues.find((d) => d.heure)?.heure ?? null } : null;
}

/* ─────────────────────────── Lire une suite ─────────────────────────── */

/** Une date « AAAA-MM-JJTHH:MM… » d'un avis national, lue TELLE QU'ÉCRITE (`echeanceDe` dit pourquoi). */
function echeanceRangee(v: unknown): Echeance | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec(texte(v));
  if (!m || !estUnJour(m[1])) return null;
  return { jour: m[1], heure: m[2] && Number(m[2]) <= 23 && Number(m[3]) <= 59 ? `${m[2]}:${m[3]}` : null };
}

/** La nouvelle date limite d'un rectificatif NATIONAL (formulaires « FNSimple » et « MAPA »), lue dans son corps. */
function echeanceDuCorps(donnees: unknown, parution: string): Echeance | null {
  let corps: unknown = donnees;
  if (typeof donnees === "string") {
    try {
      corps = JSON.parse(donnees);
    } catch {
      return null;
    }
  }
  const racine = objet(corps);
  const rectificatif = objet(objet(racine.FNSimple ?? racine.MAPA).rectificatif);
  const infos = liste(rectificatif.infosRectif);

  // 1. Le bloc rangé des avis adaptés : « délai de réception des offres : lire telle date ».
  for (const info of infos) {
    const i = objet(info);
    if (/^recept|remise/i.test(texte(i.rubDelais))) {
      const e = echeanceRangee(i.lireDate);
      if (e && e.jour >= parution) return e;
    }
  }
  // 2. Le texte libre, passage par passage.
  //    Un bloc dit sa rubrique à part : on la remet devant ce qu'il corrige, c'est elle qui dit de quelle date on parle.
  const passages = infos.flatMap((info) => {
    if (typeof info === "string") return [info];
    const i = objet(info);
    const rubrique = texte(i.rubrique) ? `Rubrique : ${texte(i.rubrique)}, ` : "";
    const sur = (t: string): string => t.replace(/\s+/g, " ");
    if (texte(i.lire)) return [`${rubrique}au lieu de ${sur(texte(i.auLieuDe))}, lire ${sur(texte(i.lire))}`];
    if (texte(i.ajouter)) return rubrique || texte(i.apresLaMention) ? [`${rubrique}après la mention ${sur(texte(i.apresLaMention))}, ajouter ${sur(texte(i.ajouter))}`] : [texte(i.ajouter)];
    return [];
  });
  //    Chaque passage est une phrase à lui : une rubrique ne prête pas sa date à la suivante.
  return passages.length > 0 ? lireEcheanceEcrite(passages.map((p) => p.replace(/[.;\s]+$/, "")).join(". "), parution) : null;
}

/** Une ligne du BOAMP qui désigne d'autres avis → la suite qu'elle est, ou `null` si elle n'en est pas une que l'on suit. */
export function lireSuite(ligne: unknown): Suite | null {
  const o = objet(ligne);
  const id = texte(o.idweb);
  const cibles = [...new Set(liste(o.annonce_lie).map(texte).filter(identifiantValide))].filter((c) => c !== id);
  const parution = texte(o.dateparution).slice(0, 10);
  if (!identifiantValide(id) || cibles.length === 0 || !estUnJour(parution)) return null;

  const nature = texte(o.nature).toUpperCase();
  const etat = texte(o.etat).toUpperCase();
  // La NATURE d'abord : le rectificatif d'un avis d'attribution reste un résultat.
  // Un APPEL D'OFFRES qui en désigne un autre est la consultation REPUBLIÉE, que le BOAMP l'étiquette « RECTIFICATIF »
  // ou « INITIAL » : mesuré le 12/10/2026, les deux se comportent de même (même acheteur, même objet, neuf fois sur dix
  // parus avant la date limite de la version précédente). Les autres natures (modification d'un marché en cours,
  // transparence volontaire) ne changent rien à une réponse : elles ne sont pas suivies.
  const genre: GenreDeSuite | null = nature === "ATTRIBUTION" ? "resultat" : nature === "ANNULATION" || etat === "ANNULATION" ? "annulation" : nature === "RECTIFICATIF" || nature === "APPEL_OFFRE" ? "rectificatif" : null;
  if (!genre) return null;

  const republie = genre === "rectificatif" && nature === "APPEL_OFFRE";
  let echeance: Echeance | null = null;
  let instant: string | null = null;
  if (republie) {
    const limite = texte(o.datelimitereponse);
    instant = limite && !Number.isNaN(Date.parse(limite)) ? new Date(limite).toISOString() : null;
    const e = echeanceDe(instant, texte(o.famille));
    echeance = e.jour ? { jour: e.jour, heure: e.heure } : null;
  } else if (genre === "rectificatif") {
    echeance = echeanceDuCorps(o.donnees, parution);
    // Un avis national écrit son heure telle quelle, étiquetée UTC (`echeanceDe`) ; sans heure, la fin du jour.
    instant = echeance ? `${echeance.jour}T${echeance.heure ?? "23:59"}:00.000Z` : null;
  }

  const lien = texte(o.url_avis);
  return { id, genre, parution, cibles, echeance, instant, republie, url: /^https:\/\/www\.boamp\.fr\//.test(lien) ? lien : urlDeLAvis(id) };
}

/* ─────────────────────── Rattacher, puis conclure ─────────────────────── */

const dansLOrdre = (a: Suite, b: Suite): number => (a.parution === b.parution ? a.id.localeCompare(b.id, "fr", { numeric: true }) : a.parution < b.parution ? -1 : 1);

/**
 * Les suites de chaque avis, des plus anciennes aux plus récentes — rattachées
 * de proche en proche : le rectificatif d'un rectificatif est une suite de
 * l'avis d'origine.
 */
export function rattacher(racines: readonly string[], suites: readonly Suite[]): Map<string, Suite[]> {
  const parAvis = new Map<string, Suite[]>();
  for (const racine of new Set(racines)) {
    const chaine = new Set([racine]);
    const siennes: Suite[] = [];
    let trouve = true;
    while (trouve) {
      trouve = false;
      for (const s of suites) {
        // Une suite déjà dans la chaîne n'y rentre pas deux fois — c'est aussi ce qui écarte un doublon du portail.
        if (!chaine.has(s.id) && s.cibles.some((c) => chaine.has(c))) {
          chaine.add(s.id);
          siennes.push(s);
          trouve = true;
        }
      }
    }
    if (siennes.length > 0) parAvis.set(racine, siennes.sort(dansLOrdre));
  }
  return parAvis;
}

/** Où en est un avis, d'après ses suites. */
export interface Bilan {
  /** Le dernier rectificatif paru (hors nouvel avis paru après la clôture : voir `relance`). */
  rectificatif: Suite | null;
  /** La date limite en vigueur, quand un rectificatif l'a changée de façon lisible. */
  echeance: Echeance | null;
  /** La même, en instant (voir `Suite.instant`). */
  instant: string | null;
  /** Le rectificatif qui donne cette date. */
  source: Suite | null;
  annulation: Suite | null;
  resultat: Suite | null;
  /**
   * Le dernier avis republié APRÈS la date limite en vigueur : la consultation a
   * pu être rouverte, ou relancée autrement. Sa date n'est PAS tenue pour la
   * nouvelle date limite — rien ne dit que c'est la même réponse qu'on attend.
   */
  relance: Suite | null;
  /** Tous les avis de ce genre, pour qui doit les distinguer un à un. */
  relances: Suite[];
}

/**
 * `jourLimite` : le jour limite de l'avis d'origine (« AAAA-MM-JJ »), ou `null`
 * s'il n'en porte pas. On avance dans l'ordre des parutions, la date en vigueur
 * à la main :
 *
 *   • un rectificatif NATIONAL qui dit une date la change, quand qu'il paraisse :
 *     « la date limite est reportée au… » ne se discute pas, même paru le
 *     lendemain de l'ancienne échéance ;
 *   • un avis REPUBLIÉ pendant que la consultation est ouverte la remplace, et
 *     sa date fait foi ;
 *   • un avis republié APRÈS la date en vigueur est une réouverture ou une
 *     relance (un cas sur dix, mesuré) : il est signalé, et rien n'est déplacé.
 *
 * ⚠️  La dernière date DITE fait foi : un rectificatif plus récent qui parle
 *     d'autre chose ne la défait pas.
 */
export function bilanDesSuites(suites: readonly Suite[], jourLimite: string | null): Bilan {
  const rangees = [...suites].sort(dansLOrdre);
  const dernier = (genre: GenreDeSuite): Suite | null => rangees.filter((s) => s.genre === genre).at(-1) ?? null;
  const bilan: Bilan = { rectificatif: null, echeance: null, instant: null, source: null, annulation: dernier("annulation"), resultat: dernier("resultat"), relance: null, relances: [] };
  let enVigueur = jourLimite && estUnJour(jourLimite) ? jourLimite : null;
  for (const s of rangees) {
    if (s.genre !== "rectificatif") continue;
    if (s.republie && enVigueur !== null && s.parution > enVigueur) {
      bilan.relances.push(s);
      bilan.relance = s;
      continue;
    }
    bilan.rectificatif = s;
    if (s.echeance) {
      bilan.echeance = s.echeance;
      bilan.instant = s.instant;
      bilan.source = s;
      enVigueur = s.echeance.jour;
    }
  }
  return bilan;
}

/* ──────────────────── Ce que cela change à une annonce ──────────────────── */

export interface Renvoi {
  /** Le numéro de l'avis qui fait suite. */
  id: string;
  /** Son jour de parution, « AAAA-MM-JJ ». */
  le: string;
  url: string;
  /** Vrai quand c'est un avis COMPLET (la consultation republiée) : il a son propre dossier. */
  complet: boolean;
}

/** Ce qui est arrivé à un avis depuis sa parution, dit à l'écran. */
export interface Evolution {
  /** Le dernier rectificatif paru. */
  rectifie: Renvoi | null;
  /** Le jour limite D'AVANT, quand un rectificatif l'a changé. */
  ancienJour: string | null;
  annule: Renvoi | null;
  resultat: Renvoi | null;
  /** Un nouvel avis de la même consultation est paru après la date limite : elle a pu être rouverte. */
  relance: Renvoi | null;
  /** Les versions précédentes de cet avis, qu'il remplace : ce que l'équipe en avait décidé le suit. */
  remplace: string[];
}

const renvoi = (s: Suite | null): Renvoi | null => (s ? { id: s.id, le: s.parution, url: s.url, complet: s.republie } : null);
const RIEN: Evolution = { rectifie: null, ancienJour: null, annule: null, resultat: null, relance: null, remplace: [] };

/**
 * Une annonce telle que ses suites la laissent : sa date limite en vigueur, et
 * ce qui lui est arrivé. Sans suite ni version précédente, elle est rendue
 * telle quelle.
 *
 * ⚠️  Un rectificatif qui ne donne que le JOUR ne garde pas l'heure d'avant :
 *     rien ne dit qu'elle tient encore. L'écran dira que l'heure est sur l'avis.
 */
export function appliquerLesSuites(annonce: Annonce, suites: readonly Suite[]): Annonce {
  if (suites.length === 0 && annonce.precedents.length === 0) return annonce;
  const b = bilanDesSuites(suites, annonce.jourLimite);
  const e = b.echeance;
  const change = e !== null && (e.jour !== annonce.jourLimite || (e.heure !== null && e.heure !== annonce.heureLimite));
  return {
    ...annonce,
    ...(change ? { limite: b.instant, jourLimite: e.jour, heureLimite: e.heure ?? (e.jour === annonce.jourLimite ? annonce.heureLimite : null) } : {}),
    // Un avis qui en remplace un autre EST un avis rectifié, que le BOAMP l'étiquette ainsi ou non.
    rectificatif: annonce.rectificatif || annonce.precedents.length > 0,
    evolution: {
      rectifie: renvoi(b.rectificatif),
      ancienJour: change && e.jour !== annonce.jourLimite ? annonce.jourLimite : null,
      annule: renvoi(b.annulation),
      resultat: renvoi(b.resultat),
      relance: renvoi(b.relance),
      remplace: annonce.precedents,
    },
  };
}

/**
 * La liste telle qu'elle doit se lire une fois les suites connues :
 *
 *   • la date limite de chaque marché est celle EN VIGUEUR ;
 *   • un avis annulé n'est plus proposé ;
 *   • d'une consultation republiée, seule la dernière version reste — elle porte
 *     les numéros de celles qu'elle remplace, pour que ce que l'équipe en avait
 *     décidé la suive, et dit le jour limite d'avant quand elle le change ;
 *   • un marché dont la date en vigueur est passée sort de la liste — et un
 *     marché REPÊCHÉ (clos d'après sa propre ligne, mais repoussé) y reste.
 *
 * ⚠️  Une version en remplace une autre d'après les DEUX sources : ses propres
 *     numéros (`precedents`, lus avec la liste) et les suites. La première
 *     suffit quand les suites n'ont pas pu être lues.
 */
export function corrigerLaListe(annonces: readonly Annonce[], parAvis: ReadonlyMap<string, readonly Suite[]>, maintenant: Date): Annonce[] {
  const presentes = new Map(annonces.map((a) => [a.id, a]));
  // Qui remplace qui, parmi les annonces de la liste.
  const remplaces = new Map<string, Set<string>>();
  const noter = (nouvelle: string, ancienne: string): void => {
    if (nouvelle === ancienne || !presentes.has(nouvelle) || !presentes.has(ancienne)) return;
    remplaces.set(nouvelle, (remplaces.get(nouvelle) ?? new Set()).add(ancienne));
  };
  for (const a of annonces) for (const ancienne of a.precedents) noter(a.id, ancienne);
  // Une suite qui figure elle-même dans la liste est forcément la consultation republiée : seul un appel d'offres y entre.
  for (const [racine, suites] of parAvis) for (const s of suites) noter(s.id, racine);
  const anciennes = new Set([...remplaces.values()].flatMap((s) => [...s]));

  const aujourdHui = jourDeParis(maintenant);
  const vus = new Set<string>();
  return annonces
    .filter((a) => !anciennes.has(a.id) && !vus.has(a.id) && vus.add(a.id))
    .map((a) => {
      const corrigee = appliquerLesSuites(a, parAvis.get(a.id) ?? []);
      const siennes = [...(remplaces.get(a.id) ?? [])];
      if (siennes.length === 0) return corrigee;
      // La version la plus récente de celles qu'elle remplace dit la date d'AVANT.
      const avant = siennes.map((id) => presentes.get(id)!).sort((x, y) => (x.parution === y.parution ? x.id.localeCompare(y.id, "fr", { numeric: true }) : x.parution < y.parution ? -1 : 1)).at(-1)!;
      const evolution = corrigee.evolution ?? RIEN;
      return {
        ...corrigee,
        rectificatif: true,
        evolution: {
          ...evolution,
          rectifie: evolution.rectifie ?? { id: a.id, le: a.parution, url: a.url, complet: true },
          ancienJour: evolution.ancienJour ?? (avant.jourLimite && corrigee.jourLimite && avant.jourLimite !== corrigee.jourLimite ? avant.jourLimite : null),
          remplace: [...new Set([...evolution.remplace, ...siennes])],
        },
      };
    })
    .filter((a) => !a.evolution?.annule && (a.jourLimite === null || a.jourLimite >= aujourdHui));
}
