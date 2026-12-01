import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";

import { planAllows, type PlanId } from "@/config/plans";
import { coutPages } from "@/config/llm-pricing";
import { espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { LectureImpossible } from "@/lib/dossiers/lecture";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { ExtractionError, MODELE_LECTURE_PDF, extraireImage, lirePagesPdf } from "@/lib/onboarding/extraction";
import { consumeRateLimit } from "@/lib/rate-limit";
import { DEPOT_REEL, VOLUME_REEL, type DepotDesDocuments, type DocumentEntreprise, type VolumeDesOriginaux } from "./depot";
import { AUCUN_DOSSIER, DOSSIERS_REELS, type DepotDesDossiers, type Membre } from "./depot-dossiers";
import {
  DOSSIERS_MAX,
  dossiersVisibles,
  documentVisible,
  nomDeDossier,
  refusDePlacement,
  type Dossier,
} from "./dossiers";
import { lireDocument, pagesAnnoncees, type LecteursPayants } from "./lecture";
import {
  DOCUMENTS_MAX,
  PAGES_OCR_PAR_MOIS,
  PAGES_PAR_FICHIER_MAX,
  TAILLE_MAX,
  decouperEnPassages,
  etatAffiche,
  moisDe,
  natureDuDocument,
  nomPropre,
  refusDeFormat,
  tiersParDefaut,
  type EtatDeDocument,
  type NatureDeDocument,
} from "./regles";

/**
 * Les Documents d'entreprise, du point de vue de la personne : voir, déposer,
 * retirer, retélécharger (`docs/documents-entreprise.md`, lot 1).
 *
 * ── Qui peut quoi ───────────────────────────────────────────────────────────
 *
 *   • VOIR la liste, et retélécharger un original : tout membre de l'espace.
 *     Les documents servent aux assistants de tous (décision Q3) ; cacher la
 *     liste à ceux dont l'assistant les lit serait absurde.
 *   • DÉPOSER, REMPLACER, RETIRER : le Dirigeant seul. Contrôlé ICI, côté
 *     serveur — l'écran ne fait que ne pas montrer les boutons.
 *
 * ── Fermée par défaut ───────────────────────────────────────────────────────
 *
 * Il faut le forfait (`documents`, Pro Business) ET le réglage
 * `DOCUMENTS_ENTREPRISE_ESPACES` — même grammaire que les autres ouvertures :
 * vide = personne, des identifiants d'entreprise = elles, `*` = tous. Le socle
 * part ainsi en production éteint, et s'ouvre quand les assistants savent lire
 * ce qu'on y dépose.
 *
 * ── Rien ne se paie avant que tout soit vérifié ─────────────────────────────
 *
 * Format, taille, doublon, nombre de documents, pages du mois : tout est jugé
 * AVANT d'écrire quoi que ce soit, et la lecture — qui seule se paie — part
 * après la réponse (`after`), un PDF de 400 pages ne tenant pas dans une
 * requête.
 */

/** Un refus, écrit pour la personne. */
export class RefusDeDocument extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "RefusDeDocument";
    this.status = status;
  }
}

export interface Lecteur {
  tenantId: string;
  userId: string;
  plan: PlanId;
  isManager: boolean;
}

export interface MoyensDesDocuments {
  depot: DepotDesDocuments;
  /** Les dossiers (migration 095) ; absent : une entreprise sans dossiers. */
  dossiers?: DepotDesDossiers;
  volume: VolumeDesOriginaux;
  lecteurs: LecteursPayants;
  /** La fonction est-elle ouverte à cet espace (le réglage) ? */
  ouvertA(tenantId: string): boolean;
  /** Le frein d'un dépôt : vrai s'il peut avoir lieu. */
  frein(userId: string): Promise<boolean>;
  /** Les pages qu'une lecture vient de coûter. */
  compter(tenantId: string, userId: string, pages: number): void;
  /** Fait le travail après la réponse. */
  ensuite(travail: () => Promise<void>): void;
  maintenant(): Date;
}

