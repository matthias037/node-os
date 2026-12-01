import "server-only";

import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { DOSSIERS_MAX, comptesEtDossiers, fournisseursAvecDossiers, type DossierOuvert } from "@/lib/dossiers/depot";
import { dossiersEnEssai, fournisseursDeDossiers, lecturePermise, porteQueLesDossiers } from "@/lib/dossiers/ouverture";
import { lienDApprobation } from "@/lib/microsoft365/approbation";

/**
 * Ce que l'écran des connecteurs montre, à UNE personne, des dossiers qu'elle a
 * ouverts à son assistant.
 *
 * Calculé au même endroit pour la page (rendue côté serveur) et pour la route
 * qui répond après chaque geste : deux appelants, un seul calcul.
 *
 * ⚠️  Rien d'un jeton, rien d'un fichier : l'adresse du compte relié, le nom des
 *     dossiers qu'elle a elle-même cochés, des dates, un nombre. Ce qui n'est
 *     pas envoyé au navigateur ne peut pas y être retrouvé.
 */

export type { DossierOuvert };

export interface CompteDeDossiers {
  /** L'adresse du compte relié de la personne. */
  compte: string;
  /** La liaison ne vaut plus : à refaire. */
  rompue: boolean;
  /** Le compte porte-t-il de quoi lire des dossiers ? */
  permise: boolean;
  /**
   * Le compte ne sert QU'À cela : tout refermer le délie, jeton compris —
   * NØDE OS n'a alors plus rien à faire dans ce compte.
   */
  seul: boolean;
  /** Les dossiers ouverts, dans l'ordre où ils l'ont été. */
  dossiers: DossierOuvert[];
}

export interface EtatDesDossiers {
  /** Les fournisseurs chez qui la lecture est proposée à cet espace. Vide : elle lui est fermée. */
  fournisseurs: Fournisseur[];
  /** Le compte relié de la personne, chez chaque fournisseur ouvert où elle en a un. */
  comptes: Partial<Record<Fournisseur, CompteDeDossiers>>;
  /** Les fournisseurs que l'espace éprouve encore : l'écran le dit. */
  enEssai: Fournisseur[];
  /** Microsoft seulement : le lien à transmettre à l'administrateur Microsoft 365. */
  lienDApprobation: string | null;
  /** Dossiers ouverts par compte, au plus. */
  plafond: number;
}

export const SANS_DOSSIERS: EtatDesDossiers = { fournisseurs: [], comptes: {}, enEssai: [], lienDApprobation: null, plafond: DOSSIERS_MAX };

export async function etatDesDossiers(
  session: { tenantId: string; userId: string },
  maintenant: Date = new Date(),
): Promise<EtatDesDossiers> {
  const fournisseurs = await fournisseursDeDossiers(session.tenantId);
  if (fournisseurs.length === 0) return SANS_DOSSIERS;

  const relies = await comptesEtDossiers(session.tenantId, session.userId);
  const comptes: EtatDesDossiers["comptes"] = {};
  for (const c of relies) {
    if (!fournisseurs.includes(c.fournisseur)) continue;
    comptes[c.fournisseur] = {
      compte: c.compte,
      rompue: c.rompue,
      permise: lecturePermise(c.fournisseur, c.portees),
      seul: !c.employe && porteQueLesDossiers(c.fournisseur, c.portees),
      dossiers: c.dossiers,
    };
  }

  return {
    fournisseurs,
    comptes,
    enEssai: fournisseurs.filter((f) => dossiersEnEssai(f, session.tenantId)),
    lienDApprobation: fournisseurs.includes("microsoft") ? lienDApprobation(session.tenantId, maintenant) : null,
    plafond: DOSSIERS_MAX,
  };
}

/**
 * La personne a-t-elle, à cet instant, des dossiers que son assistant peut lire ?
 *
 * C'est ce qui décide si les outils des dossiers sont DÉCLARÉS à son assistant
 * (`lib/atelier/contexte.ts`) : qui n'a rien ouvert n'en voit aucun, et son
 * assistant ne lui propose pas une recherche qu'il ne pourrait pas faire.
 *
 * ⚠️  Faux dans le doute : une base qui ne répond pas ne doit pas faire
 *     déclarer des outils — ni empêcher la conversation de commencer.
 */
export async function aDesDossiersOuverts(session: { tenantId: string; userId: string }): Promise<boolean> {
  try {
    const fournisseurs = await fournisseursDeDossiers(session.tenantId);
    if (fournisseurs.length === 0) return false;
    // Une seule requête, courte : elle est posée au début de chaque travail d'un assistant.
    const avec = await fournisseursAvecDossiers(session.tenantId, session.userId);
    return avec.some((f) => fournisseurs.includes(f));
  } catch (err) {
    console.error("[dossiers] dossiers ouverts non relus", err instanceof Error ? err.name : "erreur");
    return false;
  }
}
