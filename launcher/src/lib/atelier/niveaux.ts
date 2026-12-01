import "server-only";

import {
  CREDITS_PAR_TOUR,
  LIBELLE_NIVEAU,
  modelesPropresAuNiveau,
  type NiveauIA,
} from "@/config/modeles-ia";
import { sonderModele } from "@/lib/llm/egress";
import { etatDesModeles } from "@/lib/llm/regulateur";

/**
 * Les niveaux que la personne peut choisir — ceux qui sont RÉELLEMENT servis.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI UN NIVEAU N'EST PAS UNE SIMPLE OPTION D'ÉCRAN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le panneau des assistants proposait « Mistral Rapide » et « Mistral
 * Raisonnement ». Le second demandait un modèle que le compte refuse (403) : la
 * réponse venait du modèle du dessous, et rien ne le disait. Un choix qui ne
 * change rien, présenté comme un choix, est un mensonge d'interface — et il
 * devient une surfacturation dès qu'il a un prix.
 *
 * Deux garanties, ici et dans la boucle :
 *
 *   • « Expert » n'est PROPOSÉ que si un modèle propre à ce niveau répond
 *     vraiment — vérifié par un appel, pas par la liste des modèles ;
 *   • s'il cesse de répondre en cours de route, le tour est FACTURÉ au niveau
 *     du modèle qui a servi (`niveauFacture`), et l'écran le dit.
 *
 * Le jour où l'abonnement du fournisseur est relevé, « Expert » apparaît tout
 * seul, dans l'heure, sans qu'une ligne ne change.
 *
 * ── Pourquoi « Rapide » n'est pas proposé ─────────────────────────────────
 *
 * Il coûte le même prix que « Standard » et enchaîne moins bien les outils :
 * l'offrir, ce serait proposer de payer autant pour un travail moins sûr.
 */

export interface NiveauPropose {
  niveau: NiveauIA;
  libelle: string;
  /** Le prix d'une étape de travail (un appel au modèle), en crédits. */
  credits: number;
  description: string;
}

const STANDARD: NiveauPropose = {
  niveau: "moyen",
  libelle: LIBELLE_NIVEAU.moyen,
  credits: CREDITS_PAR_TOUR.moyen,
  description: "Le niveau de tous les jours : lire, chercher, écrire, vérifier.",
};

const EXPERT: NiveauPropose = {
  niveau: "fort",
  libelle: LIBELLE_NIVEAU.fort,
  credits: CREDITS_PAR_TOUR.fort,
  description: "Un modèle plus puissant, pour un travail en plusieurs étapes ou une analyse de fond.",
};

/** Une heure : la durée pendant laquelle le régulateur écarte un modèle refusé. */
const VALIDITE_MS = 60 * 60_000;

let sonde: { le: number; disponible: boolean } | null = null;
let enCours: Promise<boolean> | null = null;

async function expertDisponible(): Promise<boolean> {
  // Le modèle de TÊTE du niveau, à condition qu'il lui soit propre et qu'il
  // sache appeler des outils : un repli partagé avec le niveau du dessous ne
  // vaut pas un niveau de plus.
  const tete = modelesPropresAuNiveau("fort").find((m) => m.outils && m.rang === 0 && !m.specialise);
  if (!tete) return false;

  // Le régulateur l'a écarté — un refus vu pendant un vrai travail : inutile de
  // sonder, et c'est plus frais que notre dernière sonde.
  if (etatDesModeles().find((m) => m.id === tete.id)?.ecarte) {
    sonde = { le: Date.now(), disponible: false };
    return false;
  }

  if (sonde && Date.now() - sonde.le < VALIDITE_MS) return sonde.disponible;

  // Une seule sonde à la fois : dix panneaux ouverts ensemble ne font pas dix appels.
  enCours ??= sonderModele(tete.id)
    .then((statut) => {
      // Injoignable (0) : on ne conclut pas à l'absence pour une heure.
      const disponible = statut >= 200 && statut < 300;
      if (statut !== 0) sonde = { le: Date.now(), disponible };
      return disponible;
    })
    .finally(() => {
      enCours = null;
    });
  return enCours;
}

export async function niveauxProposes(): Promise<NiveauPropose[]> {
  try {
    return (await expertDisponible()) ? [STANDARD, EXPERT] : [STANDARD];
  } catch {
    return [STANDARD];
  }
}
