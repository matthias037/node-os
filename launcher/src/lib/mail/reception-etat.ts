import "server-only";

import { approbationDe, compteDe } from "@/lib/comptes-relies/depot";
import { envoiPermis, lectureDeLaBoitePermise, receptionEnEssai, receptionOuverteA } from "@/lib/mail/reception-ouverture";
import { maReleve, type EtatDeReleve } from "@/lib/mail/releve-depot";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * Ce que l'écran des réglages de la messagerie sait de la réception des
 * messages Microsoft 365, pour CETTE personne.
 *
 * Fermée = rien n'est montré : ni bouton, ni mention. Un espace auquel la
 * réception n'est pas ouverte ne doit pas trouver de quoi la demander — mais
 * une relève déjà en service reste visible, pour pouvoir l'arrêter.
 */
export interface EtatDeMaReception {
  ouverte: boolean;
  /** L'espace éprouve encore la fonction. */
  enEssai: boolean;
  /**
   * Le compte relié porte déjà de quoi lire et envoyer : un clic suffit, sans
   * repasser chez Microsoft.
   */
  autorisee: boolean;
  /** Quand l'administrateur Microsoft 365 a approuvé LA RÉCEPTION — pas seulement l'envoi. */
  approuveLe: string | null;
  /** La relève de sa boîte : en service, arrêtée d'office, ou `null` si elle ne l'a jamais demandée. */
  releve: EtatDeReleve | null;
}

export const SANS_RECEPTION: EtatDeMaReception = { ouverte: false, enEssai: false, autorisee: false, approuveLe: null, releve: null };

export async function etatDeMaReception(tenantId: string, userId: string): Promise<EtatDeMaReception> {
  const ouverte = microsoftOAuthConfigured() && receptionOuverteA(tenantId);
  const releve = await maReleve(tenantId, userId);
  // Ni ouverte, ni en place : rien à dire, et rien d'autre à lire.
  if (!ouverte && !releve) return SANS_RECEPTION;

  const [compte, approbation] = await Promise.all([
    compteDe(tenantId, userId, "microsoft").catch(() => null),
    approbationDe(tenantId).catch(() => null),
  ]);
  return {
    ouverte,
    enEssai: ouverte && receptionEnEssai(tenantId),
    autorisee: Boolean(compte && !compte.rompue && lectureDeLaBoitePermise(compte.portees) && envoiPermis(compte.portees)),
    approuveLe: approbation?.usages.includes("reception") ? approbation.approuveLe : null,
    releve,
  };
}
