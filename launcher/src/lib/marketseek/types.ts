import type { StatutEtude } from "@/config/marketseek";

/**
 * Les formes d'une étude, partagées par le dépôt, le moteur et les écrans.
 *
 * ⚠️  Ce fichier ne porte AUCUN `server-only` : la fiche d'étude, côté
 *     navigateur, lit ces mêmes types pour afficher le rapport.
 */

/** Une page consultée. `n` est la référence citée dans le texte : `[n]`. */
export interface SourceEtude {
  n: number;
  url: string;
  titre: string;
  /** L'extrait transmis au modèle : l'extrait de recherche, ou la page lue. */
  extrait: string;
  /** La section pour laquelle la source a été cherchée. */
  section: string;
  /** Vrai si la page a été lue en entier, faux si seul l'extrait de recherche a servi. */
  lue: boolean;
  consulteeLe: string;
}

export interface ChiffreCite {
  libelle: string;
  valeur: string;
  /** La source `[n]` qui porte ce chiffre. */
  source: number;
}

export interface SectionRapport {
  cle: string;
  titre: string;
  /** Markdown : titres, gras, listes, tableaux — avec les références `[n]`. */
  contenu: string;
  chiffres: ChiffreCite[];
  fiabilite: "haute" | "moyenne" | "faible";
  /** Ce que les sources n'ont pas permis d'établir, dit franchement. */
  manques: string[];
  nbSources: number;
}

export interface PlanEtude {
  resumeSujet: string;
  motsCles: string[];
  sections: Array<{ cle: string; requetes: string[] }>;
}

export interface Recommandation {
  titre: string;
  detail: string;
  priorite: "haute" | "moyenne" | "basse";
}

export interface SyntheseEtude {
  /** La réponse à la décision, en une phrase (26/10/2026) ; absente des études plus anciennes. */
  verdict?: string | null;
  resume: string;
  swot: {
    forces: string[];
    faiblesses: string[];
    opportunites: string[];
    menaces: string[];
  };
  /** Ce que les données de l'entreprise disent face à ce marché. Absent sans données. */
  position: string | null;
  recommandations: Recommandation[];
  limites: string[];
}

/** L'instantané des données de l'entreprise, pris au lancement. */
export interface InstantaneInterne {
  /** « 12 derniers mois », dit au lecteur et au modèle. */
  periode: string;
  facturation: { n: number; total: number } | null;
  topClients: Array<{ nom: string; montant: number }>;
  topArticles: Array<{ nom: string; montant: number }>;
  pipeline: Array<{ etat: string; n: number; montant: number }>;
  nbClients: number | null;
  nbPistes: number | null;
  /** Ce qui a pu être lu — pour dire au lecteur d'où viennent ces chiffres. */
  lectures: string[];
}

export interface Etude {
  id: string;
  tenantId: string;
  userId: string | null;
  auteurNom: string;
  sujet: string;
  perimetre: string;
  objectif: string;
  statut: StatutEtude;
  etape: number;
  etapesTotal: number;
  tentatives: number;
  plan: PlanEtude | null;
  interne: InstantaneInterne | null;
  sources: SourceEtude[];
  sections: SectionRapport[];
  synthese: SyntheseEtude | null;
  erreur: string | null;
  creditsDebites: number;
  creditRef: string | null;
  creeLe: string;
  majLe: string;
  termineeLe: string | null;
}

export interface ResumeEtude {
  id: string;
  sujet: string;
  perimetre: string;
  statut: StatutEtude;
  etape: number;
  etapesTotal: number;
  auteurNom: string;
  creeLe: string;
  termineeLe: string | null;
  nbSources: number;
}
