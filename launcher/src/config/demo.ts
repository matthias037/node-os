/**
 * Les questions de « Réserver une démo » (16/10/2026).
 *
 * Demande de Matthias : sur la page publique, réserver une démo « avec
 * plusieurs questions à répondre pour savoir quel est le type de client, quel
 * domaine, ses informations ». Chaque demande devient une piste dans son CRM
 * (son espace), avec les réponses en note et une relance « Confirmer la
 * démo » ; il reçoit un e-mail, le prospect une confirmation.
 *
 * ── Une question par écran, en tuiles ───────────────────────────────────────
 *
 * Un formulaire de quinze champs fait fuir ; six écrans de tuiles se
 * remplissent en une minute, et la question qui coûte (les coordonnées) vient
 * en dernier, quand la personne s'est déjà engagée. Les choix sont FERMÉS :
 * le serveur les relit contre cette liste, rien d'autre n'entre.
 */

export interface ChoixDemo {
  valeur: string;
  libelle: string;
}

/** Ce que fait l'entreprise. */
export const ACTIVITES: readonly ChoixDemo[] = [
  { valeur: "batiment", libelle: "Bâtiment & artisanat" },
  { valeur: "industrie", libelle: "Atelier & industrie" },
  { valeur: "services", libelle: "Services & conseil" },
  { valeur: "commerce", libelle: "Commerce & distribution" },
  { valeur: "transport", libelle: "Transport & logistique" },
  { valeur: "autre", libelle: "Autre" },
];

/** La taille de l'équipe, et la tranche de Frappe CRM qui lui correspond. */
export const EFFECTIFS: readonly (ChoixDemo & { frappe: string })[] = [
  { valeur: "1", libelle: "Seul(e)", frappe: "1-10" },
  { valeur: "2-5", libelle: "2 à 5", frappe: "1-10" },
  { valeur: "6-10", libelle: "6 à 10", frappe: "1-10" },
  { valeur: "11-20", libelle: "11 à 20", frappe: "11-50" },
  { valeur: "21-50", libelle: "21 à 50", frappe: "11-50" },
  { valeur: "50+", libelle: "Plus de 50", frappe: "51-200" },
];

/** Ce qu'il veut voir pendant la démo — plusieurs réponses possibles. */
export const BESOINS: readonly ChoixDemo[] = [
  { valeur: "devis-factures", libelle: "Devis & factures" },
  { valeur: "facture-electronique", libelle: "Facture électronique" },
  { valeur: "crm", libelle: "Clients & prospection" },
  { valeur: "rh", libelle: "Pointage & RH" },
  { valeur: "projets", libelle: "Planning & projets" },
  { valeur: "atelier", libelle: "Stock & atelier" },
  { valeur: "marches", libelle: "Marchés publics" },
  { valeur: "ia", libelle: "Assistant IA" },
];

/** L'outil d'aujourd'hui. */
export const OUTILS: readonly ChoixDemo[] = [
  { valeur: "papier", libelle: "Papier ou Excel" },
  { valeur: "facturation", libelle: "Un logiciel de facturation" },
  { valeur: "erp", libelle: "Un ERP" },
  { valeur: "plusieurs", libelle: "Plusieurs outils" },
  { valeur: "rien", libelle: "Rien encore" },
];

/** L'échéance. */
export const ECHEANCES: readonly ChoixDemo[] = [
  { valeur: "vite", libelle: "Dès que possible" },
  { valeur: "mois", libelle: "Ce mois-ci" },
  { valeur: "trimestre", libelle: "D'ici 3 mois" },
  { valeur: "renseigne", libelle: "Je me renseigne" },
];

/** Le moment de la journée d'un créneau souhaité. */
export const MOMENTS: readonly (ChoixDemo & { heures: string })[] = [
  { valeur: "matin", libelle: "Matin", heures: "9 h – 12 h" },
  { valeur: "apres-midi", libelle: "Après-midi", heures: "14 h – 18 h" },
];

/** Combien de jours ouvrés sont proposés, à partir de demain. */
export const JOURS_PROPOSES = 10;
/** Combien de créneaux la personne choisit, au plus. */
export const CRENEAUX_MAX = 2;

/** Les longueurs acceptées : au-delà, le serveur coupe. */
export const LONGUEURS = {
  nom: 80,
  entreprise: 120,
  email: 160,
  telephone: 30,
  ville: 80,
  metier: 120,
  message: 1000,
} as const;

/**
 * Un formulaire rempli en moins de ce temps n'a pas été rempli par une
 * personne : il est accepté sans rien faire (le robot croit avoir réussi).
 */
export const DUREE_MINIMALE_MS = 4000;

export function libelleDe(liste: readonly ChoixDemo[], valeur: string): string {
  return liste.find((c) => c.valeur === valeur)?.libelle ?? valeur;
}