export const MOYENS_REELS: MoyensDesDocuments = {
  depot: DEPOT_REEL,
  dossiers: DOSSIERS_REELS,
  volume: VOLUME_REEL,
  lecteurs: {
    pagesPdf: (octets, nom, pages) => lirePagesPdf(octets, nom, pages),
    image: async (octets, nom) => {
      const lu = await extraireImage(octets, nom);
      return { texte: lu.texte, pages: lu.pagesLues ?? 1 };
    },
  },
  ouvertA: (tenantId) => espaceOuvert(tenantId, process.env.DOCUMENTS_ENTREPRISE_ESPACES),
  frein: async (userId) => (await consumeRateLimit("documentsDepot", userId)).allowed,
  compter: (tenantId, userId, pages) => {
    // La lecture se paie à la page, hors des appels au modèle : comptée ici.
    void recordServiceUsage({
      tenantId,
      userId,
      feature: "documents",
      provider: "mistral",
      model: MODELE_LECTURE_PDF,
      cost: coutPages(MODELE_LECTURE_PDF, pages),
    });
  },
  ensuite: (travail) =>
    after(() => travail().catch((err: unknown) => console.error("[documents] lecture interrompue", err))),
  maintenant: () => new Date(),
};

/** La fonction est-elle là pour cette personne — forfait ET ouverture ? */
export function documentsOuverts(l: Pick<Lecteur, "tenantId" | "plan">, moyens: Pick<MoyensDesDocuments, "ouvertA">): boolean {
  return planAllows(l.plan, "documents") && moyens.ouvertA(l.tenantId);
}

function exigerOuverture(l: Lecteur, moyens: MoyensDesDocuments): void {
  if (!planAllows(l.plan, "documents")) {
    throw new RefusDeDocument("Les Documents d'entreprise sont compris dans le forfait Pro Business.", 403);
  }
  if (!moyens.ouvertA(l.tenantId)) throw new RefusDeDocument("Les Documents d'entreprise ne sont pas encore ouverts à votre espace.", 403);
}

function exigerDirigeant(l: Lecteur): void {
  if (!l.isManager) throw new RefusDeDocument("Seul le Dirigeant dépose et retire les documents de l'entreprise.", 403);
}

/** Ce que l'écran montre d'un document. Jamais son chemin sur le volume. */
export interface DocumentAffiche {
  id: string;
  nom: string;
  nature: NatureDeDocument;
  octets: number;
  etat: EtatDeDocument;
  motif: string | null;
  pages: number | null;
  pagesLues: number;
  caracteres: number;
  tiers: boolean;
  dossierId: string | null;
  deposePar: string | null;
  deposeLe: string;
}

export function pourEcran(d: DocumentEntreprise, maintenant: Date): DocumentAffiche {
  const { etat, motif } = etatAffiche(d.etat, d.motif, d.majLe, maintenant);
  return {
    id: d.id,
    nom: d.nom,
    nature: d.nature,
    octets: d.octets,
    etat,
    motif,
    pages: d.pages,
    pagesLues: d.pagesLues,
    caracteres: d.caracteres,
    tiers: d.tiers,
    dossierId: d.dossierId ?? null,
    deposePar: d.deposePar,
    deposeLe: d.deposeLe.toISOString(),
  };
}

/** Un dossier tel que l'écran le montre. Les accès ne sont dits qu'au Dirigeant. */
export interface DossierAffiche {
  id: string;
  parentId: string | null;
  nom: string;
  restreint: boolean;
  acces?: string[];
}

export interface EtatDesDocuments {
  documents: DocumentAffiche[];
  dossiers: DossierAffiche[];
  /** Les membres de l'entreprise, pour régler les accès — au Dirigeant seul. */
  membres?: Membre[];
  quota: { documents: number; documentsMax: number; pagesDuMois: number; pagesMax: number };
  peutDeposer: boolean;
}

const dossiersDe = (moyens: MoyensDesDocuments) => moyens.dossiers ?? AUCUN_DOSSIER;

