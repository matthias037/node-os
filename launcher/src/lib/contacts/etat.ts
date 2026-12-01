import "server-only";

import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { approbationDe } from "@/lib/comptes-relies/depot";
import { carnetsEnAttente, type CarnetEnAttente } from "@/lib/contacts/depot";
import { fournisseursDeContacts, pistesOuvertesA, type PersonneDuCrm } from "@/lib/contacts/ouverture";
import { lienDApprobation } from "@/lib/microsoft365/approbation";

/**
 * Ce que l'écran des connecteurs montre, à UNE personne, de l'import de ses
 * contacts : chez qui elle peut relire son carnet, et ce qui attend déjà sa
 * relecture.
 *
 * ⚠️  Aucun contact ne sort d'ici : des noms de fournisseurs, des nombres, des
 *     dates. Le carnet lui-même n'est servi qu'à l'écran de relecture.
 */
export interface EtatDesContacts {
  /** Les fournisseurs dont la personne peut relire le carnet. Vide : aucun bouton. */
  fournisseurs: Fournisseur[];
  /** Les carnets déjà lus qui attendent sa relecture — sans leur contenu. */
  enAttente: CarnetEnAttente[];
  /** Microsoft seulement : quand l'administrateur a approuvé LA LECTURE DES CONTACTS. Une information, pas une garantie. */
  approuveLe: string | null;
  /** Microsoft seulement : le lien à transmettre à l'administrateur Microsoft 365. */
  lienDApprobation: string | null;
}

export const SANS_CONTACTS: EtatDesContacts = { fournisseurs: [], enAttente: [], approuveLe: null, lienDApprobation: null };

export async function etatDesContacts(personne: PersonneDuCrm, maintenant: Date = new Date()): Promise<EtatDesContacts> {
  // Sans l'écran des pistes, ni bouton ni carnet en attente : il n'y aurait
  // nulle part où les mettre. Un carnet déjà lu s'efface de lui-même.
  if (!(await pistesOuvertesA(personne))) return SANS_CONTACTS;

  const [fournisseurs, enAttente] = await Promise.all([
    fournisseursDeContacts(personne.tenantId),
    // Un carnet lu reste relisible même si l'import a été refermé à l'espace
    // entre-temps : il a été lu avec l'accord de la personne, pour cela.
    carnetsEnAttente(personne.tenantId, personne.userId),
  ]);

  const microsoft = fournisseurs.includes("microsoft");
  const approbation = microsoft ? await approbationDe(personne.tenantId).catch(() => null) : null;
  return {
    fournisseurs,
    enAttente,
    // Une approbation donnée pour l'agenda ou l'envoi ne dit rien des contacts.
    approuveLe: approbation?.usages.includes("contacts") ? approbation.approuveLe : null,
    lienDApprobation: microsoft ? lienDApprobation(personne.tenantId, maintenant) : null,
  };
}
