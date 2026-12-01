/**
 * Compatibilité — types et constantes partagés avec l'interface.
 *
 * ⚠️  Ce module ne provisionne plus rien. L'ancienne `provisionNewUser()` ne
 *     persistait aucune donnée (il n'y avait pas de base) et appelait
 *     `frappe.client.insert`, méthode non whitelistée dans Frappe v15 — l'appel
 *     ne pouvait pas aboutir.
 *
 *     Le provisionnement réel vit dans `lib/tenancy/provisioning.ts`, et la
 *     définition des forfaits dans `config/plans.ts`, seule source de vérité
 *     côté serveur.
 *
 * Ce fichier ne subsiste que pour les composants client, qui ont besoin des
 * types et d'un catalogue de rôles affichable sans requête.
 */

import type { PlanId } from "@/config/plans";

/** @deprecated Utiliser `PlanId` de `@/config/plans`. */
export type PlanType = PlanId;

export type UserRole = "manager" | "employee";

export interface AppRoleMapping {
  appKey: string;
  frappeRole: string;
  labelFr: string;
  minPlan: PlanType;
}

/**
 * Catalogue affiché par l'interface de gestion d'équipe.
 *
 * ⚠️  Copie de présentation, PAS une autorité. La table `app_role_catalog` en
 *     base est la référence, et c'est elle que le serveur consulte pour décider.
 *     Une divergence ici ne peut donc pas élargir des droits — au pire elle
 *     affiche un rôle que le serveur refusera.
 */
export const APP_ROLE_CATALOG: AppRoleMapping[] = [
  { appKey: "crm", frappeRole: "Sales User", labelFr: "Commercial", minPlan: "freemium" },
  { appKey: "crm", frappeRole: "Sales Manager", labelFr: "Responsable Commercial", minPlan: "starter" },
  { appKey: "erp", frappeRole: "Stock User", labelFr: "Gestionnaire Stock & Achats", minPlan: "starter" },
  { appKey: "erp", frappeRole: "Manufacturing User", labelFr: "Atelier & stock", minPlan: "starter" },
  { appKey: "erp", frappeRole: "Accounts User", labelFr: "Comptable / Facturation", minPlan: "starter" },
  { appKey: "erp", frappeRole: "Accounts Manager", labelFr: "Responsable Comptabilité", minPlan: "starter" },
  { appKey: "rh", frappeRole: "HR User", labelFr: "Gestionnaire RH", minPlan: "starter" },
  { appKey: "rh", frappeRole: "HR Manager", labelFr: "Responsable RH", minPlan: "starter" },
  { appKey: "gantt", frappeRole: "Projects User", labelFr: "Membre de Projet", minPlan: "starter" },
  { appKey: "gantt", frappeRole: "Projects Manager", labelFr: "Chef de Projet", minPlan: "starter" },
];

/** Données collectées par l'assistant d'inscription. */
export interface OnboardingQCMData {
  fullName: string;
  email: string;
  companyName: string;
  role: UserRole;
  /**
   * ⚠️  Conservé pour l'affichage du tunnel uniquement. Le serveur IGNORE ce
   *     champ : tout tenant naît `freemium`, et seul le webhook Stripe fait
   *     évoluer le forfait. C'était le trou principal de l'inscription.
   */
  plan?: PlanType;
  selectedModules?: string[];
  teamSize?: number;
  invitedEmails?: string[];
  customAppRoles?: Record<string, string>;
  password?: string;
}
