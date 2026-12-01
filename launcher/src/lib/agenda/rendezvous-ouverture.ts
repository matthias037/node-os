import "server-only";

import { CAPACITES, capaciteAccordee, lectureDesRendezVousPermise } from "@/config/microsoft365";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { agendaAccorde, dossiersAccordes, fichiersAccordes, rendezVousAccordes } from "@/lib/google-agenda/oauth";
import { usageEnEssai, usageOuvert } from "@/lib/microsoft365/ouvertures";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * À qui la lecture des rendez-vous est ouverte, fournisseur par fournisseur.
 *
 * ── Fermée par défaut, à part de tout le reste ──────────────────────────────
 *
 * Un réglage par fournisseur : `GOOGLE_RENDEZVOUS_ESPACES`, et
 * `MICROSOFT365_RENDEZVOUS_ESPACES` (`config/microsoft365.ts`). Même grammaire
 * que les autres liaisons (`lib/comptes-relies/ouverture.ts`) : vide = personne,
 * des identifiants d'entreprise = elles (et l'essai), `*` = tous.
 *
 * ⚠️  L'agenda ouvert n'ouvre PAS la lecture, et c'est le point : écrire des
 *     échéances dans un calendrier à part et LIRE les rendez-vous de quelqu'un
 *     sont deux décisions. La seconde doit avoir tenu sur un vrai compte avant
 *     d'être proposée — et chez Google, l'autorisation qu'elle demande doit
 *     avoir été validée.
 */

/** La lecture est-elle proposée à cet espace, chez ce fournisseur ? Le réglage ET nos identifiants. */
export async function rendezVousOuvertsA(fournisseur: Fournisseur, tenantId: string): Promise<boolean> {
  if (fournisseur === "microsoft") return microsoftOAuthConfigured() && usageOuvert("rendezvous", tenantId);
  return (await getGoogleCredentials()) !== null && espaceOuvert(tenantId, process.env.GOOGLE_RENDEZVOUS_ESPACES);
}

/** L'espace éprouve-t-il encore cette lecture — nommé dans le réglage, et non couvert par l'étoile ? */
export function rendezVousEnEssai(fournisseur: Fournisseur, tenantId: string): boolean {
  return fournisseur === "microsoft" ? usageEnEssai("rendezvous", tenantId) : espaceEnEssai(tenantId, process.env.GOOGLE_RENDEZVOUS_ESPACES);
}

/** Les fournisseurs chez qui cet espace peut faire lire ses rendez-vous. */
export async function fournisseursDeRendezVous(tenantId: string): Promise<Fournisseur[]> {
  const ouverts = await Promise.all(FOURNISSEURS.map(async (f) => ((await rendezVousOuvertsA(f, tenantId)) ? f : null)));
  return ouverts.filter((f): f is Fournisseur => f !== null);
}

/**
 * Le compte relié a-t-il de quoi LIRE les rendez-vous ?
 *
 * ⚠️  Pouvoir n'est pas faire : rien n'est lu sans la demande de la personne
 *     (`rendezvous_lectures`). Chez Microsoft, qui a relié son agenda porte
 *     déjà de quoi le lire — c'est précisément pourquoi la demande existe.
 */
export function lecturePermise(fournisseur: Fournisseur, portees: readonly string[]): boolean {
  return fournisseur === "microsoft" ? lectureDesRendezVousPermise(portees) : rendezVousAccordes(portees);
}

/**
 * Ce compte ne porte-t-il QUE la lecture des rendez-vous — aucune autre
 * fonction durable (agenda, envoi d'e-mails, rangement, lecture des dossiers) ?
 *
 * C'est ce qui décide du sort du compte quand la personne cesse la lecture :
 * un compte qui ne sert plus à rien n'a pas à rester relié, jeton compris.
 *
 * ⚠️  Chez Google, chaque fonction durable se nomme ICI : en oublier une, c'est
 *     délier — et faire révoquer chez Google — un compte qui sert encore. (Chez
 *     Microsoft, la liste des fonctions fait foi : une de plus y est comptée
 *     d'office.)
 */
export function porteQueLaLecture(fournisseur: Fournisseur, portees: readonly string[]): boolean {
  if (fournisseur === "google") return !agendaAccorde(portees) && !fichiersAccordes(portees) && !dossiersAccordes(portees);
  return CAPACITES.filter((c) => c.id !== "rendezvous" && !c.ponctuelle).every((c) => !capaciteAccordee(portees, c));
}
