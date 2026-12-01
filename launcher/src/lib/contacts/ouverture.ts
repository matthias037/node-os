import "server-only";

import { planAllows, type PlanId } from "@/config/plans";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { usageOuvert } from "@/lib/microsoft365/ouvertures";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

/**
 * À qui l'import des contacts est ouvert, fournisseur par fournisseur.
 *
 * Fermé par défaut, comme le reste : `GOOGLE_CONTACTS_ESPACES` et
 * `MICROSOFT365_CONTACTS_ESPACES` (vide = personne ; des identifiants
 * d'entreprise ; `*` = tous). Chaque import a son réglage — relier son agenda
 * n'ouvre pas la lecture de son carnet, et l'inverse.
 */
export async function contactsOuverts(fournisseur: Fournisseur, tenantId: string): Promise<boolean> {
  if (fournisseur === "google") {
    return (await getGoogleCredentials()) !== null && espaceOuvert(tenantId, process.env.GOOGLE_CONTACTS_ESPACES);
  }
  return microsoftOAuthConfigured() && usageOuvert("contacts", tenantId);
}

/** Les fournisseurs dont cet espace peut importer les contacts. */
export async function fournisseursDeContacts(tenantId: string): Promise<Fournisseur[]> {
  const ouverts = await Promise.all(FOURNISSEURS.map(async (f) => ((await contactsOuverts(f, tenantId)) ? f : null)));
  return ouverts.filter((f): f is Fournisseur => f !== null);
}

/** Ce qu'il faut savoir d'une personne pour dire si l'import lui est proposé. */
export interface PersonneDuCrm {
  tenantId: string;
  userId: string;
  isManager: boolean;
  plan: PlanId;
}

/**
 * Importer des contacts, c'est créer des PISTES : sans CRM au forfait, ou sans
 * l'écran des pistes (que le Dirigeant peut retirer à un salarié), il n'y a
 * rien à proposer — un carnet relu ne mènerait qu'à des refus de Frappe.
 *
 * ⚠️  De l'ordre dans l'outil, pas une garde de données : c'est Frappe, avec la
 *     session de la personne, qui juge de chaque piste créée.
 */
export async function pistesOuvertesA(personne: PersonneDuCrm): Promise<boolean> {
  if (!planAllows(personne.plan, "crm")) return false;
  if (personne.isManager) return true;
  return pageAutorisee(await pagesRefusees(personne.tenantId, personne.userId), "crm", "pistes");
}

/** Les fournisseurs dont CETTE personne peut relire le carnet. */
export async function fournisseursDeContactsPour(personne: PersonneDuCrm): Promise<Fournisseur[]> {
  return (await pistesOuvertesA(personne)) ? fournisseursDeContacts(personne.tenantId) : [];
}
