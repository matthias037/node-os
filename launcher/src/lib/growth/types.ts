import type { AudienceCle, StatutInscrit, StatutSequence } from "@/config/growth";

/**
 * Les formes d'une séquence, partagées par le dépôt, le moteur et les écrans.
 *
 * ⚠️  Aucun `server-only` : les écrans, côté navigateur, lisent ces types.
 */

export interface Audience {
  type: AudienceCle;
  /** États retenus (pistes, affaires). Vide : tous. */
  statuts?: string[];
  /** Pistes : créées depuis au plus N jours. */
  joursMax?: number;
  /** Affaires, devis : sans mouvement depuis au moins N jours. */
  joursSansActivite?: number;
  /** Clients : sans facture depuis au moins N mois. */
  moisSansCommande?: number;
}

export interface Etape {
  /** Jours après l'étape précédente (0 pour la première : dès l'inscription). */
  delaiJours: number;
  objet: string;
  /** Texte brut, avec les champs de fusion `{{prenom}}`. */
  corps: string;
}

export interface Regles {
  /** Une réponse du destinataire arrête sa séquence. */
  arretSiReponse: boolean;
  /** Messages par jour, toutes étapes confondues. */
  plafondJour: number;
  /** Heures locales (Europe/Paris) entre lesquelles les messages partent. */
  fenetre: { debut: number; fin: number };
  /** Du lundi au vendredi seulement. */
  joursOuvres: boolean;
}

export interface EvenementJournal {
  le: string;
  texte: string;
}

export interface StatsSequence {
  inscrits: number;
  enCours: number;
  envoyes: number;
  repondus: number;
  desinscrits: number;
  arretes: number;
  echecs: number;
}

export interface Sequence {
  id: string;
  tenantId: string;
  createur: string | null;
  createurNom: string;
  nom: string;
  objectif: string;
  audience: Audience;
  etapes: Etape[];
  regles: Regles;
  boite: string | null;
  statut: StatutSequence;
  motifPause: string | null;
  journal: EvenementJournal[];
  dernierePasseLe: string | null;
  creeLe: string;
  majLe: string;
  stats: StatsSequence;
}

export interface ResumeSequence {
  id: string;
  nom: string;
  audience: AudienceCle;
  statut: StatutSequence;
  nbEtapes: number;
  createurNom: string;
  creeLe: string;
  stats: Pick<StatsSequence, "inscrits" | "enCours" | "envoyes" | "repondus">;
}

export interface Inscrit {
  id: string;
  email: string;
  nom: string;
  entreprise: string;
  refDoctype: string | null;
  refNom: string | null;
  donnees: Record<string, string>;
  etape: number;
  statut: StatutInscrit;
  motif: string | null;
  tentatives: number;
  prochaineLe: string | null;
  inscritLe: string;
  dernierEnvoiLe: string | null;
  journal: EvenementJournal[];
}

/** Ce que l'audience rend : quelqu'un à qui écrire, et de quoi personnaliser. */
export interface Destinataire {
  email: string;
  nom: string;
  entreprise: string;
  refDoctype: string;
  refNom: string;
  donnees: Record<string, string>;
}
