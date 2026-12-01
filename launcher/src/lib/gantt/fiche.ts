import type { DocumentFrappe } from "@/lib/erp/api";

/**
 * Ce qu'une fiche de Projets déduit d'un document — hors de tout composant.
 *
 * Règles d'ERPNext vérifiées par bench le 16/09/2026 : une tâche passée
 * « Completed » prend 100 % d'avancement ; avec `completed_on` posé, le projet
 * recalcule son avancement (méthode « Task Completion ») et passe lui-même
 * « Completed » à 100 %.
 */

export const ETATS_TACHE = ["Open", "Working", "Pending Review", "Completed", "Cancelled"] as const;

export interface TransitionTache {
  vers: string;
  libelle: string;
  /** Le geste principal de la fiche, un seul. */
  principale?: boolean;
}

/** Les gestes proposés depuis l'état courant — dans l'ordre du travail. */
export function transitionsTache(statut: string): TransitionTache[] {
  switch (statut) {
    case "Open":
    case "Overdue":
      return [
        { vers: "Working", libelle: "Démarrer", principale: true },
        { vers: "Completed", libelle: "Terminer" },
      ];
    case "Working":
      return [
        { vers: "Completed", libelle: "Terminer", principale: true },
        { vers: "Pending Review", libelle: "À relire" },
      ];
    case "Pending Review":
      return [
        { vers: "Completed", libelle: "Terminer", principale: true },
        { vers: "Working", libelle: "Reprendre" },
      ];
    case "Completed":
    case "Cancelled":
      return [{ vers: "Open", libelle: "Rouvrir" }];
    default:
      return [];
  }
}

/** Ce qu'on envoie à ERPNext pour un changement d'état de tâche. */
export function champsPourEtat(vers: string, aujourdhui: string): Record<string, unknown> {
  if (vers === "Completed") return { status: "Completed", completed_on: aujourdhui, progress: 100 };
  if (vers === "Open") return { status: "Open", completed_on: null, progress: 0 };
  return { status: vers };
}

/** Jours de retard sur une échéance, pour ce qui n'est pas fini. `0` sinon. */
export function retardJours(doc: DocumentFrappe, champEcheance: string, aujourdhui: string): number {
  const statut = String(doc.status ?? "");
  if (["Completed", "Cancelled", "Template"].includes(statut)) return 0;
  const echeance = doc[champEcheance];
  if (typeof echeance !== "string" || !echeance) return 0;
  const jours = Math.floor(
    (Date.parse(`${aujourdhui}T00:00:00Z`) - Date.parse(`${echeance.slice(0, 10)}T00:00:00Z`)) / 86_400_000,
  );
  return jours > 0 ? jours : 0;
}

export function heuresTotales(lignes: readonly Record<string, unknown>[]): number {
  return Math.round(lignes.reduce((s, l) => s + (Number(l.hours) || 0), 0) * 100) / 100;
}

/** « 3 h 30 », « 12 h ». */
export function libelleHeures(heures: number): string {
  const h = Math.floor(heures);
  const m = Math.round((heures - h) * 60);
  return m > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** L'avancement d'un projet, tel que ses tâches le disent : terminées sur total. */
export function avancementParTaches(taches: readonly Record<string, unknown>[]): { faites: number; total: number; pct: number } {
  const utiles = taches.filter((t) => String(t.status ?? "") !== "Cancelled");
  const faites = utiles.filter((t) => String(t.status ?? "") === "Completed").length;
  return { faites, total: utiles.length, pct: utiles.length > 0 ? Math.round((faites / utiles.length) * 100) : 0 };
}
