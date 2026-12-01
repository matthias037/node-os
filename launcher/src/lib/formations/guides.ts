import { guideDe } from "@/config/accompagnement-guides";
import { visiteParId, type Visite } from "@/config/visites";

/**
 * Le guide à jouer pour une demande — PUR, lu par le lanceur
 * (`components/formations/lanceur-de-guides.tsx`) et par ses tests.
 */

export interface DemandeDeGuide {
  /** « visite » : une visite guidée (`VISITES`) ; « geste » : un guide de l'accompagnement (`GUIDES`). */
  source: "visite" | "geste";
  id: string;
  /** Où revenir quand le guide se ferme — l'étape d'une formation. */
  retour?: string;
}

/** Ce que dit la dernière bulle d'un guide lancé d'un exercice. */
export const CONCLUSION_D_EXERCICE = "C'est fait. On retourne à la formation : « Vérifier » constate votre exercice.";

/** La visite à jouer, prête : son écran de départ, et sa conclusion. */
export function guideAJouer(demande: DemandeDeGuide): Visite | null {
  const visite = demande.source === "visite" ? visiteParId(demande.id) : guideDe(demande.id);
  if (!visite) return null;
  return {
    ...visite,
    // Une visite sans écran de départ commence sur celui de son logiciel.
    ouvre: visite.ouvre ?? visite.chemin,
    conclusion: demande.retour ? CONCLUSION_D_EXERCICE : visite.conclusion,
  };
}
