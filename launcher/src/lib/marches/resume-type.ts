/**
 * La forme d'un résumé d'avis — à part de `resume.ts`, qui ne s'importe que
 * côté serveur : l'écran en a besoin pour l'afficher.
 */
export interface ResumeDAvis {
  enBref: string;
  lots: string[];
  criteres: string[];
  aRemettre: string[];
  dates: string[];
  montant: string;
  duree: string;
  aSurveiller: string[];
}
