import "server-only";

import { FrappeWriteError, PdfIllisible, fetchPdfOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { assurerEnvoiDesDocuments } from "@/lib/mail/droit-ecriture";
import type { Nature } from "@/lib/rangement/natures";
import {
  DocumentRefuse,
  LectureIndisponible,
  LectureRefusee,
  TAILLE_DE_PAGE,
  type DocumentARanger,
  type MoyensDeRangement,
} from "@/lib/rangement/rangement";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Ce que le rangement lit chez Frappe : la liste des documents validés, et le
 * PDF de chacun — par le compte de service de l'entreprise.
 *
 * ── Pourquoi le compte de service ───────────────────────────────────────────
 *
 * La passe tourne en tâche de fond, sans session : il n'y a pas de cookie dont
 * hériter les droits. Et le rangement est à l'ENTREPRISE — tous ses devis,
 * toutes ses factures — mis en place par un Dirigeant, qui les lit déjà tous.
 * Il n'y a donc pas ici de filtre par personne, contrairement à l'agenda.
 *
 * ── Ce que veulent dire les refus de Frappe ─────────────────────────────────
 *
 * Trois cas qu'il ne faut pas confondre, parce qu'ils n'arrêtent pas la même
 * chose :
 *   • Frappe ne répond pas (réseau, 5xx)      → la passe s'arrête, rien n'est
 *                                               compté contre aucun document ;
 *   • Frappe refuse ce TYPE de document (403) → il est écarté, les autres
 *                                               continuent ;
 *   • Frappe refuse CE document (son PDF)     → noté sur sa ligne, réessayé.
 */

interface LigneFrappe {
  name: string;
  customer_name?: string | null;
  posting_date?: string | null;
  transaction_date?: string | null;
  modified: string;
}

const texte = (valeur: unknown): string | null => (typeof valeur === "string" && valeur.trim() ? valeur.trim() : null);

/** La lecture d'un doctype, telle que la fait `listDocsOnTarget` — injectée pour être testée sans Frappe. */
export type ListerChezFrappe = (
  doctype: string,
  params: { fields: string[]; filters: unknown; limit: number; offset: number; orderBy: string },
) => Promise<LigneFrappe[]>;
export type PdfChezFrappe = (doctype: string, nom: string) => Promise<Uint8Array>;

export function lecteurDeDocuments(lister: ListerChezFrappe, pdf: PdfChezFrappe): Pick<MoyensDeRangement, "lister" | "pdf"> {
  return {
    lister: async (nature: Nature, depuis: string, page: number): Promise<DocumentARanger[]> => {
      let lignes: LigneFrappe[];
      try {
        lignes = await lister(nature.doctype, {
          fields: ["name", "customer_name", nature.champDate, "modified"],
          // ⚠️  `docstatus = 1` : validé, et seulement cela. Un brouillon change
          //     encore, un document annulé n'a plus à être transmis.
          filters: [
            ["docstatus", "=", 1],
            ["modified", ">=", depuis],
          ],
          // Du plus ancien au plus récent : le curseur n'avance que dans ce sens.
          // Le numéro en second, pour que deux documents de la même seconde
          // gardent le même ordre d'une page à l'autre.
          orderBy: "modified asc, name asc",
          limit: TAILLE_DE_PAGE,
          offset: page * TAILLE_DE_PAGE,
        });
      } catch (err) {
        if (err instanceof FrappeWriteError) {
          if (err.status === 403) throw new LectureRefusee();
          if (err.status === 0 || err.status >= 500) throw new LectureIndisponible();
        }
        throw err;
      }
      return lignes.flatMap((l): DocumentARanger[] => {
        const nom = texte(l.name);
        const modifie = texte(l.modified);
        // Sans numéro ou sans date de modification, la ligne ne peut ni être
        // nommée ni faire avancer le curseur : on ne la devine pas.
        if (!nom || !modifie) return [];
        return [{ nom, tiers: texte(l.customer_name), date: texte(l[nature.champDate]), modifie }];
      });
    },

    pdf: async (nature: Nature, document: string): Promise<Uint8Array> => {
      try {
        return await pdf(nature.doctype, document);
      } catch (err) {
        if (err instanceof PdfIllisible) throw new DocumentRefuse("pdf_illisible");
        if (err instanceof FrappeWriteError) {
          if (err.status === 404) throw new DocumentRefuse("introuvable");
          if (err.status === 0 || err.status >= 500) throw new LectureIndisponible();
          // 403, 417, 400 : Frappe a répondu, et refuse de produire CE PDF.
          throw new DocumentRefuse("pdf_refuse");
        }
        throw err;
      }
    },
  };
}

/**
 * Le vrai Frappe de l'entreprise, par son compte de service.
 *
 * ⚠️  Le compte de service lit et imprime les factures d'origine (rôle
 *     « Accounts User »), PAS les devis. Mesuré le 07/10/2026 sur un site du
 *     serveur, avec ses rôles exacts : `has_permission("Quotation", "read")`
 *     rend faux, et la liste lève `PermissionError`. La règle qui le lui permet
 *     existe déjà — c'est celle de l'envoi d'un devis par e-mail
 *     (`lib/mail/droit-ecriture.ts`) : elle est posée ici avant la première
 *     lecture, une fois par site, puis mémorisée. Elle ne lève jamais : si elle
 *     n'a pas pu être posée, c'est le refus de Frappe qui parlera, et la
 *     nature sera écartée de la passe.
 */
export const lecteurReel = (cible: FrappeTarget) =>
  lecteurDeDocuments(
    async (doctype, params) => {
      await assurerEnvoiDesDocuments(cible, doctype);
      return listDocsOnTarget<LigneFrappe>(cible, doctype, params);
    },
    (doctype, nom) => fetchPdfOnTarget(cible, doctype, nom),
  );
