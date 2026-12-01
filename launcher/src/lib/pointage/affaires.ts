import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { fichesOuvertes } from "@/lib/pointage/fiches";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Les affaires sur lesquelles on peut pointer une production.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI DES PROJETS ET DES TÂCHES, ET PAS DES ORDRES DE FABRICATION
 * ════════════════════════════════════════════════════════════════════════════
 *
 * `Timesheet Detail` — la ligne qui porte une durée — ne possède que deux liens :
 * `project` et `task` (vérifié dans le doctype installé). Il n'a AUCUN champ vers
 * `Work Order`.
 *
 * Rattacher une production à un ordre de fabrication passerait donc par
 * `Job Card`, qui exige à son tour un ordre, une gamme, une nomenclature et un
 * poste de travail. C'est le module Fabrication complet — un autre chantier, et
 * il faut le dire plutôt que de laisser croire que la borne le couvre.
 *
 * ── 16/10/2026 : les fiches de travail, enfin ───────────────────────────────
 *
 * Le module Fabrication existe désormais (ordres, gammes, fiches de travail) :
 * une fiche de travail ouverte est une affaire comme une autre. Son temps ne
 * passe PAS par une feuille de temps, il s'écrit sur la fiche elle-même
 * (`lib/pointage/fiches.ts`) — c'est là qu'ERPNext le compte.
 *
 * ⚠️  ON NE CRÉE JAMAIS D'AFFAIRE DEPUIS LA BORNE. Un poste sans surveillance
 *     qui peut ouvrir des projets dans l'ERP produirait, en un mois, une liste
 *     que personne ne reconnaît. Les affaires viennent de l'ERP ; la borne les
 *     lit, un point c'est tout.
 */

export interface Affaire {
  type: "projet" | "tache" | "fiche";
  /** Le nom Frappe : « PROJ-0003 », « TASK-2026-00012 », « PO-JOB00042 ». */
  id: string;
  libelle: string;
  /** Le projet parent d'une tâche, quand il existe. */
  detail?: string;
}

/** Ce qui n'est plus à faire n'a pas à encombrer une borne d'atelier. */
const TACHES_CLOSES = ["Completed", "Cancelled", "Template"];

/**
 * Les affaires ouvertes : projets, tâches, fiches de travail.
 *
 * ⚠️  BORNÉ À QUARANTE DE CHAQUE. Une borne où il faut faire défiler soixante
 *     lignes debout, avec des gants, n'est pas utilisable : au-delà, c'est que
 *     l'atelier a besoin d'un choix par poste de travail, pas d'une liste plus
 *     longue. Mieux vaut une limite visible qu'un écran qui devient impraticable
 *     sans que personne ne sache dire à partir de quand.
 */
export async function affairesOuvertes(cible: FrappeTarget): Promise<Affaire[]> {
  const [projets, taches, fiches] = await Promise.all([
    listDocsOnTarget<{ name: string; project_name?: string }>(cible, "Project", {
      fields: ["name", "project_name"],
      filters: { status: "Open" },
      orderBy: "modified desc",
      limit: 40,
    }).catch(() => []),
    listDocsOnTarget<{ name: string; subject?: string; project?: string }>(cible, "Task", {
      fields: ["name", "subject", "project"],
      filters: { status: ["not in", TACHES_CLOSES] },
      orderBy: "modified desc",
      limit: 40,
    }).catch(() => []),
    fichesOuvertes(cible),
  ]);

  const affaires: Affaire[] = [
    ...fiches,
    ...projets.map((p) => ({
      type: "projet" as const,
      id: p.name,
      libelle: p.project_name?.trim() || p.name,
    })),
    ...taches.map((t) => ({
      type: "tache" as const,
      id: t.name,
      libelle: t.subject?.trim() || t.name,
      detail: t.project || undefined,
    })),
  ];

  return affaires.sort((a, b) => a.libelle.localeCompare(b.libelle, "fr"));
}

/**
 * Retrouve une affaire par son identifiant, dans une liste déjà lue.
 *
 * ⚠️  ON NE FAIT PAS CONFIANCE À L'IDENTIFIANT ENVOYÉ PAR LA BORNE. Sans cette
 *     vérification, un appel forgé poserait n'importe quelle valeur dans
 *     `project` ou `task` — et Frappe ne valide pas toujours ses liens (le
 *     pointage vers un salarié inexistant l'avait déjà prouvé).
 */
