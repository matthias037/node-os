import "server-only";

import { AGENDAS } from "@/lib/agenda/fournisseurs-agenda";
import { miroirDe, type Miroir } from "@/lib/agenda/miroir-depot";
import { approbationDe, compteDe, type CompteRelie } from "@/lib/comptes-relies/depot";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { liaisonEnEssai } from "@/lib/comptes-relies/ouverture";
import { lienDApprobation } from "@/lib/microsoft365/approbation";

/**
 * Ce que l'écran des connecteurs montre, à UNE personne, de son compte relié
 * chez un fournisseur (Microsoft 365, Google) et de l'agenda qui s'y écrit.
 *
 * Calculé au même endroit pour la page (rendue côté serveur) et pour les routes
 * qui répondent après chaque geste : deux appelants, un seul calcul.
 *
 * ⚠️  Rien d'un jeton ne sort d'ici : l'adresse du compte relié, des dates, des
 *     phrases. Ce qui n'est pas envoyé au navigateur ne peut pas y être retrouvé.
 */
export interface EtatCompteAgenda {
  fournisseur: Fournisseur;
  /** La liaison est-elle proposée à cet espace ? Faux : l'écran n'en montre pas le bouton. */
  ouvert: boolean;
  compte: CompteRelie | null;
  /** Le compte relié a-t-il l'autorisation d'écrire dans l'agenda ? */
  agendaAccorde: boolean;
  miroir: Miroir | null;
  /** L'espace éprouve encore la liaison : l'écran y propose l'essai technique. */
  enEssai: boolean;
  /** Microsoft seulement : l'administrateur a approuvé NØDE OS — une information, pas une garantie. */
  approuveLe: string | null;
  /** Microsoft seulement : le lien à transmettre à l'administrateur Microsoft 365. */
  lienDApprobation: string | null;
}

export type EtatsDesComptes = Record<Fournisseur, EtatCompteAgenda>;

const ferme = (fournisseur: Fournisseur): EtatCompteAgenda => ({
  fournisseur,
  ouvert: false,
  compte: null,
  agendaAccorde: false,
  miroir: null,
  enEssai: false,
  approuveLe: null,
  lienDApprobation: null,
});

export async function etatDuCompte(
  session: { tenantId: string; userId: string },
  fournisseur: Fournisseur,
  maintenant: Date = new Date(),
): Promise<EtatCompteAgenda> {
  const agenda = AGENDAS[fournisseur];
  if (!(await agenda.ouvert(session.tenantId))) return ferme(fournisseur);

  const [compte, miroir, approbation] = await Promise.all([
    compteDe(session.tenantId, session.userId, fournisseur),
    miroirDe(session.tenantId, session.userId, fournisseur),
    // Google n'a pas d'approbation d'administrateur : chacun y consent pour soi.
    fournisseur === "microsoft" ? approbationDe(session.tenantId) : Promise.resolve(null),
  ]);

  return {
    fournisseur,
    ouvert: true,
    compte,
    agendaAccorde: compte ? agenda.agendaAccorde(compte.portees) : false,
    miroir,
    enEssai: liaisonEnEssai(fournisseur, session.tenantId),
    // Une approbation donnée pour l'envoi d'e-mails seulement ne dit rien de l'agenda.
    approuveLe: approbation?.usages.includes("agenda") ? approbation.approuveLe : null,
    lienDApprobation: fournisseur === "microsoft" ? lienDApprobation(session.tenantId, maintenant) : null,
  };
}

/** L'état de la personne chez chaque fournisseur — ce que la page des connecteurs reçoit. */
export async function etatsDesComptes(
  session: { tenantId: string; userId: string },
  maintenant: Date = new Date(),
): Promise<EtatsDesComptes> {
  const etats = await Promise.all(FOURNISSEURS.map((f) => etatDuCompte(session, f, maintenant)));
  return Object.fromEntries(etats.map((e) => [e.fournisseur, e])) as EtatsDesComptes;
}
