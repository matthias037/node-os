import "server-only";

import { approbationDe } from "@/lib/comptes-relies/depot";
import { receptionOuverteA } from "@/lib/mail/reception-ouverture";
import { lienDApprobation } from "@/lib/microsoft365/approbation";
import { identifiantsComptesPersonnels } from "@/lib/microsoft365/oauth";
import { usageEnEssai, usageOuvert } from "@/lib/microsoft365/ouvertures";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * Ce que l'écran des réglages de la messagerie sait de l'envoi par Microsoft 365
 * pour CET espace : proposé ou non, à l'essai ou non, et de quoi obtenir
 * l'approbation de l'administrateur.
 *
 * Fermé = rien n'est montré : ni bouton, ni lien. Un espace auquel l'envoi
 * n'est pas ouvert ne doit pas trouver de quoi le demander.
 */
export interface OffreMicrosoft {
  ouvert: boolean;
  /** L'espace éprouve la fonction : le bouton d'essai lui est proposé. */
  enEssai: boolean;
  /** Quand l'administrateur a approuvé L'ENVOI — pas seulement l'agenda. */
  approuveLe: string | null;
  /** Le lien à transmettre à l'administrateur du Microsoft 365 de l'entreprise. */
  lienDApprobation: string | null;
  /**
   * La RÉCEPTION des messages est-elle proposée à cet espace ? Son propre
   * réglage (`lib/mail/reception-ouverture.ts`) : l'envoi ouvert ne l'ouvre pas.
   */
  reception: boolean;
  /**
   * Une boîte outlook.com, hotmail ou live se relie-t-elle aussi ? Les mêmes
   * réglages que pour Microsoft 365, et l'application des comptes personnels
   * inscrite chez Microsoft (`MICROSOFT_OUTLOOK_CLIENT_ID`) — sans elle, aucun
   * bouton : il mènerait à un refus.
   */
  outlook: boolean;
}

const FERMEE: OffreMicrosoft = { ouvert: false, enEssai: false, approuveLe: null, lienDApprobation: null, reception: false, outlook: false };

export async function offreMicrosoft(tenantId: string, maintenant: Date = new Date()): Promise<OffreMicrosoft> {
  if (!microsoftOAuthConfigured() || !usageOuvert("courrier", tenantId)) return FERMEE;

  const approbation = await approbationDe(tenantId).catch(() => null);
  return {
    ouvert: true,
    enEssai: usageEnEssai("courrier", tenantId),
    approuveLe: approbation?.usages.includes("courrier") ? approbation.approuveLe : null,
    lienDApprobation: lienDApprobation(tenantId, maintenant),
    reception: receptionOuverteA(tenantId),
    outlook: identifiantsComptesPersonnels() !== null,
  };
}
