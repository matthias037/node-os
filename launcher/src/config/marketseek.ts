import {
  BarChart3,
  Landmark,
  Route,
  Scale,
  Swords,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * Registre de NØDE MarketSeek — une seule source de vérité pour ce qu'une
 * étude contient, ce qu'elle coûte et comment elle se déroule.
 *
 * ── Ce qu'est une étude ─────────────────────────────────────────────────────
 *
 * Six sections documentées sur le web, chacune à partir de recherches
 * proposées par le modèle puis exécutées par nous, et une synthèse qui les
 * croise avec les données de l'entreprise. Les sections sont FIXES : le modèle
 * ne décide pas de la structure du rapport, seulement des requêtes et du
 * contenu. Un client doit retrouver le même plan d'une étude à l'autre.
 *
 * ── ⚠️  CE QU'UNE ÉTUDE NE FAIT PAS ───────────────────────────────────────
 *
 * Elle n'invente aucun chiffre. Chaque nombre du rapport doit porter la
 * référence `[n]` d'une source consultée, et ce qui n'a pas été trouvé est
 * dit « non trouvé dans les sources ». Une étude de marché qui arrondit ou
 * complète serait pire qu'aucune étude : un dirigeant y adosserait une décision.
 */

export interface SectionEtude {
  cle: string;
  titre: string;
  /** La question à laquelle la section répond, dite au modèle et au lecteur. */
  question: string;
  icone: LucideIcon;
}

export const SECTIONS_ETUDE: SectionEtude[] = [
  {
    cle: "marche",
    titre: "Le marché",
    question:
      "Quelle est la taille de ce marché, comment évolue-t-il, et quelles tendances le traversent ?",
    icone: BarChart3,
  },
  {
    cle: "clients",
    titre: "Les clients",
    question:
      "Qui achète, pour quels besoins, et selon quels critères de choix ?",
    icone: Users,
  },
  {
    cle: "concurrence",
    titre: "La concurrence",
    question:
      "Quels acteurs occupent ce marché, comment se positionnent-ils, et où sont leurs forces et leurs faiblesses ?",
    icone: Swords,
  },
  {
    cle: "prix",
    titre: "Prix et modèles économiques",
    question:
      "À quels prix se vendent ces produits ou services, et selon quels modèles (à l'unité, abonnement, forfait) ?",
    icone: Tag,
  },
  {
    cle: "canaux",
    titre: "Canaux et distribution",
    question:
      "Par quels canaux ces produits ou services se vendent-ils, et lesquels progressent ?",
    icone: Route,
  },
  {
    cle: "reglementation",
    titre: "Réglementation et contraintes",
    question:
      "Quelles règles, normes ou obligations pèsent sur ce marché, et lesquelles changent ?",
    icone: Scale,
  },
];

/** L'icône de la section « votre position », qui vient des données du client. */
export const ICONE_POSITION: LucideIcon = Landmark;

/**
 * Le prix d'une étude, en crédits.
 *
 * ── Pourquoi un tarif fixe ─────────────────────────────────────────────────
 *
 * Une étude enchaîne une trentaine de recherches et huit appels à un modèle de
 * niveau « fort », soit entre cent et deux cents mille jetons. Facturer au tour,
 * comme l'atelier, donnerait un compteur qui tourne pendant une heure sans que
 * personne ne sache où il s'arrête. Ici le prix est connu avant de cliquer, et
 * REMBOURSÉ si l'étude échoue.
 *
 * ⚠️  Ce nombre est affiché sur la page publique via `config/vitrine` : le
 *     changer ici le change partout, c'est le but.
 */
export const COUT_ETUDE = 60;

/** Requêtes web par section : au-delà, les résultats se répètent. */
export const REQUETES_PAR_SECTION = 3;
/** Sources retenues par section, après dédoublonnage. */
export const SOURCES_PAR_SECTION = 8;
/** Pages lues en entier (au-delà de l'extrait de recherche), par section. */
export const PAGES_LUES_PAR_SECTION = 3;
/** Longueur maximale d'un extrait de page transmis au modèle, en caractères. */
export const LONGUEUR_EXTRAIT = 2_400;

/** Échecs consécutifs tolérés sur une étape avant l'échec définitif. */
export const TENTATIVES_MAX = 3;
/** Péremption du verrou de traitement, en minutes. */
export const VERROU_MINUTES = 5;

/**
 * Le nombre d'étapes d'une étude : le plan, une par section, la synthèse.
 * Constant, donc la jauge peut être affichée dès le lancement.
 */
export const ETAPES_TOTAL = 1 + SECTIONS_ETUDE.length + 1;

/** Le libellé de chaque étape, pour la jauge — dans l'ordre d'exécution. */
export function libelleEtape(etape: number): string {
  if (etape === 0) return "Plan de recherche";
  const section = SECTIONS_ETUDE[etape - 1];
  if (section) return section.titre;
  return "Synthèse et recommandations";
}

export type StatutEtude = "en_cours" | "terminee" | "echec";

export const STATUTS_ETUDE: Record<StatutEtude, { libelle: string; ton: "warn" | "ok" | "danger" }> = {
  en_cours: { libelle: "En cours", ton: "warn" },
  terminee: { libelle: "Terminée", ton: "ok" },
  echec: { libelle: "Échouée", ton: "danger" },
};
