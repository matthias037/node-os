import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import { usageEnEssai, usageOuvert } from "@/lib/microsoft365/ouvertures";

/**
 * À qui la réception des messages d'une boîte Microsoft 365 est ouverte.
 *
 * ── Fermée par défaut, à part de l'envoi ────────────────────────────────────
 *
 * Son réglage à elle : `MICROSOFT365_RECEPTION_ESPACES` (`config/microsoft365.ts`),
 * dans la grammaire des autres (`lib/comptes-relies/ouverture.ts`) : vide =
 * personne, des identifiants d'entreprise = elles (et l'essai), `*` = tous.
 *
 * ⚠️  L'envoi ouvert n'ouvre PAS la réception : faire partir un devis depuis
 *     une boîte et LIRE le courrier de quelqu'un sont deux décisions, et la
 *     seconde demande à Microsoft une autorisation autrement plus large. Elle
 *     doit avoir tenu sur une vraie boîte avant d'être proposée.
 *
 * ⚠️  L'inverse, en revanche, est exigé : la réception suppose l'envoi. La
 *     boîte de la messagerie n'existe que par lui (c'est lui qui la met en
 *     place), et une boîte qu'on relève sans pouvoir y répondre serait une
 *     demi-messagerie. Fermer l'envoi ferme donc aussi la réception.
 */

export const receptionOuverteA = (tenantId: string): boolean => usageOuvert("reception", tenantId) && usageOuvert("courrier", tenantId);

/** L'espace éprouve-t-il encore la réception — nommé dans le réglage, et non couvert par l'étoile ? */
export const receptionEnEssai = (tenantId: string): boolean => receptionOuverteA(tenantId) && usageEnEssai("reception", tenantId);

const RECEPTION = CAPACITES.find((c) => c.id === "reception")!;
const COURRIER = CAPACITES.find((c) => c.id === "courrier")!;

/**
 * Le compte relié porte-t-il de quoi LIRE la boîte ?
 *
 * ⚠️  Pouvoir n'est pas faire : rien n'est relevé sans la demande du titulaire
 *     (`mail_releves_microsoft`).
 */
export const lectureDeLaBoitePermise = (portees: readonly string[]): boolean => capaciteAccordee(portees, RECEPTION);

/** Et de quoi y répondre : l'envoi, sans lequel la boîte n'est pas en place. */
export const envoiPermis = (portees: readonly string[]): boolean => capaciteAccordee(portees, COURRIER);
