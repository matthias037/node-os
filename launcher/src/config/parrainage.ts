/**
 * L'affiliation — les règles, en un seul endroit (19/10/2026).
 *
 * Un PARTENAIRE (agence, consultant, formateur, créateur de contenus…) touche
 * une part de ce que paie le client qu'il présente, À VIE, et une part de ses
 * projets sur mesure, contre facture. La page publique `/affiliation` ET
 * l'article 11 des CGV lisent ces constantes : un chiffre changé ici change
 * les deux.
 *
 * ── L'offre, changée le 20/10/2026 ──────────────────────────────────────────
 *
 * Décision de Matthias : commission à vie de 25 % ; si l'affilié apporte un
 * client qui achète aussi de la mise en place ou du développement sur mesure,
 * il touche un pourcentage dessus. Avant : 20 % pendant 12 mois, abonnement
 * seul.
 *
 * ⚠️  Le parrainage entre CLIENTS (un mois rendu en avoir), livré le même
 *     jour, a été retiré à la demande de Matthias : « enlève le parrainage et
 *     laisse que l'affiliation ». Le fichier garde son nom.
 *
 * ⚠️  Pas de code promo : le prix affiché reste le prix payé, et la caisse
 *     refuse toute remise qu'elle ne connaît pas (`ecartDeRemise`).
 */

import { PLANS, PREMIER_MOIS_ESSENTIEL_CENTS, prixMensuelCents, type PlanId } from "@/config/plans";

/** Part de chaque facture d'abonnement payée par le client, reversée à l'affilié, à vie. */
export const COMMISSION_POURCENT = 25;

/**
 * Part d'un projet de mise en place ou de développement sur mesure acheté par
 * un client présenté, sur ce qui est encaissé hors taxes.
 *
 * ⚠️  Taux posé par défaut le 20/10/2026, en attendant le chiffre de Matthias :
 *     le changer ici change la vitrine, la candidature et l'article 11.
 */
export const COMMISSION_PROJETS_POURCENT = 10;

/**
 * La condition de la commission à vie (23/10/2026) : l'affilié reste actif en
 * présentant au moins ce nombre de NOUVEAUX clients payants par année de
 * contrat.
 *
 * Décision de Matthias : « à vie jusqu'à ce que la personne résilie
 * l'abonnement, et il faut que l'affilié ramène au moins un nouveau client par
 * an ». Une année sans nouveau client arrête les commissions À VENIR ; celles
 * déjà acquises restent dues (article 11 des CGV). Sans cette condition, une
 * part de chaque facture partait pour toujours chez un affilié qui ne
 * recommandait plus.
 */
export const NOUVEAUX_CLIENTS_PAR_AN = 1;

/** Les douze mois que montre le simulateur : la commission, elle, n'a pas de fin. */
export const MOIS_PAR_AN = 12;

/** Cumul en dessous duquel la commission attend le trimestre suivant. */
export const SEUIL_VERSEMENT_CENTS = 5_000;

/** « 150 € », « 1 798 € » : les montants ronds de cette page. */
export function euros(cents: number): string {
  return `${Math.round(cents / 100).toLocaleString("fr-FR")} €`;
}

/**
 * Ce que touche un affilié pour UN client sur sa PREMIÈRE année, en centimes :
 * la part de ses factures mensuelles. La commission continue les années
 * suivantes, tant que le client paie ; le simulateur montre une année.
 * Essentiel compte son premier mois au prix payé (1 €), pas au prix affiché :
 * la commission porte sur ce qui est ENCAISSÉ. `null` = sur devis.
 */
export function commissionParClientCents(plan: PlanId, sieges: number): number | null {
  const mensuel = prixMensuelCents(plan, sieges);
  if (mensuel === null) return null;
  const premierMois = plan === "essentiel" ? PREMIER_MOIS_ESSENTIEL_CENTS : mensuel;
  const encaisse = premierMois + mensuel * (MOIS_PAR_AN - 1);
  return Math.round((encaisse * COMMISSION_POURCENT) / 100);
}

/**
 * Le simulateur (23/10/2026) : on choisit la TAILLE des entreprises (personnes
 * par entreprise) et leur NOMBRE, et le forfait se déduit de la taille — le
 * moins cher qui accueille toute l'équipe (`maxSeats`). Au-delà du Pro
 * Business, c'est l'Enterprise, sur devis : pas de montant inventé.
 */
