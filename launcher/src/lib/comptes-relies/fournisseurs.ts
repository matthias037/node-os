/**
 * Les fournisseurs chez qui une personne peut relier SON compte, et ce qui
 * distingue leurs parcours.
 *
 * ── Un seul dessin, plusieurs fournisseurs ──────────────────────────────────
 *
 * Relier un compte Microsoft 365, Google ou Dropbox suit le même chemin : un
 * consentement chez le fournisseur, un retour sur le domaine racine, des jetons
 * gardés chiffrés, un renouvellement sous verrou. Ce qui diffère tient dans ces
 * tableaux — et dans le dialogue propre à chacun (`lib/microsoft365/oauth.ts`,
 * `lib/google-agenda/oauth.ts`, `lib/dropbox/oauth.ts`).
 *
 * ── L'adresse de retour est celle de la CONNEXION ──────────────────────────
 *
 * Chaque fournisseur ne revient qu'à une adresse déclarée dans sa console, et
 * une seule l'est : celle de la connexion par compte professionnel. La liaison
 * la réutilise, ce qui évite de toucher à la console. C'est le PRÉFIXE de
 * l'état qui dit, au retour, de quel parcours il s'agit — un préfixe que l'état
 * de la connexion (du JSON en base64, qui commence par « eyJ ») ne peut pas
 * porter.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucun secret.
 */

export type Fournisseur = "microsoft" | "google";

export const FOURNISSEURS: readonly Fournisseur[] = ["microsoft", "google"];

export function estUnFournisseur(valeur: unknown): valeur is Fournisseur {
  return valeur === "microsoft" || valeur === "google";
}

/**
 * Tous ceux chez qui une personne peut relier un compte — les deux d'en haut,
 * et Dropbox.
 *
 * ── Pourquoi deux types, et pas un seul élargi ──────────────────────────────
 *
 * Un compte Microsoft 365 ou Google sert à tout : l'agenda, les rendez-vous,
 * les contacts, le courrier, les fichiers. Un compte Dropbox ne sert QU'AU
 * rangement des documents (`lib/rangement`). Ajouter « dropbox » à
 * `Fournisseur` obligerait chaque table de l'agenda à lui inventer une ligne —
 * et laisserait écrire, sans que rien ne proteste, une demande d'agenda chez
 * Dropbox. Ici, c'est le compilateur qui la refuse.
 *
 * Ce qui est commun à tous — l'état d'une liaison, le témoin, la garde des
 * jetons, le retour — prend `FournisseurDeCompte` ; tout le reste garde
 * `Fournisseur`.
 */
export type FournisseurDeCompte = Fournisseur;

export const FOURNISSEURS_DE_COMPTE: readonly FournisseurDeCompte[] = ["microsoft", "google"];

export function estUnFournisseurDeCompte(valeur: unknown): valeur is FournisseurDeCompte {
  return estUnFournisseur(valeur);
}

/** Ce que le parcours de liaison doit savoir d'un fournisseur, quel qu'il soit. */
export interface RaccordDeCompte {
  /** Ce qui précède l'état d'une liaison, et aiguille le retour partagé avec la connexion. */
  prefixe: string;
  /** Le nom du témoin posé dans le navigateur qui demande la liaison. */
  temoin: string;
  /** La SEULE adresse de retour déclarée chez le fournisseur. */
  cheminRetour: string;
  /** Le nom du fournisseur, tel qu'on l'écrit dans une phrase. */
  nom: string;
}

export interface Raccord extends RaccordDeCompte {
  /** Le réglage du serveur qui dit à quels espaces la liaison est ouverte. */
  reglage: "MICROSOFT365_ESPACES" | "GOOGLE_AGENDA_ESPACES";
  /** Le nom de son agenda. */
  agenda: string;
  /** Le même, dans une phrase : « votre agenda Outlook », mais « votre Google Agenda » — pas « votre agenda Google Agenda ». */
  votreAgenda: string;
}

export const RACCORDS: Record<Fournisseur, Raccord> = {
  microsoft: {
    prefixe: "m365.",
    temoin: "m365_liaison",
    cheminRetour: "/api/auth/microsoft/callback",
    reglage: "MICROSOFT365_ESPACES",
    nom: "Microsoft",
    agenda: "Outlook",
    votreAgenda: "votre agenda Outlook",
  },
  google: {
    prefixe: "gagenda.",
    temoin: "gagenda_liaison",
    cheminRetour: "/api/auth/google/callback",
    reglage: "GOOGLE_AGENDA_ESPACES",
    nom: "Google",
    agenda: "Google Agenda",
    votreAgenda: "votre Google Agenda",
  },
};

/**
 * Le raccord de chacun.
 */
export const RACCORDS_DE_COMPTE: Record<FournisseurDeCompte, RaccordDeCompte> = {
  ...RACCORDS,
};

/**
 * Pour quoi une liaison est demandée. Le même parcours sert à tous ; au
 * retour, c'est ce qui dit où ramener la personne et quoi mettre en service.
 * « fichiers » : ranger les devis et les factures de l'entreprise dans le
 * stockage du Dirigeant (`lib/rangement`).
 * « rendezvous » : LIRE les rendez-vous de la personne dans son agenda, pour
 * les lui montrer sur l'accueil (`lib/agenda/rendezvous*.ts`) — le sens inverse
 * de « agenda », qui y écrit ses échéances.
 * « reception » : RECEVOIR dans la messagerie de NØDE OS les messages de sa
 * boîte Microsoft 365 (`lib/mail/releve*.ts`) — le sens inverse de « courrier »,
 * qui en fait partir. Microsoft seulement ; elle emporte toujours l'envoi :
 * une boîte qu'on relève est une boîte d'où l'on répond.
 * « dossiers » : LIRE, dans le stockage de la personne, les dossiers qu'elle
 * ouvre à son assistant (`lib/dossiers`) — le sens inverse de « fichiers », qui
 * y dépose, et à chacun le sien là où le rangement est au Dirigeant.
 * Noté avec l'état de la liaison (migration 062), jamais lu dans une adresse.
 */
export type UsageDeLiaison = "agenda" | "courrier" | "contacts" | "fichiers" | "rendezvous" | "reception" | "dossiers";
export const USAGES: readonly UsageDeLiaison[] = ["agenda", "courrier", "contacts", "fichiers", "rendezvous", "reception", "dossiers"];

/** Le nom du calendrier que nous créons chez l'un comme chez l'autre. */
export const NOM_DU_CALENDRIER = "NØDE OS";
