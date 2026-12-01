import "server-only";

import { CAPACITES, capaciteAccordee, lectureDesDossiersPermise } from "@/config/microsoft365";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { agendaAccorde, dossiersAccordes, fichiersAccordes, rendezVousAccordes } from "@/lib/google-agenda/oauth";
import { usageEnEssai, usageOuvert } from "@/lib/microsoft365/ouvertures";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * À qui la lecture des dossiers par l'assistant est ouverte, fournisseur par
 * fournisseur.
 *
 * ── Fermée par défaut, à part de tout le reste ──────────────────────────────
 *
 * Un réglage par fournisseur : `GOOGLE_DOSSIERS_ESPACES`, et
 * `MICROSOFT365_DOSSIERS_ESPACES` (`config/microsoft365.ts`). Même grammaire
 * que les autres liaisons (`lib/comptes-relies/ouverture.ts`) : vide = personne,
 * des identifiants d'entreprise = elles (et l'essai), `*` = tous.
 *
 * ⚠️  Le rangement ouvert n'ouvre PAS la lecture, et c'est le point : déposer
 *     des factures dans un dossier à nous et LIRE les dossiers de quelqu'un
 *     sont deux décisions. La seconde demande à Google une autorisation qu'il
 *     classe « restreinte » : tant qu'il ne l'a pas validée pour NØDE OS, elle
 *     ne s'ouvre à aucun client (`ops/LECTURE-DOSSIERS.md`).
 *
 * ⚠️  Pas chez Dropbox : notre application y est déclarée « dossier de
 *     l'application », et ne peut rien voir d'autre que ce dossier. Y lire
 *     ceux de la personne demanderait une autre application.
 */

/** La lecture est-elle proposée à cet espace, chez ce fournisseur ? Le réglage ET nos identifiants. */
export async function dossiersOuvertsA(fournisseur: Fournisseur, tenantId: string): Promise<boolean> {
  if (fournisseur === "microsoft") return microsoftOAuthConfigured() && usageOuvert("dossiers", tenantId);
  return (await getGoogleCredentials()) !== null && espaceOuvert(tenantId, process.env.GOOGLE_DOSSIERS_ESPACES);
}

/** L'espace éprouve-t-il encore cette lecture — nommé dans le réglage, et non couvert par l'étoile ? */
export function dossiersEnEssai(fournisseur: Fournisseur, tenantId: string): boolean {
  return fournisseur === "microsoft" ? usageEnEssai("dossiers", tenantId) : espaceEnEssai(tenantId, process.env.GOOGLE_DOSSIERS_ESPACES);
}

/** Les fournisseurs chez qui cet espace peut ouvrir des dossiers à son assistant. */
export async function fournisseursDeDossiers(tenantId: string): Promise<Fournisseur[]> {
  const ouverts = await Promise.all(FOURNISSEURS.map(async (f) => ((await dossiersOuvertsA(f, tenantId)) ? f : null)));
  return ouverts.filter((f): f is Fournisseur => f !== null);
}

/**
 * Le compte relié a-t-il de quoi LIRE des dossiers ?
 *
 * ⚠️  Pouvoir n'est pas faire : rien n'est lu hors des dossiers que la personne
 *     a cochés (`dossiers_ouverts`), et l'autorisation du rangement n'en est
 *     pas une — elle ne montre que notre dossier.
 */
export function lecturePermise(fournisseur: Fournisseur, portees: readonly string[]): boolean {
  return fournisseur === "microsoft" ? lectureDesDossiersPermise(portees) : dossiersAccordes(portees);
}

/**
 * Ce compte ne porte-t-il QUE la lecture des dossiers — aucune autre fonction
 * durable (agenda, rendez-vous, envoi d'e-mails, rangement) ?
 *
 * C'est ce qui décide du sort du compte quand la personne cesse la lecture :
 * un compte qui ne sert plus à rien n'a pas à rester relié, jeton compris —
 * surtout celui-ci, dont le jeton sait lire tout un stockage.
 */
export function porteQueLesDossiers(fournisseur: Fournisseur, portees: readonly string[]): boolean {
  if (fournisseur === "google") return !agendaAccorde(portees) && !fichiersAccordes(portees) && !rendezVousAccordes(portees);
  return CAPACITES.filter((c) => c.id !== "dossiers" && !c.ponctuelle).every((c) => !capaciteAccordee(portees, c));
}