export const PERSONNES_MAX_SIMULATEUR = PLANS.pro_business.maxSeats;
export const ENTREPRISES_MAX_SIMULATEUR = 30;

const FORFAITS_PAR_TAILLE: readonly PlanId[] = ["essentiel", "starter", "pro_business"];

export function forfaitPourEquipe(personnes: number): PlanId | null {
  return FORFAITS_PAR_TAILLE.find((p) => personnes <= PLANS[p].maxSeats) ?? null;
}

/** La part d'UN mois plein d'abonnement d'une entreprise, en centimes. */
export function commissionMensuelleCents(plan: PlanId, sieges: number): number | null {
  const mensuel = prixMensuelCents(plan, sieges);
  if (mensuel === null) return null;
  return Math.round((mensuel * COMMISSION_POURCENT) / 100);
}

// ═══════════════════════════════════════════════════════════════════════════
// Le questionnaire du candidat (19/10/2026)
// ═══════════════════════════════════════════════════════════════════════════
//
// Listes FERMÉES : le serveur relit chaque réponse contre elles
// (`lib/parrainage/lecture.ts`), comme pour la démo. Une valeur inconnue est
// refusée, jamais enregistrée telle quelle.

export interface Choix {
  valeur: string;
  libelle: string;
}

/**
 * Devenir affilié — ce que fait le candidat. Les six profils de la page
 * `/affiliation` (demande du 19/10/2026), et « Autre ».
 *
 * ⚠️  L'expertise comptable en a été RETIRÉE le 23/10/2026 : la page ne la
 *     citait pas, et la déontologie de la profession encadre les commissions
 *     qu'un expert-comptable peut toucher d'un éditeur. Une ancienne
 *     candidature « comptable » s'affiche encore par sa valeur brute.
 */
export const METIERS_AFFILIE: readonly Choix[] = [
  { valeur: "agence", libelle: "Agence IA" },
  { valeur: "conseil", libelle: "Consultant / freelance" },
  { valeur: "contenus", libelle: "Créateur de contenus B2B" },
  { valeur: "formation", libelle: "Formateur" },
  { valeur: "automatisation", libelle: "Expert automatisation" },
  { valeur: "commercial", libelle: "Closer / business developer" },
  { valeur: "autre", libelle: "Autre" },
];

/** Devenir affilié — le nombre d'entreprises qu'il accompagne. */
export const PORTEFEUILLES: readonly Choix[] = [
  { valeur: "1-10", libelle: "1 à 10" },
  { valeur: "11-50", libelle: "11 à 50" },
  { valeur: "51-200", libelle: "51 à 200" },
  { valeur: "200+", libelle: "Plus de 200" },
];

/** Devenir affilié — comment il en parlerait (plusieurs réponses). */
export const CANAUX: readonly Choix[] = [
  { valeur: "rendez-vous", libelle: "En rendez-vous avec mes clients" },
  { valeur: "email", libelle: "Par e-mail ou lettre d'information" },
  { valeur: "reseaux", libelle: "Sur les réseaux sociaux" },
  { valeur: "evenements", libelle: "En salon ou en réunion" },
  { valeur: "site", libelle: "Sur mon site" },
];

/** Le métier de ses clients. */
export const SECTEURS: readonly Choix[] = [
  { valeur: "batiment", libelle: "Bâtiment & artisanat" },
  { valeur: "industrie", libelle: "Atelier & industrie" },
  { valeur: "services", libelle: "Services & conseil" },
  { valeur: "commerce", libelle: "Commerce & distribution" },
  { valeur: "transport", libelle: "Transport & logistique" },
  { valeur: "autre", libelle: "Autre" },
];

export const LONGUEURS = { nom: 80, entreprise: 120, email: 160, telephone: 30, ville: 80, precision: 120, message: 600 } as const;

/** Un envoi plus rapide est celui d'un robot (accepté, sans suite). */
export const DUREE_MINIMALE_MS = 4000;

export function libelleDe(liste: readonly Choix[], valeur: string): string {
  return liste.find((c) => c.valeur === valeur)?.libelle ?? valeur;
}
