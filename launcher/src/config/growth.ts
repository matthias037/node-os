import { FileText, Handshake, MoonStar, UserPlus, type LucideIcon } from "lucide-react";

/**
 * Registre de NØDE Growth Engine — ce qu'une séquence peut viser, ce qu'elle
 * coûte et comment elle se comporte.
 *
 * ── Ce qu'est le module ─────────────────────────────────────────────────────
 *
 * Des SÉQUENCES : une audience lue dans les données du client, un à quatre
 * messages espacés de quelques jours, envoyés depuis SA messagerie, et des
 * règles d'arrêt. Rien d'autre — ni WhatsApp, ni LinkedIn, ni « scoring » : le
 * produit n'a aucun de ces canaux, et une maquette les promettait.
 *
 * ── ⚠️  CE QUE LE MODULE NE FAIT PAS, ET NE DOIT PAS FAIRE ──────────────────
 *
 * Il n'écrit à personne que l'entreprise ne connaisse déjà : les quatre
 * audiences sont des relations professionnelles existantes (une piste, une
 * affaire, un devis, un client). Pas d'import de listes achetées, pas de
 * prospection à froid vers des particuliers — en B2B la prospection sans
 * consentement préalable est admise si le message concerne l'activité du
 * destinataire et lui permet de s'opposer ; c'est ce que chaque message porte
 * en pied, obligatoirement.
 */

export type AudienceCle = "crm_pistes" | "crm_affaires" | "erp_devis" | "erp_clients_dormants";

export interface ChampFusion {
  cle: string;
  libelle: string;
}

export interface DefinitionAudience {
  cle: AudienceCle;
  titre: string;
  description: string;
  icone: LucideIcon;
  /** Le logiciel dont les données sont lues — proposé seulement s'il est au forfait. */
  base: "crm" | "erp";
  /** Les champs de fusion disponibles dans les messages. */
  champs: ChampFusion[];
  /** Ce qui fait sortir un destinataire de la séquence, dit au client. */
  arrets: string[];
}

const COMMUNS: ChampFusion[] = [
  { cle: "prenom", libelle: "Prénom" },
  { cle: "nom", libelle: "Nom" },
  { cle: "entreprise", libelle: "Entreprise" },
  { cle: "email", libelle: "Adresse e-mail" },
];

export const AUDIENCES: DefinitionAudience[] = [
  {
    cle: "crm_pistes",
    titre: "Pistes CRM",
    description: "Les pistes à un état donné, créées récemment, qui ont une adresse.",
    icone: UserPlus,
    base: "crm",
    champs: COMMUNS,
    arrets: ["la piste répond", "la piste est qualifiée, non qualifiée ou classée sans suite"],
  },
  {
    cle: "crm_affaires",
    titre: "Affaires CRM sans mouvement",
    description: "Les affaires restées au même état depuis un certain nombre de jours.",
    icone: Handshake,
    base: "crm",
    champs: [...COMMUNS, { cle: "affaire_etat", libelle: "État de l'affaire" }],
    arrets: ["l'interlocuteur répond", "l'affaire change d'état (gagnée, perdue, avancée)"],
  },
  {
    cle: "erp_devis",
    titre: "Devis sans réponse",
    description: "Les devis envoyés, toujours ouverts après un certain nombre de jours.",
    icone: FileText,
    base: "erp",
    champs: [
      ...COMMUNS,
      { cle: "client", libelle: "Nom du client" },
      { cle: "devis_numero", libelle: "Numéro du devis" },
      { cle: "devis_montant", libelle: "Montant du devis" },
      { cle: "devis_date", libelle: "Date du devis" },
    ],
    arrets: ["le client répond", "le devis est accepté, perdu, expiré ou annulé"],
  },
  {
    cle: "erp_clients_dormants",
    titre: "Clients sans commande",
    description: "Les clients qui n'ont rien commandé depuis un certain nombre de mois.",
    icone: MoonStar,
    base: "erp",
    champs: [
      ...COMMUNS,
      { cle: "client", libelle: "Nom du client" },
      { cle: "derniere_commande", libelle: "Date de la dernière facture" },
    ],
    arrets: ["le client répond", "une nouvelle facture est émise pour ce client"],
  },
];

export function audienceParCle(cle: string): DefinitionAudience | undefined {
  return AUDIENCES.find((a) => a.cle === cle);
}

/**
 * Les états proposés au choix, par audience — RECOPIÉS de `config/crm.ts`.
 *
 * Seuls les états d'où l'on peut encore écrire : une piste « non qualifiée »
 * ou une affaire « perdue » sont des règles d'arrêt, pas des audiences.
 */
export const ETATS_PROPOSES: Partial<Record<AudienceCle, { valeur: string; libelle: string }[]>> = {
  crm_pistes: [
    { valeur: "New", libelle: "Nouvelle" },
    { valeur: "Contacted", libelle: "Contactée" },
    { valeur: "Nurture", libelle: "À entretenir" },
  ],
  crm_affaires: [
    { valeur: "Qualification", libelle: "Qualification" },
    { valeur: "Demo/Making", libelle: "Démonstration" },
    { valeur: "Proposal/Quotation", libelle: "Proposition" },
    { valeur: "Negotiation", libelle: "Négociation" },
    { valeur: "Ready to Close", libelle: "Prête à conclure" },
  ],
};

/** Un message envoyé, en crédits. */
export const COUT_MESSAGE = 1;
/** La rédaction des messages par le modèle, en crédits. */
export const COUT_REDACTION = 2;

export const ETAPES_MAX = 4;
export const DELAI_JOURS_MAX = 60;
export const PLAFOND_JOUR_DEFAUT = 30;
/** Au-delà, une boîte d'entreprise ordinaire se fait classer en indésirable. */
export const PLAFOND_JOUR_MAX = 100;
export const FENETRE_DEFAUT = { debut: 9, fin: 18 };
export const FUSEAU = "Europe/Paris";

/** Destinataires inscrits par passe et par séquence : au-delà, on attend la suivante. */
export const INSCRIPTIONS_PAR_PASSE = 200;
/** Péremption du verrou de traitement, en minutes. */
export const VERROU_MINUTES = 10;
/** Échecs d'envoi consécutifs tolérés pour un destinataire. */
export const TENTATIVES_ENVOI_MAX = 3;
/** Lignes de journal conservées sur une séquence et sur un inscrit. */
export const JOURNAL_MAX = 40;

export type StatutSequence = "brouillon" | "active" | "pause" | "terminee";
export const STATUTS_SEQUENCE: Record<StatutSequence, { libelle: string; ton: "neutral" | "ok" | "warn" | "danger" }> = {
  brouillon: { libelle: "Brouillon", ton: "neutral" },
  active: { libelle: "Active", ton: "ok" },
  pause: { libelle: "En pause", ton: "warn" },
  terminee: { libelle: "Terminée", ton: "neutral" },
};

export type StatutInscrit = "en_cours" | "termine" | "repondu" | "arrete" | "desinscrit" | "echec";
export const STATUTS_INSCRIT: Record<StatutInscrit, { libelle: string; ton: "neutral" | "ok" | "warn" | "danger" }> = {
  en_cours: { libelle: "En cours", ton: "warn" },
  termine: { libelle: "Séquence terminée", ton: "neutral" },
  repondu: { libelle: "A répondu", ton: "ok" },
  arrete: { libelle: "Arrêté", ton: "neutral" },
  desinscrit: { libelle: "Désinscrit", ton: "danger" },
  echec: { libelle: "Échec d'envoi", ton: "danger" },
};