export async function etatDesDocuments(l: Lecteur, moyens: MoyensDesDocuments = MOYENS_REELS): Promise<EtatDesDocuments> {
  exigerOuverture(l, moyens);
  const maintenant = moyens.maintenant();
  const [documents, pagesDuMois, dossiers, membres] = await Promise.all([
    moyens.depot.lister(l.tenantId),
    moyens.depot.pagesDuMois(l.tenantId, moisDe(maintenant)),
    dossiersDe(moyens).lister(l.tenantId),
    l.isManager ? dossiersDe(moyens).membres(l.tenantId) : Promise.resolve(undefined),
  ]);
  // Ce que la personne ne voit pas n'arrive pas au navigateur : ni le
  // dossier, ni ses documents, ni leur nom.
  const visibles = dossiersVisibles(dossiers, l);
  return {
    documents: documents.filter((d) => documentVisible(d.dossierId, visibles)).map((d) => pourEcran(d, maintenant)),
    dossiers: dossiers
      .filter((d) => visibles === null || visibles.has(d.id))
      .map((d) => ({ id: d.id, parentId: d.parentId, nom: d.nom, restreint: d.restreint, ...(l.isManager ? { acces: [...d.acces] } : {}) })),
    ...(membres ? { membres } : {}),
    quota: { documents: documents.length, documentsMax: DOCUMENTS_MAX, pagesDuMois, pagesMax: PAGES_OCR_PAR_MOIS },
    peutDeposer: l.isManager,
  };
}

const nombre = (n: number) => n.toLocaleString("fr-FR");

/**
 * Dépose un document : vérifie tout, range l'original, et confie la lecture à
 * l'après-réponse.
 *
 * Un document du MÊME NOM est remplacé — mais seulement une fois le nouveau
 * lu : s'il est illisible, l'ancien reste en service.
 *
 * @throws RefusDeDocument
 */
