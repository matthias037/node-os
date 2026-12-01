import type { FeatureId } from "@/config/plans";

/**
 * Les prix des outils dédiés, pour le comparateur de la page des tarifs
 * (`lib/billing/comparateur.ts`). LE SEUL fichier où ils vivent.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * RELEVÉS À LA MAIN, SUR LA PAGE DE TARIFS DE CHAQUE ÉDITEUR, LE JOUR DIT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La page porte le SIRET de l'éditeur. Une publicité qui nomme un concurrent
 * n'est licite que si elle compare objectivement des caractéristiques
 * essentielles, pertinentes, vérifiables et représentatives, dont le prix, de
 * biens qui répondent au même besoin (art. L122-1 du code de la consommation),
 * et l'annonceur doit pouvoir prouver, à bref délai, l'exactitude de ce qu'il
 * affirme (art. L122-5). D'où, pour CHAQUE prix :
 *
 *   • l'adresse de la page lue et la date du relevé (`source`) ;
 *   • les mots de la page qui portent le prix (`citation`) ;
 *   • ce que la page dit des taxes (`taxes`). Quand elle ne dit rien, le prix
 *     est compté comme TTC et ramené au hors-taxes (÷ 1,2) : c'est le choix qui
 *     donne l'outil le MOINS cher, donc l'économie la plus faible ;
 *   • ce qui diffère de NØDE OS (`ecarts`), dit au même endroit que le prix.
 *
 * Règles du relevé (20/10/2026) :
 *
 *   • l'offre la MOINS chère qui couvre le besoin, et son prix le plus bas
 *     (souvent : payé à l'année) ;
 *   • aucun prix converti d'une autre monnaie : un outil qui n'affiche qu'en
 *     dollars n'est pas retenu ;
 *   • aucun prix « sur devis », aucune promotion temporaire ;
 *   • un outil qui ne répond pas au même besoin n'est pas comparé (la paie de
 *     PayFit, l'hébergement des adresses de Google Workspace : `NON_COMPARES`).
 *
 * ⚠️  Les prix changent. `tests/comparateur-tarifs.test.mts` refuse un relevé
 *     de plus de six mois : il faut alors relire chaque page, et changer la
 *     date avec les montants — jamais la date seule.
 */

export type BesoinId = "crm" | "facturation" | "rh" | "projets" | "ia";

/** Les besoins que le visiteur peut cocher, et le droit du forfait qui y répond. */
export const BESOINS_COMPARES: ReadonlyArray<{ id: BesoinId; libelle: string; feature: FeatureId }> = [
  { id: "crm", libelle: "Clients et affaires", feature: "crm" },
  { id: "facturation", libelle: "Devis et factures", feature: "erp" },
  { id: "rh", libelle: "Présences et pointage", feature: "rh" },
  { id: "projets", libelle: "Projets", feature: "gantt" },
  { id: "ia", libelle: "Assistant IA", feature: "conversation" },
];

export interface Source {
  url: string;
  /** AAAA-MM-JJ. */
  releveLe: string;
  /** Les mots de la page qui portent le prix (moins de quinze). */
  citation: string;
}

export interface Offre {
  /** Le nom de l'offre chez l'éditeur. */
  nom: string;
  /** La plus grande équipe pour laquelle cette offre est retenue ; `null` = au-delà. */
  jusqua: number | null;
  /**
   * `personne` : prix par utilisateur ; `entreprise` et `établissement` : un
   * prix pour toute l'entreprise (un seul établissement est compté).
   */
  unite: "personne" | "entreprise" | "établissement";
  /** Le prix affiché, par mois, en centimes, tel que la page l'écrit. */
  cents: number;
  /** Ce qui s'ajoute par personne (une option), en centimes, tel qu'affiché. */
  plusParPersonneCents?: number;
  /** Le nombre de places minimum que l'offre fait payer. */
  minimum?: number;
  /** Ce que la page dit des taxes. */
  taxes: "HT" | "non précisé";
  facturation: "annuelle" | "mensuelle";
  source: Source;
  /** Ce qui diffère, propre à cette offre. */
  ecarts?: readonly string[];
}

export interface OutilDedie {
  besoin: BesoinId;
  /** Le nom de l'outil, tel que son éditeur l'écrit. */
  outil: string;
  /** Les offres retenues, de la plus petite équipe à la plus grande. */
  offres: readonly Offre[];
  /** Ce qui diffère, dit en clair, à côté du prix. */
  ecarts: readonly string[];
}

const RELEVE = "2026-10-20";

