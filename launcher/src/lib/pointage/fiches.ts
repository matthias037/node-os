import "server-only";

import {
  callMethodOnTarget,
  createDocOnTarget,
  deleteDocOnTarget,
  getDocOnTarget,
  listDocsOnTarget,
  updateDocOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import type { DocumentFrappe } from "@/lib/erp/api";
import { declarationAutomatique, ficheAchevable, METHODES_DE_FABRICATION } from "@/lib/erp/fabrication";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { horodatageFrappe, instantFrappe } from "@/lib/pointage/horloge";
import type { Affaire } from "@/lib/pointage/affaires";

/**
 * La borne sur les FICHES DE TRAVAIL de l'atelier (GPAO, 16/10/2026).
 *
 * « le pointage atelier qui se met à jour sur l'erp » (Matthias). L'opérateur
 * tape le numéro de la fiche de travail imprimée sur sa fiche suiveuse : le
 * temps s'ouvre SUR LA FICHE, chez ERPNext, et se referme avec les pièces
 * bonnes. La fiche avance, l'ordre de fabrication aussi, et le coût réel des
 * opérations (temps pointé × coût horaire du poste) le suit — sans feuille de
 * temps à recopier.
 *
 * ── Ce qui a été mesuré sur un vrai ERPNext 15.118 ──────────────────────────
 *
 *   • Une ligne de temps SANS fin s'enregistre sur une fiche en brouillon : la
 *     fiche passe « Work In Progress », et la ligne ne compte dans aucun total
 *     tant qu'elle n'est pas fermée. C'est la session en cours de l'opérateur.
 *   • Deux opérateurs ouvrent la même fiche en même temps : accepté, et leurs
 *     deux temps fermés se cumulent (pièces comprises).
 *   • `Job Card Time Log` se lit par son parent (`parent: "Job Card"`), avec
 *     les droits de la fiche.
 *
 * ⚠️  ON NE TERMINE JAMAIS LA FICHE depuis la borne. Terminer compte en perte
 *     ce qui n'est pas pointé (« 4 sur 10 » = 6 perdues, mesuré) : c'est une
 *     décision de responsable, prise sur l'écran de la fiche, qui la DIT avant.
 *
 * ⚠️  Une ligne de moins d'une minute, comme sur les feuilles de temps
 *     (`production.ts`) : retirée si elle n'apporte aucune pièce. Mais si elle
 *     en apporte — un bac déchargé en trente secondes —, elle est gardée,
 *     étirée à UNE minute : sur une fiche de travail, ce sont les pièces
 *     pointées qui font avancer l'ordre ; les jeter, ce serait déclarer moins
 *     que ce qui a été fait.
 */

const OUVERTES = ["Open", "Work In Progress", "On Hold", "Material Transferred"];

/** Les fiches où l'on peut pointer : en brouillon, et pas annulées. Quarante, comme les projets. */
export async function fichesOuvertes(cible: FrappeTarget): Promise<Affaire[]> {
  const fiches = await listDocsOnTarget<{ name: string; operation?: string; item_name?: string; production_item?: string; work_order?: string }>(
    cible,
    "Job Card",
    {
      fields: ["name", "operation", "item_name", "production_item", "work_order"],
      filters: { docstatus: 0, status: ["in", OUVERTES] },
      orderBy: "modified desc",
      limit: 40,
    },
  ).catch(() => []);
  return fiches.map((f) => ({
    type: "fiche" as const,
    id: f.name,
    libelle: [f.operation, f.item_name || f.production_item].filter(Boolean).join(" · ") || f.name,
    detail: f.work_order || undefined,
  }));
}

interface LigneDeFiche {
  name?: string;
  employee?: string;
  from_time?: string;
  to_time?: string | null;
  completed_qty?: number;
  [k: string]: unknown;
}

export interface SessionSurFiche {
  fiche: string;
  libelle: string;
  lignes: LigneDeFiche[];
  ligne: LigneDeFiche;
}

/**
 * La ligne ouverte de l'opérateur sur une fiche, s'il en a une.
 *
 * ⚠️  Lue chez ERPNext, jamais tenue chez nous — comme la feuille de temps : un
 *     responsable qui ferme la ligne depuis l'écran de la fiche ferme aussi la
 *     session de la borne.
 */
export async function sessionSurFiche(cible: FrappeTarget, employe: string): Promise<SessionSurFiche | null> {
  const lignes = await listDocsOnTarget<{ parent: string; name: string }>(cible, "Job Card Time Log", {
    parent: "Job Card",
    fields: ["parent", "name"],
    filters: { employee: employe, to_time: ["is", "not set"] },
    limit: 10,
  }).catch(() => []);
  for (const fiche of [...new Set(lignes.map((l) => l.parent))]) {
    const doc = await getDocOnTarget<{ docstatus?: number; operation?: string; item_name?: string; time_logs?: LigneDeFiche[] }>(cible, "Job Card", fiche);
    if (!doc || doc.docstatus !== 0) continue;
    const toutes = doc.time_logs ?? [];
    const ligne = toutes.find((l) => l.employee === employe && !l.to_time);
    if (ligne) {
      return { fiche, libelle: [doc.operation, doc.item_name].filter(Boolean).join(" · ") || fiche, lignes: toutes, ligne };
    }
  }
  return null;
}

/**
 * Ouvre une ligne sur la fiche.
 *
 * ⚠️  Les lignes déjà là repartent AVEC leur nom (un `PUT` remplace la table) :
 *     relues juste avant, pour ne pas effacer le temps qu'un collègue vient de
 *     pointer sur la même fiche — la règle de `pointerSurLaFiche`.
 */
export async function ouvrirSurLaFiche(cible: FrappeTarget, fiche: string, employe: string, maintenant: string): Promise<void> {
  const doc = await getDocOnTarget<{ time_logs?: LigneDeFiche[] }>(cible, "Job Card", fiche);
  await updateDocOnTarget(cible, "Job Card", fiche, {
    time_logs: [...(doc?.time_logs ?? []), { employee: employe, from_time: maintenant }],
  });
}

const DUREE_MINIMALE_MS = 60_000;

/** Ferme la ligne avec les pièces bonnes — ou la retire (moins d'une minute, sans pièce). Vrai si retirée. */
export async function fermerSurLaFiche(
  cible: FrappeTarget,
  session: SessionSurFiche,
  maintenant: string,
  bonnes: number,
): Promise<boolean> {
  // Relue : un collègue a pu pointer depuis l'ouverture.
  const doc = await getDocOnTarget<{ time_logs?: LigneDeFiche[] }>(cible, "Job Card", session.fiche);
  const lignes = doc?.time_logs ?? session.lignes;
  const debut = instantFrappe(String(session.ligne.from_time ?? ""));
  const fin = instantFrappe(maintenant);
  const tropCourt = !Number.isNaN(debut) && !Number.isNaN(fin) && fin - debut < DUREE_MINIMALE_MS;
  const retirer = tropCourt && !(bonnes > 0);
  const finPosee = tropCourt ? horodatageFrappe(new Date(debut + DUREE_MINIMALE_MS)) : maintenant;
  await updateDocOnTarget(cible, "Job Card", session.fiche, {
    time_logs: retirer
      ? lignes.filter((l) => l.name !== session.ligne.name)
      : lignes.map((l) => (l.name === session.ligne.name ? { ...l, to_time: finPosee, completed_qty: bonnes } : l)),
  });
  return retirer;
}

/** Ce que la borne a achevé après une fin de pointage. */
export interface Achevement {
  /** La fiche est terminée (validée chez ERPNext). */
  ficheTerminee: boolean;
  /** Pièces entrées en stock par la déclaration automatique — 0 si aucune. */
  declarees: number;
}

async function soumettre(cible: FrappeTarget, doctype: string, nom: string): Promise<void> {
  // `frappe.client.submit` prend le document ENTIER, relu juste avant.
  const doc = await getDocOnTarget<Record<string, unknown>>(cible, doctype, nom);
  if (!doc) throw new Error(`${doctype} ${nom} introuvable`);
  await callMethodOnTarget(cible, "frappe.client.submit", { doc: { ...doc, doctype } });
}

/**
 * Après une fin de pointage : termine la fiche si TOUTES ses pièces sont
 * bonnes (`ficheAchevable`), puis déclare ce que l'ordre permet SANS perte
 * (`declarationAutomatique`). Rien d'autre — une pièce manquante, un contrôle
 * qualité exigé, un ordre en pause : la fiche attend le responsable, comme
 * avant.
 *
 * ⚠️  Ne lève JAMAIS : le temps et les pièces sont déjà enregistrés, et
 *     l'opérateur doit lire « terminée » à la borne. Un refus d'ERPNext laisse
 *     simplement le geste au responsable, sur l'écran de la fiche.
 */
export async function acheverSiFini(cible: FrappeTarget, fiche: string): Promise<Achevement> {
  const resultat: Achevement = { ficheTerminee: false, declarees: 0 };
  try {
    const doc = await getDocOnTarget<DocumentFrappe>(cible, "Job Card", fiche);
    if (!doc || !ficheAchevable(doc)) return resultat;
    await soumettre(cible, "Job Card", fiche);
    resultat.ficheTerminee = true;

    const nomOrdre = String(doc.work_order ?? "");
    if (!nomOrdre) return resultat;
    const ordre = await getDocOnTarget<DocumentFrappe>(cible, "Work Order", nomOrdre);
    const quantite = ordre ? declarationAutomatique(ordre) : null;
    if (!quantite) return resultat;

    // Comme `declarerProduction` du navigateur : ERPNext PRÉPARE le mouvement
    // (matière, valeurs), on l'enregistre puis on le valide ; un refus retire
    // le brouillon, pour ne pas laisser un mouvement à moitié fait.
    const brouillon = await callMethodOnTarget<Record<string, unknown>>(cible, METHODES_DE_FABRICATION.declarer, {
      work_order_id: nomOrdre,
      purpose: "Manufacture",
      qty: quantite,
    });
    const mouvement = await createDocOnTarget(cible, "Stock Entry", brouillon);
    try {
      await soumettre(cible, "Stock Entry", mouvement);
      resultat.declarees = quantite;
    } catch (erreur) {
      await deleteDocOnTarget(cible, "Stock Entry", mouvement).catch(() => undefined);
      console.warn(`[pointage] déclaration automatique refusée pour ${nomOrdre}`, erreur);
    }
  } catch (erreur) {
    console.warn(`[pointage] fiche ${fiche} laissée au responsable`, erreur);
  }
  return resultat;
}
