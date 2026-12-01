/**
 * Ce que le rangement dépose chez la personne : la liste, fermée, des
 * documents de l'entreprise qui y vont — et d'où ils viennent chez Frappe.
 *
 * ── Deux natures, et pas davantage pour commencer ───────────────────────────
 *
 * Les devis et les factures de VENTE validés : ce sont les documents qu'une
 * entreprise transmet (à son client, à son comptable) et qu'elle veut retrouver
 * hors du logiciel. Un avoir est une facture — il suit les factures.
 *
 * ⚠️  « Validé » veut dire `docstatus = 1` chez Frappe. Un brouillon change
 *     encore : le déposer ferait traîner dans le dossier du client un devis qui
 *     n'a jamais été envoyé, à un prix qui n'est plus le bon.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucune dépendance serveur.
 */

export type NatureId = "factures" | "devis";

export interface Nature {
  id: NatureId;
  /** Le type de document chez Frappe. */
  doctype: "Sales Invoice" | "Quotation";
  /** Le champ qui porte la date du document : c'est son ANNÉE qui choisit le sous-dossier. */
  champDate: "posting_date" | "transaction_date";
  /** Le nom du dossier, tel qu'il apparaît chez la personne. */
  dossier: string;
  /** Ce que l'écran propose de cocher. */
  titre: string;
  detail: string;
}

export const NATURES: readonly Nature[] = [
  {
    id: "factures",
    doctype: "Sales Invoice",
    champDate: "posting_date",
    dossier: "Factures",
    titre: "Vos factures",
    detail: "Chaque facture de vente validée, et chaque avoir.",
  },
  {
    id: "devis",
    doctype: "Quotation",
    champDate: "transaction_date",
    dossier: "Devis",
    titre: "Vos devis",
    detail: "Chaque devis validé.",
  },
];

export const NATURES_PAR_DEFAUT: readonly NatureId[] = ["factures", "devis"];

export const natureParId = (id: string): Nature | undefined => NATURES.find((n) => n.id === id);

/** Ce qu'une requête a envoyé, réduit aux natures connues, sans doublon, dans l'ordre du catalogue. */
export function naturesPropres(valeur: unknown): NatureId[] {
  if (!Array.isArray(valeur)) return [];
  return NATURES.filter((n) => valeur.includes(n.id)).map((n) => n.id);
}

/**
 * D'où part le rangement.
 *
 *   • `maintenant` — ce qui est validé à partir de l'activation ;
 *   • `annee`      — aussi ce qui l'a été depuis le 1er janvier de l'année en
 *                    cours : le dossier que le comptable demande en premier.
 */
export type Depart = "maintenant" | "annee";

export const DEPARTS: ReadonlyArray<{ id: Depart; titre: string; detail: string }> = [
  { id: "maintenant", titre: "À partir d'aujourd'hui", detail: "Ce que vous validerez désormais." },
  { id: "annee", titre: "Depuis le 1er janvier", detail: "Aussi ce qui a déjà été validé cette année." },
];

export const estUnDepart = (valeur: unknown): valeur is Depart => valeur === "maintenant" || valeur === "annee";

/**
 * L'horodatage d'où part le rangement, écrit comme Frappe écrit `modified` :
 * en heure murale du site (« 2026-10-07 19:42:10 »). C'est à lui que la
 * première passe compare les documents.
 *
 * ⚠️  Le repère est la dernière MODIFICATION du document validé, pas sa date :
 *     Frappe ne garde pas l'instant de la validation. Une facture plus ancienne
 *     que l'on règle après l'activation change, et est donc rangée elle aussi —
 *     dans le dossier de SON année.
 */
export function horodatageDeDepart(depart: Depart, maintenantFrappe: string): string {
  return depart === "annee" ? `${maintenantFrappe.slice(0, 4)}-01-01 00:00:00` : maintenantFrappe;
}

/** Le nom du dossier que NØDE OS crée chez Google. Chez Microsoft, c'est lui qui nomme le dossier de l'application. */
export const NOM_DU_DOSSIER = "NØDE OS";

/**
 * Au-delà, un document n'est pas déposé. C'est la limite du dépôt en une seule
 * requête chez Google ; un devis ou une facture qui la dépasse est une anomalie
 * (une image de plusieurs mégaoctets dans l'en-tête), et l'écran le dit.
 */
export const TAILLE_MAX_OCTETS = 5 * 1024 * 1024;
