import "server-only";

import { coutPages } from "@/config/llm-pricing";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur, RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import {
  dossiersOuverts,
  noterFichierLu,
  noterRegards,
  ouvrirDossier,
  type DossierOuvert,
  type IssueDOuverture,
} from "@/lib/dossiers/depot";
import { dossierOuvertContenant, garderCeuxDeLEnclos } from "@/lib/dossiers/enclos";
import { FichierTropGros, SansContenu, identifiantPlausible, type Element, type Explorateur } from "@/lib/dossiers/explorateur";
import { EXPORTS, explorateurGoogle } from "@/lib/dossiers/google";
import { LectureImpossible, lireFichier, natureDuFichier, type FichierLu, type MotifDIllisibilite, type NatureDeFichier, type Ocr } from "@/lib/dossiers/lecture";
import { explorateurMicrosoft } from "@/lib/dossiers/microsoft";
import { dossiersOuvertsA, fournisseursDeDossiers, lecturePermise } from "@/lib/dossiers/ouverture";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { clientGraph } from "@/lib/microsoft365/graph";
import { ExtractionError, MODELE_LECTURE_PDF, extraire } from "@/lib/onboarding/extraction";
import { consumeRateLimit } from "@/lib/rate-limit";

/**
 * Ce que l'assistant et l'écran FONT dans les dossiers d'une personne.
 *
 * ── Deux appelants, deux régimes ────────────────────────────────────────────
 *
 *   • l'ASSISTANT (`lib/atelier/outils/dossiers.ts`) cherche, liste et lit —
 *     toujours sous l'enclos : rien ne lui est rendu qui ne soit sous un
 *     dossier coché, et l'identifiant qu'il fournit n'est jamais cru ;
 *   • la PERSONNE, sur l'écran des connecteurs, parcourt son propre stockage
 *     pour choisir quoi cocher (`parcourir`, `ouvrir`). Sans enclos — c'est
 *     chez elle, et c'est elle qui regarde — mais rien de ce parcours n'est
 *     gardé, ni montré à qui que ce soit d'autre.
 *
 * ── Les conditions, relues à CHAQUE geste ───────────────────────────────────
 *
 *   1. la lecture est ouverte à l'espace, chez ce fournisseur ;
 *   2. la personne y a coché au moins un dossier (`dossiers_ouverts`) ;
 *   3. son compte relié porte de quoi lire.
 *
 * Aucune n'est mise en cache : refermer un dossier vaut à l'appel suivant.
 *
 * ⚠️  Rien de ce qui est lu n'est écrit ici — ni en base, ni dans un journal.
 *     Les seules traces sont une date et un compteur (`depot.ts`), et le coût
 *     des pages lues par le service de lecture.
 */

export type MotifDeRefus =
  /** Aucun dossier n'est ouvert — ou la fonction n'est pas ouverte à l'espace. */
  | "rien_d_ouvert"
  /** La liaison du compte est absente ou rompue. */
  | "a_relier"
  /** Le compte ne porte pas — ou plus — de quoi lire. */
  | "autorisation"
  /** Le fournisseur ne répond pas, ou c'est chez nous. Rien à demander à la personne. */
  | "indisponible"
  /**
   * L'élément n'existe pas — OU il n'est pas sous un dossier ouvert. Le même
   * mot pour les deux, et c'est voulu : les distinguer dirait à l'assistant
   * qu'il y a quelque chose à voir hors de l'enclos.
   */
  | "introuvable"
  | "pas_un_dossier"
  | "pas_un_fichier"
  /** Trop volumineux pour être téléchargé. */
  | "trop_gros"
  /** La limite de lectures de la journée est atteinte. */
  | "limite"
  | MotifDIllisibilite;

export class RefusDesDossiers extends Error {
  readonly motif: MotifDeRefus;
  readonly fournisseur: Fournisseur | null;
  /** Ce que le service de lecture a dit, quand c'est lui. */
  readonly detail: string | null;
  constructor(motif: MotifDeRefus, fournisseur: Fournisseur | null = null, detail: string | null = null) {
    super(`Dossiers : ${motif}.`);
    this.name = "RefusDesDossiers";
    this.motif = motif;
    this.fournisseur = fournisseur;
    this.detail = detail;
  }
}

