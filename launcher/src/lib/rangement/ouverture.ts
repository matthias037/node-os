import "server-only";

import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import { FOURNISSEURS_DE_COMPTE, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { fichiersAccordes as fichiersGoogleAccordes } from "@/lib/google-agenda/oauth";
import { usageEnEssai, usageOuvert } from "@/lib/microsoft365/ouvertures";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * À qui le rangement des documents est ouvert, fournisseur par fournisseur.
 *
 * ── Fermé par défaut, à part de tout le reste ───────────────────────────────
 *
 * Un réglage par fournisseur : `GOOGLE_DRIVE_ESPACES`,
 * `MICROSOFT365_FICHIERS_ESPACES` (`config/microsoft365.ts`). Même grammaire que les autres liaisons
 * (`lib/comptes-relies/ouverture.ts`) : vide = personne, des identifiants
 * d'entreprise = elles (et l'essai), `*` = tous.
 *
 * ⚠️  L'agenda ouvert n'ouvre PAS le rangement, et l'inverse : déposer les
 *     factures d'une entreprise chez un tiers est une autre décision que
 *     d'écrire des échéances dans un agenda, et chacune doit avoir tenu sur un
 *     vrai compte avant d'être proposée.
 */

const FICHIERS_MICROSOFT = CAPACITES.find((c) => c.id === "fichiers")!;

/** Le rangement est-il proposé à cet espace, chez ce fournisseur ? Le réglage ET nos identifiants. */
export async function rangementOuvertA(fournisseur: FournisseurDeCompte, tenantId: string): Promise<boolean> {
  if (fournisseur === "microsoft") return microsoftOAuthConfigured() && usageOuvert("fichiers", tenantId);
  return (await getGoogleCredentials()) !== null && espaceOuvert(tenantId, process.env.GOOGLE_DRIVE_ESPACES);
}

/** L'espace éprouve-t-il encore ce rangement — nommé dans le réglage, et non couvert par l'étoile ? */
export function rangementEnEssai(fournisseur: FournisseurDeCompte, tenantId: string): boolean {
  if (fournisseur === "microsoft") return usageEnEssai("fichiers", tenantId);
  return espaceEnEssai(tenantId, process.env.GOOGLE_DRIVE_ESPACES);
}

/** Les fournisseurs chez qui cet espace peut ranger — dans l'ordre où l'écran les propose. */
export async function fournisseursDeRangement(tenantId: string): Promise<FournisseurDeCompte[]> {
  const ouverts = await Promise.all(FOURNISSEURS_DE_COMPTE.map(async (f) => ((await rangementOuvertA(f, tenantId)) ? f : null)));
  return ouverts.filter((f): f is FournisseurDeCompte => f !== null);
}

/** Le compte relié a-t-il accordé de quoi déposer des fichiers ? */
export function fichiersAccordes(fournisseur: FournisseurDeCompte, portees: readonly string[]): boolean {
  if (fournisseur === "microsoft") return capaciteAccordee(portees, FICHIERS_MICROSOFT);
  return fichiersGoogleAccordes(portees);
}
