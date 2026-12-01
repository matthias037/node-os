import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import type { Absence, Pointage, TypeLien } from "@/lib/planning/creneaux";

/**
 * Ce que le planning d'équipe lit chez Frappe, par le compte de service : les
 * salariés, leurs congés validés, leurs pointages à la borne, et les documents
 * qu'un créneau peut servir.
 *
 * ⚠️  Lu par le COMPTE DE SERVICE, donc sans les droits de la personne : les
 *     routes ne l'appellent que pour le Dirigeant, sauf `fichesDe` qui ne rend
 *     que les fiches d'UNE adresse — celle de la session.
 *
 * ⚠️  Ni motif de congé, ni salaire, ni rien de la fiche au-delà du nom, de la
 *     fonction et du service : un planning se projette en réunion d'équipe.
 */

export interface Salarie {
  /** `Employee.name`, « HR-EMP-00003 ». */
  id: string;
  nom: string;
  fonction: string;
  service: string;
  /** L'adresse de son compte NØDE OS, s'il en a un (`Employee.user_id`). */
  courriel: string | null;
}

/** Vrai si Frappe refuse CE doctype (absent du site, ou interdit au compte de service). */
const refusDurable = (err: unknown) => {
  const statut = (err as { status?: number } | null)?.status;
  return statut === 403 || statut === 404;
};

export async function salariesActifs(cible: FrappeTarget): Promise<Salarie[]> {
  const lignes = await listDocsOnTarget<{
    name: string;
    employee_name?: string | null;
    designation?: string | null;
    department?: string | null;
    user_id?: string | null;
  }>(cible, "Employee", {
    fields: ["name", "employee_name", "designation", "department", "user_id"],
    filters: [["status", "=", "Active"]],
    orderBy: "employee_name asc",
    limit: 500,
  });
  return lignes.map((l) => ({
    id: l.name,
    nom: (l.employee_name ?? "").trim() || l.name,
    fonction: (l.designation ?? "").trim(),
    // « Production - NT » : le suffixe de la société n'apprend rien à l'écran.
    service: (l.department ?? "").replace(/\s+-\s+[A-Z0-9]{1,6}$/, "").trim(),
    courriel: (l.user_id ?? "").trim() || null,
  }));
}

/** Les fiches salarié d'une adresse — celles de la personne connectée. */
export async function fichesDe(cible: FrappeTarget, courriel: string): Promise<string[]> {
  const lignes = await listDocsOnTarget<{ name: string }>(cible, "Employee", {
    fields: ["name"],
    filters: [["user_id", "=", courriel]],
    limit: 5,
  });
  return lignes.map((l) => l.name);
}

/** Les congés validés qui touchent la période. Sans le module RH (refus durable) : aucun. */
export async function absencesEntre(cible: FrappeTarget, du: string, au: string): Promise<Absence[]> {
  try {
    const lignes = await listDocsOnTarget<{ employee: string; from_date: string; to_date: string; half_day?: number }>(
      cible,
      "Leave Application",
      {
        fields: ["employee", "from_date", "to_date", "half_day"],
        filters: [
          ["status", "=", "Approved"],
          ["docstatus", "=", 1],
          ["to_date", ">=", du],
          ["from_date", "<=", au],
        ],
        limit: 1000,
      },
    );
    return lignes.map((l) => ({
      salarie: l.employee,
      du: l.from_date.slice(0, 10),
      au: (l.to_date || l.from_date).slice(0, 10),
      demiJournee: Boolean(l.half_day) && l.from_date.slice(0, 10) === (l.to_date || l.from_date).slice(0, 10),
    }));
  } catch (err) {
    if (refusDurable(err)) return [];
    throw err;
  }
}

/** Les pointages de présence à la borne sur la période. Sans pointage installé : aucun. */
export async function pointagesEntre(cible: FrappeTarget, du: string, au: string): Promise<Pointage[]> {
  try {
    const lignes = await listDocsOnTarget<{ employee: string; time: string; log_type?: string | null }>(
      cible,
      "Employee Checkin",
      {
        fields: ["employee", "time", "log_type"],
        filters: [
          ["time", ">=", `${du} 00:00:00`],
          ["time", "<=", `${au} 23:59:59`],
        ],
        orderBy: "time asc",
        limit: 5000,
      },
    );
    return lignes.map((l) => ({
      salarie: l.employee,
      heure: l.time,
      sens: l.log_type === "IN" || l.log_type === "OUT" ? l.log_type : null,
    }));
  } catch (err) {
    if (refusDurable(err)) return [];
    throw err;
  }
}

export interface DocumentLiable {
  type: TypeLien;
  ref: string;
  libelle: string;
  detail: string;
}

/**
 * Les documents qu'un créneau peut servir, trouvés par un mot : affaires du CRM
 * ouvertes, projets en cours, ordres de fabrication à faire.
 *
 * Chaque source répond seule : un site sans CRM ou sans fabrication rend les
 * deux autres.
 */
export async function chercherDocuments(cible: FrappeTarget, mot: string): Promise<DocumentLiable[]> {
  const q = `%${mot.replace(/[\\%_]/g, "\\$&")}%`;
  const essayer = async <T,>(travail: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await travail();
    } catch (err) {
      if (refusDurable(err)) return [];
      throw err;
    }
  };
  const [affaires, projets, ordres] = await Promise.all([
    essayer(() =>
      listDocsOnTarget<{ name: string; organization?: string | null; status?: string | null }>(cible, "CRM Deal", {
        fields: ["name", "organization", "status"],
        filters: [["status", "not in", ["Won", "Lost"]]],
        orFilters: [["organization", "like", q], ["name", "like", q]],
        orderBy: "modified desc",
        limit: 8,
      }),
    ),
    essayer(() =>
      listDocsOnTarget<{ name: string; project_name?: string | null }>(cible, "Project", {
        fields: ["name", "project_name"],
        filters: [["status", "=", "Open"]],
        orFilters: [["project_name", "like", q], ["name", "like", q]],
        orderBy: "modified desc",
        limit: 8,
      }),
    ),
    essayer(() =>
      listDocsOnTarget<{ name: string; item_name?: string | null; qty?: number | null }>(cible, "Work Order", {
        fields: ["name", "item_name", "qty"],
        filters: [["status", "not in", ["Completed", "Stopped", "Cancelled", "Closed"]], ["docstatus", "<", 2]],
        orFilters: [["item_name", "like", q], ["name", "like", q], ["production_item", "like", q]],
        orderBy: "modified desc",
        limit: 8,
      }),
    ),
  ]);
  return [
    ...affaires.map((a) => ({ type: "affaire" as const, ref: a.name, libelle: (a.organization ?? "").trim() || a.name, detail: `Affaire ${a.name}` })),
    ...projets.map((p) => ({ type: "projet" as const, ref: p.name, libelle: (p.project_name ?? "").trim() || p.name, detail: `Projet ${p.name}` })),
    ...ordres.map((o) => ({
      type: "ordre" as const,
      ref: o.name,
      libelle: `${(o.item_name ?? "").trim() || o.name}${o.qty ? ` × ${o.qty}` : ""}`,
      detail: `Ordre de fabrication ${o.name}`,
    })),
  ];
}