export function affaireConnue(affaires: Affaire[], id: string): Affaire | null {
  return affaires.find((a) => a.id === id) ?? null;
}


/**
 * Les heures d'OPÉRATEUR déjà pointées, par affaire.
 *
 * ⚠️  Lu dans `Timesheet Detail` en un seul appel, table enfant interrogée avec
 *     son parent. Relire chaque feuille une par une aurait donné le même
 *     résultat au prix d'un appel par salarié et par jour — l'écran de réglages
 *     serait devenu inutilisable au bout d'un mois d'exploitation.
 *
 * ⚠️  LES FEUILLES ANNULÉES SONT ÉCARTÉES EN MÉMOIRE, pas par un filtre. Le
 *     `docstatus` d'une ligne enfant recopie celui de son parent, mais dépendre
 *     de sa présence dans une requête ferait échouer tout l'écran le jour où
 *     Frappe change ce détail. Ici, au pire, on ignore le tri.
 */
export async function heuresParAffaire(
  cible: FrappeTarget,
  depuis: string,
): Promise<Map<string, number>> {
  const lignes = await listDocsOnTarget<{
    project?: string;
    task?: string;
    hours?: number;
    docstatus?: number;
  }>(cible, "Timesheet Detail", {
    parent: "Timesheet",
    fields: ["project", "task", "hours", "docstatus"],
    filters: { from_time: [">=", depuis] },
    limit: 1000,
  }).catch(() => []);

  const total = new Map<string, number>();
  for (const l of lignes) {
    if (l.docstatus === 2) continue;
    const id = l.project || l.task;
    if (!id) continue;
    total.set(id, (total.get(id) ?? 0) + (Number(l.hours) || 0));
  }
  return total;
}


/**
 * Retrouve la production dont l'opérateur a tapé le numéro.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  POURQUOI UN NUMÉRO TAPÉ, ET NON UNE LISTE À CHOISIR
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le premier jet affichait les affaires ouvertes sur la borne. C'était plus
 * simple à écrire, et faux dans un atelier : l'opérateur a sous les yeux une
 * fiche suiveuse qui porte un numéro, il ne cherche pas un libellé dans une
 * liste. Un poste sans surveillance qui récite les chantiers en cours est par
 * ailleurs une fuite d'information commerciale.
 *
 * ── Comment le numéro est rapproché ────────────────────────────────────────
 *
 * D'abord le NOM EXACT (« PROJ-0012 »), puis les CHIFFRES DE FIN : les identi-
 * fiants Frappe se terminent par un compteur, et personne ne tape le préfixe
 * sur un clavier numérique. « 12 » retrouve donc « PROJ-0012 ».
 *
 * ⚠️  UNE AMBIGUÏTÉ EST UN REFUS, JAMAIS UN CHOIX. Si deux productions se
 *     terminent par les mêmes chiffres, deviner reviendrait à imputer des
 *     heures et des pièces à la mauvaise affaire — une erreur que personne ne
 *     verrait avant la facturation.
 */
export type Resolution =
  | { ok: true; affaire: Affaire }
  | { ok: false; motif: string };

export async function resoudreNumero(
  cible: FrappeTarget,
  numero: string,
): Promise<Resolution> {
  const saisi = numero.trim().toUpperCase();
  if (!saisi) return { ok: false, motif: "Numéro de production manquant." };

  const affaires = await affairesOuvertes(cible);
  if (affaires.length === 0) {
    return {
      ok: false,
      motif: "Aucune production ouverte dans votre logiciel.",
    };
  }

  const exact = affaires.find((a) => a.id.toUpperCase() === saisi);
  if (exact) return { ok: true, affaire: exact };

  // Les chiffres de fin, zéros de tête retirés des deux côtés.
  const tape = saisi.replace(/^0+/, "");
  const candidats = affaires.filter((a) => {
    const fin = a.id.match(/(\d+)\s*$/)?.[1];
    return fin !== undefined && fin.replace(/^0+/, "") === tape;
  });

  if (candidats.length === 1) return { ok: true, affaire: candidats[0] };
  if (candidats.length > 1) {
    return {
      ok: false,
      motif: "Plusieurs productions portent ce numéro. Tapez le numéro complet.",
    };
  }
  return { ok: false, motif: `Production ${saisi} inconnue.` };
}
