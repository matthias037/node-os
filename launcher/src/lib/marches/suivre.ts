import { creerDocument, listerDocuments } from "@/lib/erp/api";
import { enHtml } from "@/lib/crm/fiche";
import { noteDeSuivi, prochaineEtape } from "@/lib/marches/affichage";
import type { Annonce } from "@/lib/marches/annonce";
import type { Etape } from "@/lib/marches/etapes";

/**
 * Suivre un marché : en faire une AFFAIRE du CRM, avec les étapes de la réponse.
 *
 * ── Qui écrit, et avec quels droits ─────────────────────────────────────────
 *
 * Le navigateur, chez Frappe, avec la session de la personne — comme toutes
 * les fiches du CRM (`lib/erp/api.ts`). Un salarié qui n'a pas le droit de
 * créer une affaire ne la créera pas par ici non plus.
 *
 * ── Les écritures, dans cet ordre ───────────────────────────────────────────
 *
 *   1. l'ACHETEUR dans le carnet d'adresses, s'il n'y est pas : une affaire se
 *      rattache à une entreprise, et c'est elle qui nomme la fiche ;
 *   2. l'AFFAIRE, à l'état « Qualification », son échéance posée sur le jour
 *      limite de réponse ;
 *   3. une NOTE sur l'affaire : l'objet, la date limite, le lien vers l'avis ;
 *   4. les ÉTAPES de la réponse, une relance chacune (`CRM Task`), datées à
 *      rebours de la date limite (`lib/marches/etapes.ts`).
 *
 * ⚠️  La note et les étapes sont un plus, pas une condition : si l'une est
 *     refusée, l'affaire existe quand même et le suivi est acquis — on le dit
 *     (`noteRefusee`, `etapesRefusees`), on ne défait rien. Une affaire créée
 *     puis supprimée parce qu'une relance n'a pas voulu s'écrire serait pire
 *     que l'affaire sans la relance.
 */

/**
 * Ce par quoi « Suivre » écrit chez Frappe. À l'écran, c'est le navigateur et
 * la session de la personne (`lib/erp/api.ts`) ; dans l'essai contre un vrai
 * Frappe (`scripts/essai-marches-frappe.mts`), la vraie API — pour que ce qui
 * est éprouvé là-bas soit EXACTEMENT ce que l'écran envoie.
 */
export interface Ecritures {
  creer(doctype: string, doc: Record<string, unknown>): Promise<{ name: string }>;
  lister(doctype: string, options: { champs: string[]; filtres: Record<string, unknown>; limite: number }): Promise<{ name: string }[]>;
}

const PAR_LE_NAVIGATEUR: Ecritures = { creer: creerDocument, lister: listerDocuments };

/** L'entreprise du carnet qui porte ce nom, ou celle qu'on vient d'y inscrire. */
async function entrepriseDe(acheteur: string, ecritures: Ecritures): Promise<string> {
  const nom = acheteur.trim().slice(0, 140) || "Acheteur public";
  const connues = await ecritures.lister("CRM Organization", { champs: ["name"], filtres: { organization_name: nom }, limite: 1 });
  if (connues[0]) return connues[0].name;
  return (await ecritures.creer("CRM Organization", { organization_name: nom })).name;
}

export interface SuiviCree {
  /** Le nom de l'affaire créée. */
  affaire: string;
  noteRefusee: boolean;
  /** Combien d'étapes ont été posées dans les relances, et combien ont été refusées. */
  etapesCreees: number;
  etapesRefusees: number;
}

export async function creerLAffaire(annonce: Annonce, etapes: readonly Etape[] = [], ecritures: Ecritures = PAR_LE_NAVIGATEUR): Promise<SuiviCree> {
  const entreprise = await entrepriseDe(annonce.acheteur, ecritures);
  const affaire = await ecritures.creer("CRM Deal", {
    organization: entreprise,
    status: "Qualification",
    next_step: prochaineEtape(annonce),
    // Le jour limite de réponse devient l'échéance de l'affaire : c'est lui que le tableau des affaires affiche.
    ...(annonce.jourLimite ? { expected_closure_date: annonce.jourLimite } : {}),
  });

  let noteRefusee = false;
  try {
    const note = noteDeSuivi(annonce);
    await ecritures.creer("FCRM Note", { title: note.titre, content: note.contenu, reference_doctype: "CRM Deal", reference_docname: affaire.name });
  } catch {
    noteRefusee = true;
  }

  // L'une après l'autre : Frappe numérote les relances, et huit écritures de front se marchent dessus.
  let etapesCreees = 0;
  let etapesRefusees = 0;
  for (const etape of etapes) {
    try {
      await ecritures.creer("CRM Task", {
        title: etape.titre.slice(0, 140),
        status: "Todo",
        priority: etape.priorite,
        due_date: etape.echeance,
        // Le détail vient de l'avis : il est ÉCHAPPÉ avant d'entrer dans un champ que Frappe affiche en HTML.
        description: enHtml(etape.detail),
        reference_doctype: "CRM Deal",
        reference_docname: affaire.name,
      });
      etapesCreees += 1;
    } catch {
      etapesRefusees += 1;
    }
  }
  return { affaire: affaire.name, noteRefusee, etapesCreees, etapesRefusees };
}
