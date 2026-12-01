import { creerDocument, listerDocuments, mettreAJourDocument } from "@/lib/erp/api";
import { enHtml } from "@/lib/crm/fiche";
import type { Candidat } from "@/lib/registre/candidat";
import { DOCTYPE_DE, TITRE_DE_LA_NOTE, completion, noteDuRegistre, sirenDesNotes, type Ajout, type Cible } from "@/lib/registre/completer";
import { sirenDe } from "@/lib/registre/siren";

/**
 * Les gestes de « Compléter » : demander au registre, écrire sur la fiche.
 *
 * ── Qui écrit, et avec quels droits ─────────────────────────────────────────
 *
 * Le navigateur, chez Frappe, avec la session de la personne — comme tout ce
 * qu'elle modifie sur une fiche. Le registre, lui, est interrogé par NOTRE
 * serveur (`/api/crm/registre`) : il n'apprend pas qui cherche.
 *
 * ── L'ordre des écritures ───────────────────────────────────────────────────
 *
 *   1. les champs vides de la fiche (une seule écriture) ;
 *   2. sur une piste, la note — mise à jour si elle existe, créée sinon.
 *
 * ⚠️  L'une ne dépend pas de l'autre. Frappe peut refuser les champs (une
 *     piste ancienne à qui il manque un champ devenu obligatoire) : la note est
 *     déposée quand même, et l'écran dit ce qui est passé et ce qui ne l'est
 *     pas. Rien n'est annoncé qui n'a pas été écrit.
 *
 * ⚠️  `name` est DEMANDÉ, pas supposé. Frappe ne rend que les champs qu'on lui
 *     demande : sans lui, la note existante se retrouvait sans nom, et sa mise
 *     à jour échouait (vu sur un vrai Frappe — l'aide du navigateur l'ajoute
 *     d'elle-même, pas l'API).
 */

/** Ce par quoi on écrit chez Frappe : le navigateur à l'écran, la vraie API dans l'essai (`scripts/essai-marches-frappe.mts`). */
export interface Ecritures {
  lister(doctype: string, options: { champs: string[]; filtres: Record<string, unknown>; triPar?: string; sens?: "asc" | "desc"; limite: number }): Promise<Array<{ name: string } & Record<string, unknown>>>;
  creer(doctype: string, doc: Record<string, unknown>): Promise<{ name: string }>;
  mettreAJour(doctype: string, nom: string, doc: Record<string, unknown>): Promise<unknown>;
}

const PAR_LE_NAVIGATEUR: Ecritures = { lister: listerDocuments, creer: creerDocument, mettreAJour: mettreAJourDocument };

/** Vingt notes relues, les plus récentes d'abord : la nôtre, si elle existe, passe devant celle d'un import. */
const NOTES_RELUES = 20;

/** Le SIREN que les notes de cette piste donnent déjà, ou "" — une lecture refusée ne bloque rien. */
export async function sirenConnu(piste: string, ecritures: Ecritures = PAR_LE_NAVIGATEUR): Promise<string> {
  try {
    const notes = await ecritures.lister("FCRM Note", { champs: ["name", "content"], filtres: { reference_doctype: DOCTYPE_DE.piste, reference_docname: piste }, triPar: "modified", sens: "desc", limite: NOTES_RELUES });
    return sirenDesNotes(notes.map((n) => n.content));
  } catch {
    return "";
  }
}

export type Recherche = { candidats: Candidat[] } | { panne: true };

/**
 * Ce que le registre propose pour ces termes — un nom, ou un SIREN même écrit
 * avec des espaces. Une panne n'est pas « aucune entreprise ».
 *
 * ⚠️  Interrogé avec neuf chiffres qu'il ne connaît pas, le registre cherche un
 *     NOM et peut rendre une autre entreprise : pour un SIREN, on ne garde que
 *     celle qui le porte.
 */
export async function chercherAuRegistre(termes: string, codePostal = ""): Promise<Recherche> {
  const siren = sirenDe(termes);
  try {
    const parametres = new URLSearchParams({ q: siren || termes });
    if (codePostal && !siren) parametres.set("cp", codePostal);
    const reponse = await fetch(`/api/crm/registre?${parametres.toString()}`, { cache: "no-store" });
    // Une réponse illisible (la page d'erreur d'un relais, par exemple) lève ici : c'est une panne, comme le reste.
    const corps = (await reponse.json()) as { candidats?: unknown } | null;
    if (!reponse.ok || !Array.isArray(corps?.candidats)) return { panne: true };
    const candidats = corps.candidats as Candidat[];
    return { candidats: siren ? candidats.filter((c) => c.siren === siren) : candidats };
  } catch {
    return { panne: true };
  }
}

export interface DemandeDAjout {
  cible: Cible;
  /** Le nom de la fiche chez Frappe. */
  nom: string;
  /** La fiche telle qu'elle est affichée : on n'écrit que ce qu'elle laisse vide. */
  doc: Record<string, unknown>;
  candidat: Candidat;
  /** Le site porte les champs d'adresse des pistes. */
  avecAdresse: boolean;
  /** La date du jour, « JJ/MM/AAAA » : la note dit de quand elle date. */
  jour: string;
}

export async function ajouterALaFiche({ cible, nom, doc, candidat, avecAdresse, jour }: DemandeDAjout, ecritures: Ecritures = PAR_LE_NAVIGATEUR): Promise<Ajout> {
  const { champs, remplis, gardes } = completion(cible, doc, candidat, avecAdresse);

  let refusDesChamps: string | null = null;
  if (Object.keys(champs).length > 0) {
    try {
      await ecritures.mettreAJour(DOCTYPE_DE[cible], nom, champs);
    } catch (err) {
      refusDesChamps = err instanceof Error && err.message ? err.message : "Frappe les a refusés.";
    }
  }
  if (cible !== "piste") return { remplis, gardes, note: null, refusDesChamps };

  try {
    const contenu = enHtml(noteDuRegistre(candidat, jour));
    const reference = { reference_doctype: DOCTYPE_DE.piste, reference_docname: nom };
    const connues = await ecritures.lister("FCRM Note", { champs: ["name"], filtres: { ...reference, title: TITRE_DE_LA_NOTE }, limite: 1 });
    if (connues.length > 0 && connues[0].name) {
      await ecritures.mettreAJour("FCRM Note", connues[0].name, { content: contenu });
      return { remplis, gardes, note: "mise-a-jour", refusDesChamps };
    }
    await ecritures.creer("FCRM Note", { title: TITRE_DE_LA_NOTE, content: contenu, ...reference });
    return { remplis, gardes, note: "creee", refusDesChamps };
  } catch {
    return { remplis, gardes, note: "refusee", refusDesChamps };
  }
}
