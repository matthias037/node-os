import { CalendarCheck, Receipt, Sunrise, type LucideIcon } from "lucide-react";
import type { FeatureId } from "@/config/plans";

/**
 * Les routines d'Autopilot — ce que le module fait pour quelqu'un qui n'a
 * jamais programmé quoi que ce soit (26/10/2026).
 *
 * ── Ce qu'Autopilot fait, et que les autres assistants ne font pas ──────────
 *
 * Demande de l'éditeur, après Growth : « fais la même chose pour Autopilot, et
 * rends-le vraiment parfait et pertinent ». La conversation, le copilote et
 * l'atelier répondent quand on leur parle. Autopilot travaille QUAND PERSONNE
 * NE LUI PARLE : il surveille l'entreprise à heure fixe et n'écrit que lorsqu'il
 * faut agir — rien à signaler, aucun message.
 *
 * Programmer une tâche demandait de choisir une action, une récurrence, des
 * destinataires et une boîte. Trois routines couvrent ce qu'un dirigeant de
 * petite entreprise veut vraiment savoir, sans qu'il ait à le demander :
 * ce qui demande son attention le matin, l'argent qui ne rentre pas, et sa
 * semaine en quelques lignes. Une routine s'active d'un geste, avec la personne
 * connectée pour destinataire ; le formulaire complet reste là pour le reste.
 *
 * ⚠️  Les deux premières ne font tourner AUCUN modèle : ce sont des comptes
 *     faits par la base. Tout ce qui peut être calculé ne doit pas être demandé
 *     (voir `actions/factures-en-retard`).
 */

export type RoutineCle = "matin" | "impayes" | "bilan";

export interface Routine {
  cle: RoutineCle;
  titre: string;
  /** Une phrase : ce qu'Autopilot fait, et quand il se tait. */
  promesse: string;
  /** Quand, dit comme on le dirait. */
  quand: string;
  /** Ce que cela coûte, dit avant d'activer. */
  cout: string;
  icone: LucideIcon;
  degrade: string;
  /** La fonctionnalité de forfait exigée (celle de l'action). */
  feature: FeatureId;
  action: string;
  cron: string;
  /** Paramètres de l'action, hors destinataires et boîte (posés à l'activation). */
  parametres: Record<string, unknown>;
  nomTache: string;
}

export const CONSIGNE_BILAN =
  "Fais le bilan de ma semaine en quelques lignes simples : ce qui a été signé ou vendu, les devis envoyés, " +
  "l'argent encaissé, puis les trois choses à relancer en priorité la semaine prochaine, avec le nom du client. " +
  "Appuie-toi uniquement sur mes données ; si une information manque, dis-le au lieu de l'estimer.";

export const ROUTINES: Routine[] = [
  {
    cle: "matin",
    titre: "Savoir chaque matin ce qui demande mon attention",
    promesse: "Regarde vos devis, factures, relances et affaires chaque matin, et vous écrit seulement s'il y a quelque chose à faire.",
    quand: "Du lundi au vendredi, à 8 h",
    cout: "Gratuit : aucun crédit",
    icone: Sunrise,
    degrade: "bg-gradient-to-br from-amber-400 to-orange-500",
    feature: "autopilot",
    action: "veille_quotidienne",
    cron: "0 8 * * 1-5",
    parametres: {},
    nomTache: "Ce qui demande mon attention, chaque matin",
  },
  {
    cle: "impayes",
    titre: "Être prévenu des factures impayées",
    promesse: "Chaque lundi, liste les factures échues qui restent à payer, avec leur montant, et ne vous écrit rien s'il n'y en a pas.",
    quand: "Chaque lundi, à 8 h 30",
    cout: "1 crédit par vérification",
    icone: Receipt,
    degrade: "bg-gradient-to-br from-rose-500 to-pink-600",
    feature: "erp",
    action: "factures_en_retard",
    cron: "30 8 * * 1",
    parametres: { jours: 1 },
    nomTache: "Factures impayées, chaque lundi",
  },
  {
    cle: "bilan",
    titre: "Recevoir le bilan de ma semaine",
    promesse: "Chaque vendredi, résume votre semaine en quelques lignes (signé, envoyé, encaissé) et les trois relances prioritaires.",
    quand: "Chaque vendredi, à 17 h",
    cout: "Quelques crédits par bilan, affichés après chaque envoi",
    icone: CalendarCheck,
    degrade: "bg-gradient-to-br from-sky-500 to-indigo-600",
    feature: "autopilot",
    action: "executer_consigne",
    cron: "0 17 * * 5",
    parametres: { consigne: CONSIGNE_BILAN, objet: "Le bilan de votre semaine" },
    nomTache: "Le bilan de ma semaine, chaque vendredi",
  },
];

export function routineParCle(cle: string): Routine | undefined {
  return ROUTINES.find((r) => r.cle === cle);
}

/**
 * La routine qu'une tâche existante remplit déjà — pour ne jamais en créer un
 * doublon. La veille et l'alerte des factures se reconnaissent à leur action ;
 * le bilan, à sa consigne (une autre consigne rejouée n'est pas un bilan).
 */
export function routineDeTache(t: { action: string; parametres: Record<string, unknown> }): RoutineCle | null {
  if (t.action === "veille_quotidienne") return "matin";
  if (t.action === "factures_en_retard") return "impayes";
  if (t.action === "executer_consigne" && String(t.parametres.consigne ?? "").trim() === CONSIGNE_BILAN) return "bilan";
  return null;
}