export async function deposer(
  l: Lecteur,
  fichier: { nom: unknown; type: unknown; octets: Buffer; tiers?: boolean; dossierId?: string | null },
  moyens: MoyensDesDocuments = MOYENS_REELS,
): Promise<DocumentAffiche> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);

  const nom = nomPropre(fichier.nom);
  const nature = natureDuDocument(nom);
  if (!nature) throw new RefusDeDocument(refusDeFormat(nom));
  if (fichier.octets.length === 0) throw new RefusDeDocument(`« ${nom} » est vide.`);
  if (fichier.octets.length > TAILLE_MAX) throw new RefusDeDocument(`« ${nom} » dépasse 20 Mo.`);
  // Le type annoncé par le navigateur : gardé s'il en a la forme et tient dans la colonne (120).
  const type =
    typeof fichier.type === "string" && fichier.type.length <= 120 && /^[\w.+-]+\/[\w.+-]+$/.test(fichier.type)
      ? fichier.type
      : "application/octet-stream";

  const empreinte = createHash("sha256").update(fichier.octets).digest("hex");
  const doublon = await moyens.depot.parEmpreinte(l.tenantId, empreinte);
  if (doublon) throw new RefusDeDocument(`Ce fichier est déjà déposé, sous le nom « ${doublon.nom} ».`, 409);

  const dossierId = fichier.dossierId ?? null;
  if (dossierId) {
    const dossiers = await dossiersDe(moyens).lister(l.tenantId);
    if (!dossiers.some((d) => d.id === dossierId)) throw new RefusDeDocument("Ce dossier n'existe plus.", 404);
  }
  const remplaces = await moyens.depot.parNom(l.tenantId, nom, dossierId);
  const presents = await moyens.depot.compter(l.tenantId);
  if (presents - remplaces.length >= DOCUMENTS_MAX) {
    throw new RefusDeDocument(`Votre entreprise a déposé ${nombre(DOCUMENTS_MAX)} documents, le maximum. Retirez-en un pour en ajouter un autre.`, 409);
  }

  // Les pages du mois : jugées sur ce que le document ANNONCE, avant de payer.
  const annoncees = pagesAnnoncees(nature, fichier.octets);
  const payantes = nature === "pdf" ? Math.min(annoncees ?? 1, PAGES_PAR_FICHIER_MAX) : nature === "image" ? 1 : 0;
  if (payantes > 0) {
    const maintenant = moyens.maintenant();
    const lues = await moyens.depot.pagesDuMois(l.tenantId, moisDe(maintenant));
    if (lues + payantes > PAGES_OCR_PAR_MOIS) {
      throw new RefusDeDocument(
        `Ce mois-ci, ${nombre(lues)} pages ont déjà été lues sur ${nombre(PAGES_OCR_PAR_MOIS)}, et « ${nom} » en demande ${nombre(payantes)}. ` +
          "Le compteur repart le premier du mois ; un fichier Word, Excel ou texte ne consomme pas de pages.",
        409,
      );
    }
  }

  if (!(await moyens.frein(l.userId))) throw new RefusDeDocument("Beaucoup de documents ont été déposés aujourd'hui. Réessayez demain.", 429);

  const id = randomUUID();
  const chemin = `${l.tenantId}/${id}`;
  // L'original d'abord : une ligne sans fichier serait un document qu'on ne
  // pourrait ni lire ni retélécharger.
  await moyens.volume.ecrire(chemin, fichier.octets);
  try {
    await moyens.depot.creer(l.tenantId, {
      id, nom, nature, type, octets: fichier.octets.length, empreinte, chemin, pages: annoncees,
      // Non dit par l'écran : le défaut de la nature (§ 3.4) — une image, un PDF viennent souvent d'ailleurs.
      tiers: typeof fichier.tiers === "boolean" ? fichier.tiers : tiersParDefaut(nature),
      deposePar: l.userId,
      dossierId,
    });
  } catch (err) {
    await moyens.volume.effacer(chemin);
    // Deux dépôts simultanés du même fichier : la contrainte d'unicité tranche.
    if ((err as { code?: string }).code === "23505") throw new RefusDeDocument("Ce fichier est déjà déposé.", 409);
    throw err;
  }

  moyens.ensuite(() => lireEtIndexer(l.tenantId, l.userId, id, remplaces, moyens));

  const cree = await moyens.depot.un(l.tenantId, id);
  if (!cree) throw new Error("Document déposé introuvable.");
  return pourEcran(cree, moyens.maintenant());
}

/** Ce qu'un échec de lecture veut dire pour la personne. */
function motifDeLecture(err: unknown): string {
  if (err instanceof LectureImpossible) {
    if (err.motif === "vide") return "Aucun texte n'a été trouvé dans ce document.";
    if (err.motif === "service") return err.detail ?? "Le service de lecture n'a pas abouti. Retirez-le et déposez-le à nouveau.";
    return "Ce fichier est abîmé, protégé par un mot de passe, ou n'est pas ce que son nom annonce.";
  }
  if (err instanceof ExtractionError) return err.message;
  return "Ce document n'a pas pu être lu. Retirez-le et déposez-le à nouveau.";
}

/**
 * Lit un document déposé, en garde les passages, puis retire ceux qu'il
 * remplace. Ne lève pas : un échec est ÉCRIT sur le document.
 */