export const OUTILS_DEDIES: readonly OutilDedie[] = [
  {
    besoin: "crm",
    outil: "Pipedrive",
    offres: [
      {
        nom: "Lite",
        jusqua: null,
        unite: "personne",
        cents: 1400,
        taxes: "HT",
        facturation: "annuelle",
        source: {
          url: "https://www.pipedrive.com/fr/pricing",
          releveLe: RELEVE,
          citation: "Par poste et par mois, facturation annuelle",
        },
      },
    ],
    ecarts: [
      "Pipedrive se connecte à plus de 500 applications.",
      "Payé à l'année : aucun prix au mois n'est affiché pour cette offre.",
    ],
  },
  {
    besoin: "facturation",
    outil: "Pennylane",
    offres: [
      {
        nom: "Starter (indépendants)",
        jusqua: 1,
        unite: "entreprise",
        cents: 700,
        taxes: "HT",
        facturation: "mensuelle",
        source: { url: "https://www.pennylane.com/fr/tarifs", releveLe: RELEVE, citation: "7 €/mois HT" },
        ecarts: ["Cette offre demande d'ouvrir le Compte Pro Pennylane.", "Un utilisateur, 1 200 factures par an."],
      },
      {
        nom: "Basique (TPE)",
        jusqua: null,
        unite: "entreprise",
        cents: 2900,
        taxes: "HT",
        facturation: "mensuelle",
        source: { url: "https://www.pennylane.com/fr/tarifs/medium", releveLe: RELEVE, citation: "29 €/mois HT" },
        ecarts: ["Deux utilisateurs de gestion, 2 400 factures par an."],
      },
    ],
    ecarts: [
      "La comptabilité complète n'est pas comparée : Pennylane la fait dans son offre Premium, NØDE OS l'exporte au format FEC pour votre comptable.",
    ],
  },
  {
    besoin: "rh",
    outil: "Combo",
    offres: [
      {
        nom: "Time, avec la pointeuse",
        jusqua: null,
        unite: "établissement",
        cents: 6800,
        plusParPersonneCents: 200,
        taxes: "non précisé",
        facturation: "mensuelle",
        source: {
          url: "https://combohr.com/fr/nos-offres",
          releveLe: RELEVE,
          citation: "À partir de 68 € par établissement par mois",
        },
      },
    ],
    ecarts: [
      "Chaque établissement en plus se paie.",
      "Combo construit les plannings d'équipe et prépare l'export de paie ; ses congés sont dans une autre offre.",
    ],
  },
  {
    besoin: "projets",
    outil: "monday.com",
    offres: [
      {
        nom: "Basique",
        jusqua: null,
        unite: "personne",
        cents: 900,
        minimum: 3,
        taxes: "HT",
        facturation: "annuelle",
        source: {
          url: "https://monday.com/lang/fr/pricing",
          releveLe: RELEVE,
          citation: "Les forfaits commencent à partir de 3 utilisateurs",
        },
      },
    ],
    ecarts: ["Trois utilisateurs au moins sont facturés.", "monday.com donne aussi des tableaux et 1 000 crédits IA."],
  },
  {
    besoin: "ia",
    outil: "ChatGPT",
    offres: [
      {
        nom: "Plus",
        jusqua: 1,
        unite: "personne",
        cents: 2300,
        taxes: "non précisé",
        facturation: "mensuelle",
        source: { url: "https://chatgpt.com/fr-FR/pricing/?type=personal", releveLe: RELEVE, citation: "23 € par mois" },
      },
      {
        nom: "Business, poste Standard",
        jusqua: null,
        unite: "personne",
        cents: 2100,
        taxes: "non précisé",
        facturation: "annuelle",
        source: {
          url: "https://chatgpt.com/fr-FR/pricing/?type=team",
          releveLe: RELEVE,
          citation: "21 €/mois avec facturation annuelle",
        },
      },
    ],
    ecarts: [
      "ChatGPT s'utilise sans compter, sous réserve de ses garde-fous ; NØDE OS compte en crédits.",
      "L'assistant de NØDE OS lit vos clients, devis et projets ; ChatGPT, ce que vous lui donnez.",
    ],
  },
];

/** Les besoins écartés du calcul, et pourquoi : dit sous le détail. */
export const NON_COMPARES: readonly string[] = [
  "La messagerie : NØDE Mail lit les boîtes que vous avez déjà, il n'héberge pas vos adresses. Les outils de boîte partagée comparables n'affichent leurs prix qu'en dollars.",
  "La paie : NØDE OS ne la fait pas.",
];
