import type { Annonce } from "@/lib/marches/annonce";
import type { Brouillon, GenreDeCourrier } from "@/lib/marches/courrier-genres";
import { DOSSIER_VIDE } from "@/lib/marches/dossier";
import { etapesDeReponse, type Etape } from "@/lib/marches/etapes";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import { creerLAffaire, type Ecritures, type SuiviCree } from "@/lib/marches/suivre";

/**
 * Les trois gestes sur un marché — suivre, écarter, faire résumer —, tels que
 * le NAVIGATEUR les fait. La liste et le dossier appellent les mêmes : un
 * marché suivi depuis l'un est suivi de la même façon depuis l'autre.
 */

const lire = async (reponse: Response): Promise<Record<string, unknown>> => ((await reponse.json().catch(() => ({}))) as Record<string, unknown>) ?? {};

/** Le jour qu'il est à Paris, « AAAA-MM-JJ » — pour dater des étapes quand le serveur n'a pas pu le faire. */
const aujourdHui = (): string => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Ce que l'équipe décide d'une annonce : suivie, écartée, ou de nouveau neutre (`null`). */
export async function enregistrerDecision(annonce: Pick<Annonce, "id" | "limite">, etat: "suivie" | "ecartee" | null, affaire?: string): Promise<void> {
  const reponse = await fetch("/api/crm/marches/suivis", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ annonce: annonce.id, etat, affaire: affaire ?? null, limite: annonce.limite }),
  });
  if (!reponse.ok) throw new Error("La décision n'a pas été enregistrée.");
}

/**
 * Les étapes de la réponse, lues dans l'avis par le serveur. Si l'avis ne se
 * lit pas à cet instant, des étapes sans détail, datées d'après ce que la liste
 * sait : suivre un marché ne doit pas dépendre d'une seconde lecture réussie.
 */
async function etapesDe(annonce: Annonce): Promise<Etape[]> {
  try {
    const reponse = await fetch(`/api/crm/marches/avis/${encodeURIComponent(annonce.id)}`, { cache: "no-store" });
    const corps = await lire(reponse);
    if (reponse.ok && Array.isArray(corps.etapes) && corps.etapes.length > 0) return corps.etapes as Etape[];
  } catch {
    /* on fait sans : voir plus bas */
  }
  return etapesDeReponse({ dossier: DOSSIER_VIDE, annonce, aujourdHui: aujourdHui() });
}

/**
 * Suivre : l'affaire, sa note, les étapes de la réponse — puis la décision,
 * enregistrée chez nous pour que l'annonce se retrouve sous « Suivis ».
 *
 * ⚠️  La décision vient APRÈS l'affaire, et porte son nom : une affaire refusée
 *     par le CRM ne laisse pas derrière elle une annonce « suivie » qui ne
 *     mènerait nulle part.
 *
 * `ecritures` : par où l'on écrit dans le CRM — le navigateur, sauf dans les
 * essais.
 */
export async function suivreLeMarche(annonce: Annonce, etapesConnues?: readonly Etape[], ecritures?: Ecritures): Promise<SuiviCree> {
  const etapes = etapesConnues && etapesConnues.length > 0 ? etapesConnues : await etapesDe(annonce);
  const cree = await creerLAffaire(annonce, etapes, ecritures);
  await enregistrerDecision(annonce, "suivie", cree.affaire);
  return cree;
}

/** Ce qu'il faut dire après « Suivre », quand tout n'a pas pu s'écrire. `undefined` : tout y est. */
export function reserveDuSuivi(cree: SuiviCree): string | undefined {
  if (cree.etapesRefusees > 0 && cree.etapesCreees === 0) return "L'affaire est créée, mais ses étapes n'ont pas pu être ajoutées aux relances.";
  if (cree.etapesRefusees > 0) return `L'affaire est créée ; ${cree.etapesRefusees} étape${cree.etapesRefusees > 1 ? "s" : ""} sur ${cree.etapesCreees + cree.etapesRefusees} n'${cree.etapesRefusees > 1 ? "ont" : "a"} pas pu être ajoutée${cree.etapesRefusees > 1 ? "s" : ""}.`;
  if (cree.noteRefusee) return "L'affaire est créée, mais sa note n'a pas pu être ajoutée.";
  return undefined;
}

/** Le résumé de l'avis par l'assistant : le résumé, ou la phrase à afficher à sa place. */
export async function demanderResume(id: string): Promise<{ resume: ResumeDAvis } | { refus: string }> {
  try {
    const reponse = await fetch("/api/crm/marches/resume", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ annonce: id }) });
    const corps = await lire(reponse);
    if (reponse.ok && corps.resume) return { resume: corps.resume as ResumeDAvis };
    return { refus: reponse.status === 429 ? "Trop de demandes à la suite. Réessayez dans une minute." : typeof corps.message === "string" ? corps.message : "Le résumé a échoué ; rien n'a été facturé." };
  } catch {
    return { refus: "Le résumé a échoué ; rien n'a été facturé." };
  }
}

/** Le brouillon d'un e-mail par l'assistant : le brouillon, ou la phrase à afficher à sa place. */
export async function demanderCourrier(id: string, genre: GenreDeCourrier, precision: string): Promise<{ brouillon: Brouillon } | { refus: string }> {
  try {
    const reponse = await fetch("/api/crm/marches/courrier", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ annonce: id, genre, precision }) });
    const corps = await lire(reponse);
    const b = corps.brouillon as Partial<Brouillon> | undefined;
    if (reponse.ok && b && typeof b.objet === "string" && typeof b.corps === "string") return { brouillon: { objet: b.objet, corps: b.corps, aVerifier: Array.isArray(b.aVerifier) ? b.aVerifier.filter((x): x is string => typeof x === "string") : [] } };
    return { refus: reponse.status === 429 ? "Trop de demandes à la suite. Réessayez dans une minute." : typeof corps.message === "string" ? corps.message : "Le brouillon a échoué ; rien n'a été facturé." };
  } catch {
    return { refus: "Le brouillon a échoué ; rien n'a été facturé." };
  }
}