/** Ce qu'on accepte de télécharger, par nature. Un classeur est une archive : ce qu'il déploie en mémoire n'a rien à voir avec son poids. */
export const TAILLE_MAX: Readonly<Record<NatureDeFichier, number>> = {
  pdf: 8 * 1024 * 1024,
  word: 8 * 1024 * 1024,
  tableur: 4 * 1024 * 1024,
  csv: 4 * 1024 * 1024,
  texte: 4 * 1024 * 1024,
};

/** Résultats rendus par une recherche, au plus. */
export const RESULTATS_MAX = 15;
/** Éléments rendus pour le contenu d'un dossier, au plus. */
export const CONTENU_MAX = 60;
/** Sous-dossiers montrés à l'écran pour un dossier, au plus. */
export const SOUS_DOSSIERS_MAX = 200;

export interface Session {
  tenantId: string;
  userId: string;
}

/** Tout ce par quoi ce module touche au monde — remplacé dans les essais, jamais en service. */
export interface MoyensDesDossiers {
  /** Les fournisseurs chez qui la lecture est ouverte à l'espace. */
  fournisseurs(tenantId: string): Promise<Fournisseur[]>;
  ouvertA(fournisseur: Fournisseur, tenantId: string): Promise<boolean>;
  /** Les dossiers que la personne a ouverts chez ce fournisseur. */
  ouverts(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<DossierOuvert[]>;
  /** Un jeton utilisable pour SON compte, et ce qu'il porte. */
  jeton(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<{ jeton: string; portees: string[] }>;
  explorateur(fournisseur: Fournisseur, jeton: string): Explorateur;
  regards(tenantId: string, userId: string, ids: readonly string[]): Promise<void>;
  fichierLu(tenantId: string, userId: string, id: string): Promise<void>;
  /** Enregistre un dossier que la personne ouvre — une fois constaté chez le fournisseur. */
  enregistrer(tenantId: string, userId: string, fournisseur: Fournisseur, o: { dossier: string; nom: string }): Promise<IssueDOuverture>;
  ocr: Ocr;
  /** Le frein d'un geste qui coûte : vrai s'il peut avoir lieu. */
  frein(nom: "dossiersLecture" | "dossiersPdf", userId: string): Promise<boolean>;
  /** Les pages qu'une lecture vient de coûter. */
  compter(tenantId: string, userId: string, pages: number): void;
}

const enTampon = (octets: Uint8Array) => Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength);

export const MOYENS_REELS: MoyensDesDossiers = {
  fournisseurs: fournisseursDeDossiers,
  ouvertA: dossiersOuvertsA,
  ouverts: dossiersOuverts,
  jeton: async (tenantId, userId, fournisseur) => {
    const { jeton, portees } = await jetonValide(tenantId, userId, fournisseur);
    return { jeton, portees };
  },
  explorateur: (fournisseur, jeton) => (fournisseur === "google" ? explorateurGoogle(jeton) : explorateurMicrosoft(clientGraph(jeton))),
  regards: noterRegards,
  fichierLu: noterFichierLu,
  enregistrer: ouvrirDossier,
  ocr: async (octets, nom, pages) => {
    // Le lecteur aiguille sur l'extension : un PDF sans « .pdf » dans son nom en reçoit une.
    const lu = await extraire(enTampon(octets), /\.pdf$/i.test(nom) ? nom : `${nom}.pdf`, { pages });
    return { texte: lu.texte, pagesTraitees: lu.pagesLues ?? pages.length };
  },
  frein: async (nom, userId) => (await consumeRateLimit(nom, userId)).allowed,
  compter: (tenantId, userId, pages) => {
    // La lecture d'un PDF se paie à la page, hors des appels au modèle : comptée ici.
    void recordServiceUsage({
      tenantId,
      userId,
      feature: "dossiers",
      provider: "mistral",
      model: MODELE_LECTURE_PDF,
      cost: coutPages(MODELE_LECTURE_PDF, pages),
    });
  },
};

/** Ce qu'une erreur veut dire pour la personne. Jamais le texte d'un fournisseur. */
export function motifDe(err: unknown): MotifDeRefus {
  if (err instanceof RefusDesDossiers) return err.motif;
  if (err instanceof LiaisonInutilisable) return err.nature === "accord" ? "autorisation" : "a_relier";
  if (err instanceof RefusDeJeton) return "indisponible";
  if (err instanceof ErreurDeFournisseur) {
    if (err.nature === "jeton") return "a_relier";
    if (err.nature === "droit") return "autorisation";
    if (err.nature === "absent") return "introuvable";
    return "indisponible";
  }
  if (err instanceof FichierTropGros) return "trop_gros";
  if (err instanceof SansContenu) return "format";
  if (err instanceof LectureImpossible) return err.motif;
  return "indisponible";
}

/** L'erreur, dans notre vocabulaire. Une erreur inattendue est journalisée par son NOM — jamais par son contenu. */
function refus(err: unknown, fournisseur: Fournisseur): RefusDesDossiers {
  if (err instanceof RefusDesDossiers) return err;
  const connue =
    err instanceof LiaisonInutilisable ||
    err instanceof RefusDeJeton ||
    err instanceof ErreurDeFournisseur ||
    err instanceof FichierTropGros ||
    err instanceof SansContenu ||
    err instanceof LectureImpossible;
  if (!connue) console.error(`[dossiers] ${fournisseur} : erreur inattendue`, err instanceof Error ? err.name : "erreur");
  return new RefusDesDossiers(motifDe(err), fournisseur, err instanceof LectureImpossible ? err.detail : null);
}

interface Acces {
  fournisseur: Fournisseur;
  explorateur: Explorateur;
  /** Les dossiers ouverts, par leur identifiant chez le fournisseur. */
  ouverts: Map<string, DossierOuvert>;
}

/** De quoi travailler chez ce fournisseur — ou `null` si la personne n'y a rien ouvert. */
async function accesChez(session: Session, fournisseur: Fournisseur, moyens: MoyensDesDossiers): Promise<Acces | null> {
  const lignes = await moyens.ouverts(session.tenantId, session.userId, fournisseur);
  // Rien d'ouvert : le jeton n'est même pas demandé.
  if (lignes.length === 0) return null;
  const { jeton, portees } = await moyens.jeton(session.tenantId, session.userId, fournisseur);
  // ⚠️  Relu dans ce que le jeton PORTE : des dossiers cochés ne valent rien si
  //     l'autorisation de lire a été reprise depuis.
  if (!lecturePermise(fournisseur, portees)) throw new RefusDesDossiers("autorisation", fournisseur);
  return { fournisseur, explorateur: moyens.explorateur(fournisseur, jeton), ouverts: new Map(lignes.map((d) => [d.dossier, d])) };
}

/** La trace est notée au mieux : une base qui tousse ne doit pas priver la personne de ce qui vient d'être lu. */
async function auMieux(note: Promise<void>): Promise<void> {
  await note.catch((err) => console.error("[dossiers] trace non notée", err instanceof Error ? err.name : "erreur"));
}

// ── Ce que l'assistant fait ─────────────────────────────────────────────────

export interface Trouve {
  fournisseur: Fournisseur;
  element: Element;
  /** Le dossier ouvert qui le contient. */
  dans: DossierOuvert;
}

export interface ResultatDeRecherche {
  trouves: Trouve[];
  /** Il y en avait davantage. */
  tronque: boolean;
  /** Tous les sous-dossiers n'ont pas pu être explorés. */
  partiel: boolean;
  /** Les dossiers où l'on a cherché. */
  ouverts: Array<{ fournisseur: Fournisseur; nom: string }>;
  /** Les stockages où l'on n'a PAS pu chercher, et pourquoi. */
  ecartes: Array<{ fournisseur: Fournisseur; motif: MotifDeRefus }>;
}

/**
 * Cherche dans les dossiers ouverts de la personne, chez tous ses fournisseurs.
 *
 * @throws RefusDesDossiers quand on n'a pu chercher NULLE PART.
 */
export async function chercherDansLesDossiers(
  session: Session,
  recherche: string,
  limite: number = RESULTATS_MAX,
  moyens: MoyensDesDossiers = MOYENS_REELS,
): Promise<ResultatDeRecherche> {
  const max = Math.max(1, Math.min(RESULTATS_MAX, Math.floor(limite) || RESULTATS_MAX));
  const rendu: ResultatDeRecherche = { trouves: [], tronque: false, partiel: false, ouverts: [], ecartes: [] };

  for (const fournisseur of await moyens.fournisseurs(session.tenantId)) {
    try {
      const acces = await accesChez(session, fournisseur, moyens);
      if (!acces) continue;
      const lu = await acces.explorateur.chercher([...acces.ouverts.keys()], recherche, max);
      // ⚠️  Chaque résultat est RESITUÉ avant d'être rendu : la recherche du
      //     fournisseur n'est pas ce qui tient l'enclos.
      const gardes = await garderCeuxDeLEnclos(acces.explorateur, new Set(acces.ouverts.keys()), lu.elements);
      for (const g of gardes) rendu.trouves.push({ fournisseur, element: g.element, dans: acces.ouverts.get(g.dans) as DossierOuvert });
      rendu.tronque ||= lu.tronque;
      rendu.partiel ||= lu.partiel;
      for (const d of acces.ouverts.values()) rendu.ouverts.push({ fournisseur, nom: d.nom });
      await auMieux(moyens.regards(session.tenantId, session.userId, [...acces.ouverts.values()].map((d) => d.id)));
    } catch (err) {
      rendu.ecartes.push({ fournisseur, motif: refus(err, fournisseur).motif });
    }
  }

  if (rendu.ouverts.length === 0) {
    // On n'a cherché nulle part : ce que la personne doit faire d'abord, ou « rien d'ouvert ».
    const premier = rendu.ecartes[0];
    throw new RefusDesDossiers(premier?.motif ?? "rien_d_ouvert", premier?.fournisseur ?? null);
  }
  if (rendu.trouves.length > max) {
    rendu.trouves = rendu.trouves.slice(0, max);
    rendu.tronque = true;
  }
  return rendu;
}

/** Les dossiers que la personne a ouverts, tous fournisseurs confondus — lus dans NOTRE base, sans rien demander au fournisseur. */
export async function dossiersDeLaPersonne(
  session: Session,
  moyens: MoyensDesDossiers = MOYENS_REELS,
): Promise<Array<{ fournisseur: Fournisseur; dossier: DossierOuvert }>> {
  const rendu: Array<{ fournisseur: Fournisseur; dossier: DossierOuvert }> = [];
  for (const fournisseur of await moyens.fournisseurs(session.tenantId)) {
    for (const dossier of await moyens.ouverts(session.tenantId, session.userId, fournisseur)) rendu.push({ fournisseur, dossier });
  }
  return rendu;
}

export interface Reference {
  fournisseur: Fournisseur;
  id: string;
}

/**
 * L'élément que désigne cette référence, s'il est SOUS un dossier ouvert.
 *
 * @throws RefusDesDossiers « introuvable » — qu'il n'existe pas ou qu'il soit ailleurs.
 */
async function situer(session: Session, ref: Reference, moyens: MoyensDesDossiers): Promise<{ acces: Acces; element: Element; dans: DossierOuvert }> {
  if (!identifiantPlausible(ref.id) || !(await moyens.ouvertA(ref.fournisseur, session.tenantId))) {
    throw new RefusDesDossiers("introuvable", ref.fournisseur);
  }
  let acces: Acces | null;
  try {
    acces = await accesChez(session, ref.fournisseur, moyens);
  } catch (err) {
    throw refus(err, ref.fournisseur);
  }
  if (!acces) throw new RefusDesDossiers("introuvable", ref.fournisseur);
  try {
    const element = await acces.explorateur.element(ref.id);
    if (!element) throw new RefusDesDossiers("introuvable", ref.fournisseur);
    const dans = await dossierOuvertContenant(acces.explorateur, new Set(acces.ouverts.keys()), element);
    const ouvert = dans === null ? undefined : acces.ouverts.get(dans);
    if (!ouvert) throw new RefusDesDossiers("introuvable", ref.fournisseur);
    return { acces, element, dans: ouvert };
  } catch (err) {
    throw refus(err, ref.fournisseur);
  }
}

export interface ContenuDeDossier {
  fournisseur: Fournisseur;
  dossier: Element;
  dans: DossierOuvert;
  elements: Element[];
  tronque: boolean;
}

/** Le contenu d'un dossier — s'il est un dossier ouvert, ou sous l'un d'eux. */
export async function contenuDUnDossier(session: Session, ref: Reference, moyens: MoyensDesDossiers = MOYENS_REELS): Promise<ContenuDeDossier> {
  const { acces, element, dans } = await situer(session, ref, moyens);
  if (element.genre !== "dossier") throw new RefusDesDossiers("pas_un_dossier", ref.fournisseur);
  try {
    // Les enfants d'un dossier de l'enclos sont dans l'enclos : pas de remontée par enfant.
    const lu = await acces.explorateur.contenu(element.id, CONTENU_MAX);
    await auMieux(moyens.regards(session.tenantId, session.userId, [dans.id]));
    return { fournisseur: ref.fournisseur, dossier: element, dans, elements: lu.elements, tronque: lu.tronque };
  } catch (err) {
    throw refus(err, ref.fournisseur);
  }
}

export interface LectureDeFichier {
  fournisseur: Fournisseur;
  element: Element;
  dans: DossierOuvert;
  lu: FichierLu;
}

/**
 * Lit une tranche d'un fichier — s'il est sous un dossier ouvert.
 *
 * L'ordre des refus est voulu : ce qui ne coûte rien d'abord (où il se trouve,
 * ce qu'il est, ce qu'il pèse), le frein ensuite, le téléchargement en dernier.
 * Un fichier qu'on ne sait pas lire n'est ni téléchargé, ni compté.
 */
export async function lireUnFichier(
  session: Session,
  ref: Reference,
  partie: number = 1,
  moyens: MoyensDesDossiers = MOYENS_REELS,
): Promise<LectureDeFichier> {
  const { acces, element, dans } = await situer(session, ref, moyens);
  if (element.genre !== "fichier") throw new RefusDesDossiers("pas_un_fichier", ref.fournisseur);

  // Un document Google se lit par son export : c'est l'extension de l'export qui dit comment.
  const exporte = element.type ? EXPORTS[element.type] : undefined;
  const nature = natureDuFichier(exporte ? `${element.nom}${exporte.extension}` : element.nom, exporte ? exporte.type : element.type);
  if (!nature) throw new RefusDesDossiers("format", ref.fournisseur);
  // La taille d'un document Google est celle de l'original, pas de son export : Google borne l'export lui-même.
  if (!exporte && element.taille !== null && element.taille > TAILLE_MAX[nature]) throw new RefusDesDossiers("trop_gros", ref.fournisseur);

  if (!(await moyens.frein("dossiersLecture", session.userId))) throw new RefusDesDossiers("limite", ref.fournisseur);
  if (nature === "pdf" && !(await moyens.frein("dossiersPdf", session.userId))) throw new RefusDesDossiers("limite", ref.fournisseur);

  try {
    const fichier = await acces.explorateur.telecharger(element, TAILLE_MAX[nature]);
    const ocr: Ocr = async (octets, nom, pages) => {
      try {
        return await moyens.ocr(octets, nom, pages);
      } catch (err) {
        if (err instanceof LectureImpossible) throw err;
        throw new LectureImpossible("service", err instanceof ExtractionError ? err.message : null);
      }
    };
    const lu = await lireFichier(fichier, partie, ocr);
    if (lu.pagesPayees > 0) moyens.compter(session.tenantId, session.userId, lu.pagesPayees);
    // Le compteur dit combien de FICHIERS ont été lus : la suite d'un fichier n'en est pas un de plus.
    await auMieux(partie === 1 ? moyens.fichierLu(session.tenantId, session.userId, dans.id) : moyens.regards(session.tenantId, session.userId, [dans.id]));
    return { fournisseur: ref.fournisseur, element, dans, lu };
  } catch (err) {
    throw refus(err, ref.fournisseur);
  }
}

// ── Ce que la personne fait, sur l'écran où elle coche ──────────────────────

/** De quoi parcourir SON stockage : la fonction ouverte à son espace, son compte relié, et de quoi lire. */
async function explorateurDeLaPersonne(session: Session, fournisseur: Fournisseur, moyens: MoyensDesDossiers): Promise<Explorateur> {
  if (!(await moyens.ouvertA(fournisseur, session.tenantId))) throw new RefusDesDossiers("rien_d_ouvert", fournisseur);
  try {
    const { jeton, portees } = await moyens.jeton(session.tenantId, session.userId, fournisseur);
    if (!lecturePermise(fournisseur, portees)) throw new RefusDesDossiers("autorisation", fournisseur);
    return moyens.explorateur(fournisseur, jeton);
  } catch (err) {
    throw refus(err, fournisseur);
  }
}

/**
 * Les sous-dossiers d'un dossier de la personne — ou de la racine de son
 * stockage — pour l'écran où elle choisit quoi ouvrir.
 *
 * ⚠️  Des noms de dossiers, et rien d'autre : aucun fichier n'est listé ici.
 */
export async function parcourir(
  session: Session,
  fournisseur: Fournisseur,
  dans: string | null,
  moyens: MoyensDesDossiers = MOYENS_REELS,
): Promise<{ dossiers: Array<{ id: string; nom: string }>; tronque: boolean }> {
  if (dans !== null && !identifiantPlausible(dans)) throw new RefusDesDossiers("introuvable", fournisseur);
  const explorateur = await explorateurDeLaPersonne(session, fournisseur, moyens);
  try {
    const lu = await explorateur.sousDossiers(dans, SOUS_DOSSIERS_MAX);
    return { dossiers: lu.elements.map((e) => ({ id: e.id, nom: e.nom })), tronque: lu.tronque };
  } catch (err) {
    throw refus(err, fournisseur);
  }
}

export type IssueDeLOuverture = IssueDOuverture | "introuvable" | "racine";

/**
 * La personne ouvre un dossier à son assistant.
 *
 * ⚠️  Le dossier est RELU chez le fournisseur avant d'être enregistré : c'est
 *     ce qui prouve qu'il existe dans SON stockage, que c'en est bien un, et
 *     ce qui donne son nom — jamais celui qu'un navigateur aurait envoyé.
 *
 * ⚠️  La racine ne se coche pas. Ouvrir tout un stockage n'est pas un choix de
 *     dossiers, et un élément sans parent peut aussi être un dossier que
 *     quelqu'un d'autre a partagé : ce n'est pas le sien.
 */
export async function ouvrir(
  session: Session,
  fournisseur: Fournisseur,
  dossier: string,
  moyens: MoyensDesDossiers = MOYENS_REELS,
): Promise<{ issue: IssueDeLOuverture; nom: string }> {
  if (!identifiantPlausible(dossier)) return { issue: "introuvable", nom: "" };
  const explorateur = await explorateurDeLaPersonne(session, fournisseur, moyens);
  let element: Element | null;
  try {
    element = await explorateur.element(dossier);
  } catch (err) {
    throw refus(err, fournisseur);
  }
  if (!element || element.genre !== "dossier") return { issue: "introuvable", nom: "" };
  if (!element.parent) return { issue: "racine", nom: element.nom };
  return { issue: await moyens.enregistrer(session.tenantId, session.userId, fournisseur, { dossier: element.id, nom: element.nom }), nom: element.nom };
}
