import "server-only";

import { LectureImpossible, pagesDuPdf, texteEntier } from "@/lib/dossiers/lecture";
import { PAGES_PAR_APPEL, PAGES_PAR_FICHIER_MAX, type NatureDeDocument } from "./regles";

/**
 * Un document ENTIER, en texte, page par page quand il en a.
 *
 * Les Dossiers lisent un fichier par tranches, à la demande, et n'en gardent
 * rien. Ici le document est lu une fois, au dépôt, et ses passages restent :
 * c'est ce que les assistants consulteront ensuite sans rien payer.
 *
 * ⚠️  Les lecteurs PAYANTS — l'OCR d'un PDF et d'une image — sont passés
 *     (`LecteursPayants`) : ce module s'éprouve sans rien payer.
 */

export interface LecteursPayants {
  /** Ces pages d'un PDF (comptées à partir de ZÉRO), chacune avec son numéro (à partir de 1). */
  pagesPdf(octets: Buffer, nom: string, pages: readonly number[]): Promise<{ pages: { numero: number; texte: string }[]; pagesTraitees: number }>;
  /** Le texte d'une image. */
  image(octets: Buffer, nom: string): Promise<{ texte: string; pages: number }>;
}

export interface DocumentLu {
  pages: { page: number | null; texte: string }[];
  /** Pages du document — `null` hors PDF, ou si sa structure ne le dit pas. */
  total: number | null;
  /** Pages payées au service de lecture. */
  pagesPayees: number;
  /** Ce qui n'a pas été lu, en une phrase pour la personne — `null` si tout l'a été. */
  note: string | null;
}

/** Les pages d'un PDF, sans le lire : ce qu'il va coûter, avant de le payer. */
export function pagesAnnoncees(nature: NatureDeDocument, octets: Buffer): number | null {
  return nature === "pdf" ? pagesDuPdf(octets) : nature === "image" ? 1 : null;
}

/**
 * Lit tout le document.
 *
 * @throws LectureImpossible quand il n'y a rien à garder.
 */
export async function lireDocument(
  fichier: { nom: string; nature: NatureDeDocument; octets: Buffer },
  lecteurs: LecteursPayants,
): Promise<DocumentLu> {
  const { nom, nature, octets } = fichier;

  if (nature === "image") {
    const lu = await lecteurs.image(octets, nom);
    if (!lu.texte.trim()) throw new LectureImpossible("vide");
    return { pages: [{ page: null, texte: lu.texte }], total: null, pagesPayees: lu.pages, note: null };
  }

  if (nature === "pdf") {
    // « %PDF- » dans le premier kilo-octet : la norme tolère quelques octets avant.
    if (!octets.subarray(0, 1024).toString("latin1").includes("%PDF-")) throw new LectureImpossible("contenu");
    const total = pagesDuPdf(octets);
    const derniere = Math.min(total ?? PAGES_PAR_FICHIER_MAX, PAGES_PAR_FICHIER_MAX);
    const pages: { page: number | null; texte: string }[] = [];
    let pagesPayees = 0;
    for (let debut = 0; debut < derniere; debut += PAGES_PAR_APPEL) {
      const voulues = Array.from({ length: Math.min(PAGES_PAR_APPEL, derniere - debut) }, (_, i) => debut + i);
      const lu = await lecteurs.pagesPdf(octets, nom, voulues);
      pagesPayees += lu.pagesTraitees;
      pages.push(...lu.pages.map((p) => ({ page: p.numero, texte: p.texte })));
      // Sans total connu : une tranche incomplète dit que le document est fini.
      if (total === null && lu.pagesTraitees < voulues.length) break;
    }
    if (!pages.some((p) => p.texte.trim())) throw new LectureImpossible("vide");
    const note =
      total !== null && total > PAGES_PAR_FICHIER_MAX
        ? `Seules les pages 1 à ${PAGES_PAR_FICHIER_MAX} sur ${total} ont été lues.`
        : null;
    return { pages, total, pagesPayees, note };
  }

  const { texte, coupe } = await texteEntier(nature, octets);
  return {
    pages: [{ page: null, texte }],
    total: null,
    pagesPayees: 0,
    note: coupe ? "Une partie du classeur a été laissée de côté : il compte trop de lignes." : null,
  };
}
