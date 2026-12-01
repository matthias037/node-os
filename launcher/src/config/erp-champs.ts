import type { ChampPersonnalise } from "@/config/crm-champs";

/**
 * Les champs que NØDE OS ajoute aux doctypes de l'ERP (GPAO, 16/10/2026).
 *
 * Même mécanisme que ceux du CRM (`config/crm-champs.ts`) : posés sur le site
 * de l'entreprise à la première ouverture d'un écran qui s'en sert
 * (`POST /api/erp/champs`), jamais demandés à Frappe avant — un champ inconnu
 * fait échouer TOUTE la requête.
 *
 * ⚠️  Poser un champ personnalisé ajoute une colonne à la table : MariaDB
 *     VALIDE la transaction en cours (mesuré le 16/10/2026). Jamais dans un
 *     essai « annulé à la fin » — l'essai les pose AVANT de compter les tables.
 */

/** Le poste part chez un sous-traitant : traitement, peinture, galvanisation. */
export const CHAMP_SOUS_TRAITANCE = "nodeos_sous_traitance";
/** Le délai du sous-traitant, en jours ouvrés : sa place au planning. */
export const CHAMP_DELAI = "nodeos_delai_jours";
/**
 * Le carnet de maintenance d'une machine (17/10/2026) : tâches préventives,
 * pannes, remises en service — un JSON lu et écrit par `lib/erp/maintenance.ts`.
 */
export const CHAMP_MAINTENANCE = "nodeos_maintenance";
/** La place de la machine dans l'atelier en 3D : position, orientation, forme (`lib/erp/plan-atelier.ts`). */
export const CHAMP_PLAN = "nodeos_plan";
/**
 * Le fournisseur habituel d'un article (17/10/2026). ERPNext le range dans une
 * table par société (`item_defaults`) que nos écrans ne saisissent pas : le
 * calcul des besoins proposait donc ses achats « sans fournisseur ».
 */
export const CHAMP_FOURNISSEUR = "nodeos_fournisseur";
/** Ce qu'est un document joint : plan, certificat matière, PV de contrôle… */
export const CHAMP_CATEGORIE = "nodeos_categorie";

/**
 * La carrosserie (17/10/2026) : un dossier de réparation est un PROJET qui
 * porte le dossier en JSON (`lib/erp/carrosserie.ts`), et en clair
 * l'immatriculation et l'étape — pour chercher et compter sans tout relire.
 */
export const CHAMP_DOSSIER_AUTO = "nodeos_carrosserie";
export const CHAMP_IMMATRICULATION = "nodeos_immatriculation";
export const CHAMP_ETAPE = "nodeos_etape";
/** Les taux horaires de l'atelier, sur la fiche de la société : un JSON (`lireTaux`). */
export const CHAMP_TAUX = "nodeos_taux_carrosserie";

export const CHAMPS_PERSONNALISES_ERP: readonly ChampPersonnalise[] = [
  { dt: "Workstation", fieldname: CHAMP_SOUS_TRAITANCE, label: "Sous-traité", fieldtype: "Check", insert_after: "workstation_type" },
  { dt: "Workstation", fieldname: CHAMP_DELAI, label: "Délai du sous-traitant (jours)", fieldtype: "Int", insert_after: CHAMP_SOUS_TRAITANCE },
  { dt: "Workstation", fieldname: CHAMP_MAINTENANCE, label: "Carnet de maintenance (NØDE OS)", fieldtype: "Long Text", insert_after: CHAMP_DELAI, hidden: 1 },
  { dt: "Workstation", fieldname: CHAMP_PLAN, label: "Place dans l'atelier (NØDE OS)", fieldtype: "Long Text", insert_after: CHAMP_MAINTENANCE, hidden: 1 },
  { dt: "Project", fieldname: CHAMP_IMMATRICULATION, label: "Immatriculation", fieldtype: "Data", insert_after: "customer" },
  { dt: "Project", fieldname: CHAMP_ETAPE, label: "Étape (carrosserie)", fieldtype: "Data", insert_after: CHAMP_IMMATRICULATION },
  { dt: "Project", fieldname: CHAMP_DOSSIER_AUTO, label: "Dossier de réparation (NØDE OS)", fieldtype: "Long Text", insert_after: CHAMP_ETAPE, hidden: 1 },
  { dt: "Company", fieldname: CHAMP_TAUX, label: "Taux de l'atelier de carrosserie (NØDE OS)", fieldtype: "Long Text", insert_after: "default_currency", hidden: 1 },
  { dt: "Item", fieldname: CHAMP_FOURNISSEUR, label: "Fournisseur habituel", fieldtype: "Link", options: "Supplier", insert_after: "lead_time_days" },
  { dt: "File", fieldname: CHAMP_CATEGORIE, label: "Catégorie", fieldtype: "Data", insert_after: "attached_to_field" },
];
