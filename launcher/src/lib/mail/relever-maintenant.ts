import "server-only";

import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { boitesRelevees } from "@/lib/mail/depot";
import { comptesARelever, releverLesComptes, type BilanReleve } from "@/lib/mail/relever-choix";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Relever ses boîtes MAINTENANT, sans attendre la tâche de fond.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Signalé par le propriétaire le 15/10/2026 : « les mails mettent beaucoup de
 * temps à arriver quand je compare directement sur ma vraie boîte ».
 *
 * Mesuré sur son site : la relève IMAP est une tâche cron de Frappe
 * (`email_account.pull`), réglée par ses hooks sur `0/10 * * * *`. Elle
 * tournait parfaitement — vingt exécutions d'affilée, toutes `Complete`, à 8
 * ou 11 minutes d'intervalle. Le délai n'était donc pas une panne : c'était la
 * CADENCE. Un message entre entre 0 et 10 minutes après son arrivée, cinq en
 * moyenne. Qui compare côte à côte avec son webmail voit un produit en retard.
 *
 * La cadence a été ramenée à deux minutes, mais cela ne suffit pas : devant
 * l'écran, deux minutes se voient encore. Ce module donne le dernier mot à
 * celui qui regarde — il relève quand on le lui demande.
 *
 * ── Ce que Frappe expose, et ce que cela implique ───────────────────────────
 *
 * `pull_emails` porte `@frappe.whitelist()` : rien à ajouter au bench, notre
 * compte de service l'appelle par l'API. Mais elle relève **dans le fil de la
 * requête** (elle n'enfile rien quand aucune relève n'est déjà en cours) :
 *
 *   • l'appel dure donc des SECONDES, d'où le délai long de `callMethodOnTarget`
 *     (`attendTiers`), et une bride par personne dans la route ;
 *   • il occupe un ouvrier web de Frappe pendant ce temps. Sur une machine à un
 *     processeur, ce n'est pas gratuit : c'est pour cela que cette relève est
 *     déclenchée par un geste ou une arrivée sur l'écran, jamais en boucle.
 *
 * ── ⚠️  CINQ ÉCHECS ET FRAPPE COUPE LA BOÎTE ────────────────────────────────
 *
 * `handle_incoming_connect_error` compte les échecs CONSÉCUTIFS ; au-delà de
 * cinq, il met la boîte entrante hors service (`_disable_broken_incoming_account`),
 * et il faut la réactiver à la main. Trois conséquences, toutes tenues ici :
 *
 *   1. **on ne réessaie JAMAIS** dans ce module : une relève qui échoue est
 *      rapportée, pas relancée. Un bouton qui réessaierait trois fois
 *      consommerait le crédit d'échecs d'un seul clic, et couperait la boîte
 *      de quelqu'un pendant une panne passagère de son hébergeur ;
 *   2. les boîtes sont relevées UNE PAR UNE, et l'échec de l'une ne décide de
 *      rien pour les autres ;
 *   3. le bilan distingue ce qui est entré de ce qui a échoué — l'écran peut
 *      donc dire « votre boîte ne répond pas » au lieu d'un silence qui
 *      passerait pour « aucun nouveau message ».
 *
 * ── Les boîtes Microsoft 365 ne passent pas par ici ──────────────────────────
 *
 * Elles n'ont pas de mot de passe IMAP : c'est le launcher qui les relève, par
 * l'API de Microsoft et avec le jeton de leur titulaire
 * (`lib/mail/releve-service.ts`). Demander à Frappe de les relever ne ferait
 * rien du tout — en silence, puisqu'il n'a rien pour s'y connecter.
 */

export type { BilanReleve };

/** La méthode exposée par Frappe qui relève UNE boîte, dans la foulée. */
export const METHODE_RELEVE =
  "frappe.email.doctype.email_account.email_account.pull_emails";

/** Relève, tout de suite, les boîtes que cette personne a le droit de relever. */
export async function releverMaintenant(
  tenantId: string,
  acces: AccesMail,
): Promise<BilanReleve> {
  // ⚠️  Ses boîtes, pas celles du site. Un salarié ne doit pas pouvoir
  //     déclencher une connexion IMAP sur la boîte de son Dirigeant — même
  //     sans en lire une ligne, ce serait agir sur son courrier.
  const comptes = comptesARelever(await boitesRelevees(tenantId, acces));
  if (comptes.length === 0) return { relevees: 0, echecs: 0 };

  const target = await resolveTenantTarget(tenantId);
  return releverLesComptes(comptes, (compte) =>
    callMethodOnTarget<null>(
      target,
      METHODE_RELEVE,
      { email_account: compte },
      { attendTiers: true },
    ),
  );
}
