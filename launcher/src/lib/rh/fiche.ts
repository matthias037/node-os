import type { DocumentFrappe } from "@/lib/erp/api";

/**
 * Ce qu'une fiche du RH déduit d'un document — hors de tout composant, pour
 * être testé sans navigateur.
 *
 * Les règles sont celles de HRMS, vérifiées par bench le 16/09/2026 :
 *   • une demande de congé ne se valide qu'« Approved » ou « Rejected » —
 *     jamais « Open » ; approuver = poser l'état PUIS valider ;
 *   • une note de frais se valide « Approved » ou « Rejected » ; ses lignes
 *     doivent porter un montant SANCTIONNÉ, sinon le total accordé vaut 0 et
 *     rien ne se rembourse — le Desk le copie côté navigateur, pas l'API ;
 *   • un salarié ne part pas sans date de sortie.
 */

/** Une demande de congé encore en brouillon, sur laquelle on peut statuer. */
export function peutStatuerConge(doc: DocumentFrappe): boolean {
  return doc.docstatus === 0 && String(doc.status ?? "Open") === "Open";
}

/** Une note de frais en brouillon, sur laquelle on peut statuer. */
export function peutStatuerNote(doc: DocumentFrappe): boolean {
  return doc.docstatus === 0 && String(doc.approval_status ?? "Draft") === "Draft";
}

/** Une note validée, approuvée, pas encore remboursée. */
export function peutRembourser(doc: DocumentFrappe): boolean {
  const accorde = Number(doc.total_sanctioned_amount) || 0;
  const rembourse = Number(doc.total_amount_reimbursed) || 0;
  return doc.docstatus === 1 && String(doc.approval_status) === "Approved" && accorde - rembourse > 0.005;
}

export function resteARembourser(doc: DocumentFrappe): number {
  const reste = (Number(doc.total_sanctioned_amount) || 0) - (Number(doc.total_amount_reimbursed) || 0);
  return reste > 0 ? reste : 0;
}

/**
 * Les lignes d'une note de frais telles qu'on les renvoie à HRMS au moment
 * d'approuver : le montant sanctionné posé (un montant déjà réduit est gardé),
 * et le centre de coûts de l'en-tête sur chaque ligne qui n'en a pas.
 *
 * ⚠️  Vérifié par bench : HRMS pose le centre de coûts sur l'EN-TÊTE à
 *     l'enregistrement, pas sur les lignes — c'est le formulaire du Desk qui
 *     le recopie. À la validation, `validate_account_details` exige pourtant
 *     un centre par ligne. Sans cette copie, aucune note saisie par nos écrans
 *     ne se valide.
 */
export function lignesSanctionnees(
  lignes: readonly Record<string, unknown>[],
  centreCouts?: unknown,
): Record<string, unknown>[] {
  const centre = typeof centreCouts === "string" && centreCouts ? centreCouts : null;
  return lignes.map((l) => {
    const montant = Number(l.amount) || 0;
    const deja = Number(l.sanctioned_amount) || 0;
    return {
      ...l,
      sanctioned_amount: deja > 0 ? deja : montant,
      ...(!l.cost_center && centre ? { cost_center: centre } : {}),
    };
  });
}

export interface SoldeConge {
  type: string;
  attribues: number;
  pris: number;
  enAttente: number;
  restants: number;
}

/** Le solde par type, tel que `get_leave_details` le rend. */
export function soldesDepuisDetails(details: unknown): SoldeConge[] {
  const alloc = (details as { leave_allocation?: Record<string, Record<string, unknown>> } | null)?.leave_allocation;
  if (!alloc || typeof alloc !== "object") return [];
  return Object.entries(alloc).map(([type, s]) => ({
    type,
    attribues: Number(s.total_leaves) || 0,
    pris: Number(s.leaves_taken) || 0,
    enAttente: Number(s.leaves_pending_approval) || 0,
    restants: Number(s.remaining_leaves) || 0,
  }));
}

/** « 2 ans et 3 mois », « 4 mois », « ce mois-ci ». */
export function anciennete(dateEntree: unknown, aujourdhui: string): string | null {
  if (typeof dateEntree !== "string" || !dateEntree) return null;
  const debut = new Date(`${dateEntree.slice(0, 10)}T00:00:00Z`);
  const fin = new Date(`${aujourdhui}T00:00:00Z`);
  if (Number.isNaN(debut.getTime()) || fin < debut) return null;
  let mois = (fin.getUTCFullYear() - debut.getUTCFullYear()) * 12 + (fin.getUTCMonth() - debut.getUTCMonth());
  if (fin.getUTCDate() < debut.getUTCDate()) mois -= 1;
  const ans = Math.floor(mois / 12);
  const reste = mois % 12;
  if (mois <= 0) return "ce mois-ci";
  const partAns = ans > 0 ? `${ans} an${ans > 1 ? "s" : ""}` : "";
  const partMois = reste > 0 ? `${reste} mois` : "";
  return [partAns, partMois].filter(Boolean).join(" et ");
}

/** Un salarié « parti » exige une date de sortie : HRMS la refuse sinon. */
export function departValide(statut: string, dateSortie: unknown): boolean {
  return statut !== "Left" || (typeof dateSortie === "string" && dateSortie.length >= 10);
}