export async function lireEtIndexer(
  tenantId: string,
  userId: string,
  id: string,
  remplaces: readonly string[],
  moyens: MoyensDesDocuments,
): Promise<void> {
  const document = await moyens.depot.un(tenantId, id);
  if (!document || document.etat !== "en_lecture") return;

  // Les pages payées sont comptées même si la lecture échoue ensuite : elles
  // ont été payées. D'où un lecteur qui les relève au fil de l'eau.
  let payees = 0;
  const lecteurs: LecteursPayants = {
    pagesPdf: async (...a) => {
      const r = await moyens.lecteurs.pagesPdf(...a);
      payees += r.pagesTraitees;
      return r;
    },
    image: async (...a) => {
      const r = await moyens.lecteurs.image(...a);
      payees += r.pages;
      return r;
    },
  };

  try {
    const octets = await moyens.volume.lire(document.chemin);
    const lu = await lireDocument({ nom: document.nom, nature: document.nature, octets }, lecteurs);
    const passages = decouperEnPassages(lu.pages);
    if (passages.length === 0) throw new LectureImpossible("vide");
    const ecrit = await moyens.depot.terminer(tenantId, id, {
      passages,
      pages: lu.total,
      pagesLues: lu.pagesPayees,
      motif: lu.note,
    });
    // Le nouveau est en service : l'ancien du même nom peut partir.
    if (ecrit) {
      for (const ancien of remplaces) {
        const chemin = await moyens.depot.supprimer(tenantId, ancien);
        if (chemin) await moyens.volume.effacer(chemin);
      }
    }
  } catch (err) {
    if (!(err instanceof LectureImpossible) && !(err instanceof ExtractionError)) {
      console.error("[documents] lecture impossible", err);
    }
    await moyens.depot.echouer(tenantId, id, motifDeLecture(err));
  } finally {
    if (payees > 0) {
      await moyens.depot.ajouterPagesDuMois(tenantId, moisDe(moyens.maintenant()), payees);
      moyens.compter(tenantId, userId, payees);
    }
  }
}

/** @throws RefusDeDocument */
export async function retirer(l: Lecteur, id: string, moyens: MoyensDesDocuments = MOYENS_REELS): Promise<void> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  const chemin = await moyens.depot.supprimer(l.tenantId, id);
  if (!chemin) throw new RefusDeDocument("Ce document n'existe plus.", 404);
  await moyens.volume.effacer(chemin);
}

/**
 * Dit un document écrit par un tiers, ou non (§ 3.4) : ses passages se liront
 * alors comme un texte extérieur — une écriture qui suit leur lecture demande
 * l'accord de la personne.
 *
 * @throws RefusDeDocument
 */
export async function marquerTiers(l: Lecteur, id: string, tiers: boolean, moyens: MoyensDesDocuments = MOYENS_REELS): Promise<void> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  if (!(await moyens.depot.marquerTiers(l.tenantId, id, tiers))) throw new RefusDeDocument("Ce document n'existe plus.", 404);
}

/** L'original, pour le retélécharger. @throws RefusDeDocument */
export async function original(
  l: Lecteur,
  id: string,
  moyens: MoyensDesDocuments = MOYENS_REELS,
): Promise<{ nom: string; type: string; octets: Buffer }> {
  exigerOuverture(l, moyens);
  const d = await moyens.depot.un(l.tenantId, id);
  if (!d) throw new RefusDeDocument("Ce document n'existe plus.", 404);
  // Un dossier fermé à cette personne : le document « n'existe pas » pour
  // elle, comme dans la liste — pas d'indice qu'il est là.
  if (d.dossierId && !documentVisible(d.dossierId, dossiersVisibles(await dossiersDe(moyens).lister(l.tenantId), l))) {
    throw new RefusDeDocument("Ce document n'existe plus.", 404);
  }
  try {
    return { nom: d.nom, type: d.type, octets: await moyens.volume.lire(d.chemin) };
  } catch {
    throw new RefusDeDocument("L'original de ce document est introuvable.", 404);
  }
}

// ── Les dossiers (migration 095) ─────────────────────────────────────────────
//
// Créer, renommer, déplacer, supprimer un dossier, régler qui y accède, ranger
// un document : le Dirigeant seul, contrôlé ICI. Les règles de placement et de
// visibilité vivent dans `dossiers.ts`, sans base.

