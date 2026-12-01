import "server-only";

import type { RefusDeLecture } from "@/lib/agenda/rendezvous";
import { comptesEtDemandes } from "@/lib/agenda/rendezvous-depot";
import { fournisseursDeRendezVous, lecturePermise, porteQueLaLecture, rendezVousEnEssai } from "@/lib/agenda/rendezvous-ouverture";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { lienDApprobation } from "@/lib/microsoft365/approbation";

/**
 * Ce que l'écran des connecteurs montre, à UNE personne, de la lecture de ses
 * rendez-vous.
 *
 * Calculé au même endroit pour la page (rendue côté serveur) et pour la route
 * qui répond après chaque geste : deux appelants, un seul calcul.
 *
 * ⚠️  Rien d'un jeton, rien d'un rendez-vous : l'adresse du compte relié, des
 *     dates, un nombre, un mot. Ce qui n'est pas envoyé au navigateur ne peut
 *     pas y être retrouvé.
 */

export interface CompteDeRendezVous {
  /** L'adresse du compte relié de la personne. */
  compte: string;
  /** La liaison ne vaut plus : à refaire. */
  rompue: boolean;
  /** Le compte porte-t-il de quoi lire les rendez-vous ? */
  permise: boolean;
  /**
   * Le compte ne sert QU'À cela : cesser la lecture le délie, jeton compris —
   * NØDE OS n'a alors plus rien à faire dans ce compte.
   */
  seul: boolean;
  /** Depuis quand la personne a demandé la lecture. `null` : elle ne l'a pas demandée. */
  demandeLe: string | null;
  /** La dernière lecture qui a abouti, et ce qu'elle a rendu. */
  luLe: string | null;
  nombre: number | null;
  /** Pourquoi la dernière tentative n'a pas abouti. */
  refus: RefusDeLecture | null;
}

export interface EtatDesRendezVous {
  /** Les fournisseurs chez qui la lecture est proposée à cet espace. Vide : elle lui est fermée. */
  fournisseurs: Fournisseur[];
  /** Le compte relié de la personne, chez chaque fournisseur ouvert où elle en a un. */
  comptes: Partial<Record<Fournisseur, CompteDeRendezVous>>;
  /** Les fournisseurs que l'espace éprouve encore : l'écran le dit. */
  enEssai: Fournisseur[];
  /** Microsoft seulement : le lien à transmettre à l'administrateur Microsoft 365. */
  lienDApprobation: string | null;
}

export const SANS_RENDEZVOUS: EtatDesRendezVous = { fournisseurs: [], comptes: {}, enEssai: [], lienDApprobation: null };

export async function etatDesRendezVous(
  session: { tenantId: string; userId: string },
  maintenant: Date = new Date(),
): Promise<EtatDesRendezVous> {
  const fournisseurs = await fournisseursDeRendezVous(session.tenantId);
  if (fournisseurs.length === 0) return SANS_RENDEZVOUS;

  const relies = await comptesEtDemandes(session.tenantId, session.userId);
  const comptes: EtatDesRendezVous["comptes"] = {};
  for (const c of relies) {
    if (!fournisseurs.includes(c.fournisseur)) continue;
    comptes[c.fournisseur] = {
      compte: c.compte,
      rompue: c.rompue,
      permise: lecturePermise(c.fournisseur, c.portees),
      seul: !c.employe && porteQueLaLecture(c.fournisseur, c.portees),
      demandeLe: c.demande?.demandeLe ?? null,
      luLe: c.demande?.luLe ?? null,
      nombre: c.demande?.nombre ?? null,
      refus: c.demande?.refus ?? null,
    };
  }

  return {
    fournisseurs,
    comptes,
    enEssai: fournisseurs.filter((f) => rendezVousEnEssai(f, session.tenantId)),
    lienDApprobation: fournisseurs.includes("microsoft") ? lienDApprobation(session.tenantId, maintenant) : null,
  };
}
