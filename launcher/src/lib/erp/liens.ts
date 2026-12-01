/**
 * Ce qui empêche Frappe de supprimer un document, et ce qu'on peut en faire.
 *
 * ── Ce qui a été mesuré le 15/09/2026 ─────────────────────────────────────
 *
 * Douze pistes ajoutées par l'assistant du CRM, chacune avec sa note (l'adresse
 * et le secteur du fichier). Aucune ne se supprimait : Frappe refuse d'effacer
 * une fiche que référence une autre, et répondait « Impossible de supprimer ou
 * d'annuler, car CRM Lead CRM-LEAD-2026-00005 est associé à FCRM Note
 * jlhu0ju74b » — affiché tel quel, sans qu'on sache quoi faire.
 *
 * L'application Vue de Frappe CRM, elle, supprime les notes, relances et appels
 * AVEC la fiche. Les écrans du CRM de NØDE OS font désormais de même — pour ces
 * documents-là seulement : une AFFAIRE rattachée à une piste n'a rien de
 * subordonné, et l'effacer au passage détruirait une vente en cours.
 */

/** Ce qui n'a pas de sens sans sa fiche, et part donc avec elle. */
export const RATTACHES_SUBORDONNES: ReadonlySet<string> = new Set([
  "FCRM Note",
  "CRM Task",
  "CRM Call Log",
  "CRM Notification",
]);

export interface DocumentLie {
  doctype: string;
  nom: string;
  titre: string;
}

/** [singulier, pluriel, féminin] — dans les mots du client, pas ceux de Frappe. */
const LIBELLES: Record<string, [string, string, boolean]> = {
  "FCRM Note": ["note", "notes", true],
  "CRM Task": ["relance", "relances", true],
  "CRM Call Log": ["appel", "appels", false],
  "CRM Notification": ["notification", "notifications", true],
  "CRM Deal": ["affaire", "affaires", true],
  "CRM Lead": ["piste", "pistes", true],
  "CRM Organization": ["entreprise", "entreprises", true],
  Contact: ["interlocuteur", "interlocuteurs", false],
  Quotation: ["devis", "devis", false],
  "Sales Order": ["commande client", "commandes client", true],
  "Sales Invoice": ["facture de vente", "factures de vente", true],
  "Purchase Invoice": ["facture d'achat", "factures d'achat", true],
  "Delivery Note": ["bon de livraison", "bons de livraison", false],
  "Payment Entry": ["paiement", "paiements", false],
  "Journal Entry": ["écriture", "écritures", true],
  "Stock Entry": ["mouvement de stock", "mouvements de stock", false],
  Customer: ["client", "clients", false],
  Supplier: ["fournisseur", "fournisseurs", false],
  Item: ["article", "articles", false],
  Employee: ["salarié", "salariés", false],
  Project: ["projet", "projets", false],
  Task: ["tâche", "tâches", true],
  // Le reste des registres (16/09/2026) : un geste groupé compte ce qu'il a
  // fait — « 3 réceptions validées » — et l'accord se joue ici.
  "Purchase Order": ["commande fournisseur", "commandes fournisseur", true],
  "Purchase Receipt": ["réception", "réceptions", true],
  Account: ["compte", "comptes", false],
  Warehouse: ["entrepôt", "entrepôts", false],
  BOM: ["nomenclature", "nomenclatures", true],
  "Work Order": ["ordre de fabrication", "ordres de fabrication", false],
  "Job Card": ["fiche de travail", "fiches de travail", true],
  Workstation: ["poste de travail", "postes de travail", false],
  Operation: ["opération", "opérations", true],
  Routing: ["gamme", "gammes", true],
  Department: ["service", "services", false],
  Designation: ["poste", "postes", false],
  "Leave Application": ["congé", "congés", false],
  "Leave Allocation": ["attribution de congés", "attributions de congés", true],
  Attendance: ["présence", "présences", true],
  "Holiday List": ["calendrier de jours fériés", "calendriers de jours fériés", false],
  "Salary Slip": ["bulletin de paie", "bulletins de paie", false],
  "Expense Claim": ["note de frais", "notes de frais", true],
  Timesheet: ["feuille de temps", "feuilles de temps", true],
  "Activity Type": ["type d'activité", "types d'activité", false],
  "CRM Product": ["produit", "produits", false],
};

/** Le nom français d'un doctype et son genre, pour compter et accorder. */
export function genreDoctype(
  doctype: string,
): { un: string; des: string; feminin: boolean } | null {
  const l = LIBELLES[doctype];
  return l ? { un: l[0], des: l[1], feminin: l[2] } : null;
}

/** Sépare ce qui part avec la fiche de ce qui empêche de la supprimer. */
export function classerRattaches(documents: readonly DocumentLie[]): {
  subordonnes: DocumentLie[];
  bloquants: DocumentLie[];
} {
  const subordonnes: DocumentLie[] = [];
  const bloquants: DocumentLie[] = [];
  for (const d of documents) {
    (RATTACHES_SUBORDONNES.has(d.doctype) ? subordonnes : bloquants).push(d);
  }
  return { subordonnes, bloquants };
}

/** « 1 note et 2 relances », dans l'ordre où Frappe les rend. */
export function decompteRattaches(documents: readonly DocumentLie[]): string {
  const parType = new Map<string, number>();
  for (const d of documents) parType.set(d.doctype, (parType.get(d.doctype) ?? 0) + 1);
  const morceaux = [...parType].map(([doctype, n]) => {
    const libelle = LIBELLES[doctype];
    if (!libelle) return `${n} « ${doctype} »`;
    return `${n} ${n > 1 ? libelle[1] : libelle[0]}`;
  });
  if (morceaux.length <= 1) return morceaux.join("");
  return `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}`;
}

/**
 * Le refus de Frappe quand un document est référencé ailleurs, rendu lisible.
 *
 * Frappe écrit « … car CRM Lead X est associé à FCRM Note Y » en français, et
 * « … because CRM Lead X is linked with FCRM Note Y » en anglais — suivis, pour
 * une ligne de tableau, de sa position. Le type peut contenir des espaces ; le
 * nom du document, jamais : c'est le dernier mot.
 *
 * Rend `null` pour tout autre message.
 */
export function messageLienExistant(texte: string): string | null {
  const trouve = /(?:est\s+associée?\s+à|est\s+liée?\s+à|is\s+linked\s+with)\s+(.+)$/i.exec(texte.trim());
  if (!trouve) return null;
  const reste = trouve[1]
    .replace(/[.;]\s*$/, "")
    .replace(/\s+(?:at\s+Row|à\s+la\s+ligne|ligne)\s*:?\s*\d+\s*$/i, "")
    .trim();
  const espace = reste.lastIndexOf(" ");
  if (espace <= 0) return null;
  const doctype = reste.slice(0, espace).trim();
  const nom = reste.slice(espace + 1).trim();

  const libelle = LIBELLES[doctype];
  if (!libelle) {
    return `Impossible de supprimer : le document « ${doctype} » ${nom} s'y rattache. Supprimez-le d'abord, ou retirez-en le lien.`;
  }
  const [singulier, , feminin] = libelle;
  return feminin
    ? `Impossible de supprimer : une ${singulier} s'y rattache (${nom}). Supprimez-la d'abord, ou retirez-en le lien.`
    : `Impossible de supprimer : un ${singulier} s'y rattache (${nom}). Supprimez-le d'abord, ou retirez-en le lien.`;
}