/** @throws RefusDeDocument */
export async function creerDossier(
  l: Lecteur,
  saisie: { nom: unknown; parentId?: string | null },
  moyens: MoyensDesDocuments = MOYENS_REELS,
): Promise<string> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  const nom = nomDeDossier(saisie.nom);
  if (!nom) throw new RefusDeDocument("Donnez un nom au dossier.");
  const dossiers = await dossiersDe(moyens).lister(l.tenantId);
  if (dossiers.length >= DOSSIERS_MAX) throw new RefusDeDocument(`Pas plus de ${DOSSIERS_MAX} dossiers.`, 409);
  const parentId = saisie.parentId ?? null;
  const refus = refusDePlacement(dossiers, parentId);
  if (refus) throw new RefusDeDocument(refus, 409);
  memeNom(dossiers, parentId, nom);
  const id = randomUUID();
  try {
    await dossiersDe(moyens).creer(l.tenantId, { id, parentId, nom, creePar: l.userId });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new RefusDeDocument(`Un dossier « ${nom} » existe déjà ici.`, 409);
    throw err;
  }
  return id;
}

function memeNom(dossiers: readonly Dossier[], parentId: string | null, nom: string, sauf?: string) {
  if (dossiers.some((d) => d.parentId === parentId && d.id !== sauf && d.nom.toLowerCase() === nom.toLowerCase())) {
    throw new RefusDeDocument(`Un dossier « ${nom} » existe déjà ici.`, 409);
  }
}

/**
 * Renomme, déplace ou règle les accès d'un dossier — ce que `modif` dit.
 * @throws RefusDeDocument
 */
export async function modifierDossier(
  l: Lecteur,
  id: string,
  modif: { nom?: unknown; parentId?: string | null; restreint?: boolean; acces?: readonly string[] },
  moyens: MoyensDesDocuments = MOYENS_REELS,
): Promise<void> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  const depot = dossiersDe(moyens);
  const dossiers = await depot.lister(l.tenantId);
  const actuel = dossiers.find((d) => d.id === id);
  if (!actuel) throw new RefusDeDocument("Ce dossier n'existe plus.", 404);

  if (modif.nom !== undefined) {
    const nom = nomDeDossier(modif.nom);
    if (!nom) throw new RefusDeDocument("Donnez un nom au dossier.");
    memeNom(dossiers, actuel.parentId, nom, id);
    await depot.renommer(l.tenantId, id, nom);
  }
  if (modif.parentId !== undefined && modif.parentId !== actuel.parentId) {
    const refus = refusDePlacement(dossiers, modif.parentId, id);
    if (refus) throw new RefusDeDocument(refus, 409);
    memeNom(dossiers, modif.parentId, actuel.nom, id);
    await depot.deplacer(l.tenantId, id, modif.parentId);
  }
  if (modif.restreint !== undefined) {
    const acces = modif.restreint ? [...new Set(modif.acces ?? [])].filter((x) => /^[0-9a-f-]{36}$/i.test(x)) : [];
    await depot.reglerAcces(l.tenantId, id, modif.restreint, acces);
  }
}

/** @throws RefusDeDocument */
export async function supprimerDossier(l: Lecteur, id: string, moyens: MoyensDesDocuments = MOYENS_REELS): Promise<void> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  const r = await dossiersDe(moyens).supprimerSiVide(l.tenantId, id);
  if (r === "absent") throw new RefusDeDocument("Ce dossier n'existe plus.", 404);
  if (r === "pas_vide") throw new RefusDeDocument("Ce dossier n'est pas vide : déplacez ou retirez d'abord ce qu'il contient.", 409);
}

/** Range un document dans un dossier (`null` : la racine). @throws RefusDeDocument */
export async function rangerDocument(
  l: Lecteur,
  documentId: string,
  dossierId: string | null,
  moyens: MoyensDesDocuments = MOYENS_REELS,
): Promise<void> {
  exigerOuverture(l, moyens);
  exigerDirigeant(l);
  if (dossierId) {
    const dossiers = await dossiersDe(moyens).lister(l.tenantId);
    if (!dossiers.some((d) => d.id === dossierId)) throw new RefusDeDocument("Ce dossier n'existe plus.", 404);
  }
  if (!(await dossiersDe(moyens).rangerDocument(l.tenantId, documentId, dossierId))) {
    throw new RefusDeDocument("Ce document n'existe plus.", 404);
  }
}
