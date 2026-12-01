import "server-only";

import { approbationDe, compteDe } from "@/lib/comptes-relies/depot";
import { estUnFournisseur, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { lienDApprobation } from "@/lib/microsoft365/approbation";
import { rangementDe, type Rangement } from "@/lib/rangement/depot";
import { fichiersAccordes, fournisseursDeRangement, rangementEnEssai } from "@/lib/rangement/ouverture";

/**
 * Ce que l'écran des connecteurs montre du rangement des documents.
 *
 * Calculé au même endroit pour la page (rendue côté serveur) et pour la route
 * qui répond après chaque geste : deux appelants, un seul calcul.
 *
 * ── Qui reçoit quoi ─────────────────────────────────────────────────────────
 *
 * ⚠️  Le rangement est à l'entreprise, réglé par le Dirigeant. Un salarié ne
 *     reçoit RIEN de lui — ni l'adresse du compte, ni le nombre de documents,
 *     ni même s'il existe : seulement que la fonction est proposée à l'espace,
 *     pour que sa tuile dise « Dirigeant ». Ce qui n'est pas envoyé au
 *     navigateur ne peut pas y être retrouvé.
 */

export interface CompteDeRangement {
  /** L'adresse du compte relié de la personne (« prenom@entreprise.fr »). */
  compte: string;
  /** Ce compte a-t-il accordé de quoi déposer des fichiers ? */
  accorde: boolean;
  /** La liaison ne vaut plus : à refaire. */
  rompue: boolean;
  /**
   * Ce compte ne sert QU'AU rangement (Dropbox) : c'est donc ce panneau qui
   * doit offrir de le délier — aucun autre écran ne le montre. Un compte
   * Microsoft 365 ou Google, lui, se délie depuis « Votre agenda ».
   */
  seulementIci: boolean;
}

export interface EtatDuRangement {
  /** Les fournisseurs chez qui cet espace peut ranger. Vide : la fonction lui est fermée. */
  fournisseurs: FournisseurDeCompte[];
  /** Le compte relié de la personne, chez chaque fournisseur ouvert où elle en a un. */
  comptes: Partial<Record<FournisseurDeCompte, CompteDeRangement>>;
  /** Le rangement de l'entreprise. `aMoi` : c'est chez la personne connectée que tout va. */
  rangement: (Rangement & { aMoi: boolean }) | null;
  /** Les fournisseurs que l'espace éprouve encore : l'écran le dit. */
  enEssai: FournisseurDeCompte[];
  /** Microsoft seulement : l'administrateur a approuvé NØDE OS pour les fichiers. */
  approuveLe: string | null;
  /** Microsoft seulement : le lien à transmettre à l'administrateur Microsoft 365. */
  lienDApprobation: string | null;
}

export const SANS_RANGEMENT: EtatDuRangement = {
  fournisseurs: [],
  comptes: {},
  rangement: null,
  enEssai: [],
  approuveLe: null,
  lienDApprobation: null,
};

export async function etatDuRangement(
  session: { tenantId: string; userId: string; isManager: boolean },
  maintenant: Date = new Date(),
): Promise<EtatDuRangement> {
  const fournisseurs = await fournisseursDeRangement(session.tenantId);
  if (fournisseurs.length === 0) return SANS_RANGEMENT;
  if (!session.isManager) return { ...SANS_RANGEMENT, fournisseurs };

  const [rangement, relies, approbation] = await Promise.all([
    rangementDe(session.tenantId),
    Promise.all(fournisseurs.map(async (f) => [f, await compteDe(session.tenantId, session.userId, f)] as const)),
    fournisseurs.includes("microsoft") ? approbationDe(session.tenantId) : Promise.resolve(null),
  ]);

  const comptes: EtatDuRangement["comptes"] = {};
  for (const [f, c] of relies) {
    if (c) comptes[f] = { compte: c.compte, accorde: fichiersAccordes(f, c.portees), rompue: c.rompue, seulementIci: !estUnFournisseur(f) };
  }

  return {
    fournisseurs,
    comptes,
    rangement: rangement ? { ...rangement, aMoi: rangement.userId === session.userId } : null,
    enEssai: fournisseurs.filter((f) => rangementEnEssai(f, session.tenantId)),
    // Une approbation donnée pour l'agenda seulement ne dit rien des fichiers.
    approuveLe: approbation?.usages.includes("fichiers") ? approbation.approuveLe : null,
    lienDApprobation: fournisseurs.includes("microsoft") ? lienDApprobation(session.tenantId, maintenant) : null,
  };
}
