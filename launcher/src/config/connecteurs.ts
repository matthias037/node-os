import { planAllows, type FeatureId, type PlanId } from "@/config/plans";
import type { Fournisseur, FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";

/**
 * Les connecteurs : ce que NØDE OS envoie vers les outils du client.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE REGISTRE REMPLACE CELUI DE `ia.config.ts`
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'ancien décrivait sept cartes posées sur les intégrations d'origine de
 * Frappe. Relevé du 05/10/2026 sur les six espaces en service : aucune n'avait
 * jamais été reliée, et aucune ne pouvait l'être.
 *
 *   • Google Agenda, Contacts, Drive : le jeton était émis par la plateforme et
 *     rafraîchi par le site du client, qui n'a pas les identifiants. Le
 *     parcours butait de toute façon avant — témoin posé sur le sous-domaine,
 *     retour sur le domaine racine ;
 *   • Slack : l'adresse était enregistrée, la carte passait à « Branché », et
 *     RIEN n'écrivait jamais vers cette adresse ;
 *   • Dropbox : deux clés enregistrées, sans l'autorisation qui permet de s'en
 *     servir, et la carte passait elle aussi à « Branché ».
 *
 * Ici, une entrée n'existe que si quelque chose part réellement. Tout le reste
 * est dit sur l'écran comme « pas encore », sans bouton.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucune dépendance
 *     serveur, aucun composant React.
 */

// ─────────────────────────────────────────────────────────────────────────────
// L'agenda
// ─────────────────────────────────────────────────────────────────────────────

export type SourceAgendaId = "rendezvous" | "planning" | "relances" | "taches" | "conges" | "absences";

export interface SourceAgenda {
  cle: SourceAgendaId;
  libelle: string;
  detail: string;
  /** Sans cette fonction dans le forfait, le doctype n'est même pas installé. */
  fonction: FeatureId;
  /**
   * L'écran dont la source dépend : retiré à la personne, la source l'est aussi.
   * Absent : la source ne vit d'aucun écran qu'on puisse retirer (ses propres
   * rendez-vous, enregistrés depuis NØDE Mail, qui n'a pas d'écrans à la carte).
   */
  ecran?: string;
  /** Réservé au Dirigeant : la source porte sur d'autres que soi. */
  dirigeant?: boolean;
}

export const SOURCES_AGENDA: readonly SourceAgenda[] = [
  {
    // Ceux qu'on enregistre soi-même — depuis la carte « Ajouter à l'agenda »
    // de NØDE Mail. Ils vivent dans notre base (`rendez_vous`), pas chez
    // Frappe, et aucun écran ne les retire.
    cle: "rendezvous",
    libelle: "Mes rendez-vous",
    detail: "Les rendez-vous que vous enregistrez dans NØDE OS, par exemple depuis un e-mail.",
    fonction: "mail",
  },
  {
    // Les créneaux que le Dirigeant pose dans le planning d'équipe (migration
    // 087). Comme les rendez-vous, aucun écran ne les retire : c'est le travail
    // de la personne, et sa place dans son agenda.
    cle: "planning",
    libelle: "Mon planning",
    detail: "Les créneaux que le Dirigeant vous attribue dans le planning d'équipe : où, quand, pour quel chantier.",
    fonction: "gantt",
  },
  {
    cle: "relances",
    libelle: "Mes relances",
    detail: "Les relances commerciales qui vous sont assignées et qui restent à faire.",
    fonction: "crm",
    ecran: "crm/relances",
  },
  {
    cle: "taches",
    libelle: "Mes tâches de projet",
    detail: "L'échéance de chaque tâche ouverte dont vous êtes responsable.",
    fonction: "gantt",
    ecran: "gantt/taches",
  },
  {
    cle: "conges",
    libelle: "Mes congés",
    detail: "Vos congés validés. Le motif n'est jamais écrit dans l'agenda.",
    fonction: "rh",
    ecran: "rh/conges",
  },
  {
    cle: "absences",
    libelle: "Les absences de l'équipe",
    detail: "Les congés validés de chacun, sous la forme « Absent : prénom nom », sans motif.",
    fonction: "rh",
    ecran: "rh/conges",
    dirigeant: true,
  },
];

export const SOURCES_PAR_DEFAUT: readonly SourceAgendaId[] = ["rendezvous", "planning", "relances", "taches", "conges"];

/**
 * Les sources qu'une personne peut mettre dans son agenda.
 *
 * Trois conditions, toutes vérifiées de nouveau à CHAQUE lecture du lien : le
 * forfait de l'entreprise, le rôle, et les écrans que le Dirigeant a retirés à
 * la personne. Une source cochée hier et fermée aujourd'hui disparaît de
 * l'agenda à la lecture suivante — le réglage n'est jamais une autorisation.
 */
export function sourcesOuvertes(o: {
  plan: PlanId;
  estDirigeant: boolean;
  ecransRetires: Iterable<string>;
}): SourceAgenda[] {
  const retires = new Set(o.ecransRetires);
  return SOURCES_AGENDA.filter(
    (s) => planAllows(o.plan, s.fonction) && (!s.dirigeant || o.estDirigeant) && !(s.ecran && retires.has(s.ecran)),
  );
}

/** Ne garde que des clés connues, sans doublon, dans l'ordre du registre. */
export function sourcesValides(demandees: unknown): SourceAgendaId[] {
  if (!Array.isArray(demandees)) return [];
  const voulues = new Set(demandees.map((v) => String(v)));
  return SOURCES_AGENDA.filter((s) => voulues.has(s.cle)).map((s) => s.cle);
}

// ─────────────────────────────────────────────────────────────────────────────
// Les canaux
// ─────────────────────────────────────────────────────────────────────────────

export type GenreCanal = "slack" | "discord" | "google_chat" | "teams" | "whatsapp" | "webhook";

/**
 * Les genres qui se branchent en COLLANT UNE ADRESSE — tous, sauf WhatsApp.
 *
 * Un salon est une adresse que le Dirigeant possède ; un numéro WhatsApp est le
 * téléphone d'une personne, et c'est elle qui s'inscrit. Tout ce qui écrit « à
 * une adresse » (le contrôle de l'adresse, l'envoi, le verdict d'une réponse)
 * prend ce type-ci : le compilateur refuse qu'un canal WhatsApp y soit glissé.
 */
export type GenreParAdresse = Exclude<GenreCanal, "whatsapp">;

/** Les salons qui reçoivent un message par leur adresse : ni automatisation, ni WhatsApp. */
export type GenreDeSalon = Exclude<GenreCanal, "webhook" | "whatsapp">;

export interface DefinitionGenre {
  genre: GenreCanal;
  nom: string;
  /** « discussion » : un message lisible. « automatisation » : des données signées. */
  famille: "discussion" | "automatisation";
  resume: string;
  /** Où trouver l'adresse à coller — les gestes, dans l'ordre, chez le fournisseur. */
  obtenir: readonly string[];
  /** Forme de l'adresse attendue, montrée dans le champ vide. */
  exemple: string;
  /** La page du fournisseur qui décrit ces gestes. */
  aide: string;
  /** Ce qu'il faut savoir avant, quand il y a quelque chose à savoir. */
  reserve?: string;
  /**
   * Le service ACCEPTE l'envoi sans dire s'il l'a publié : seul l'œil de la
   * personne peut confirmer que le message d'essai est arrivé.
   *
   * ── Pourquoi Teams, et lui seul ───────────────────────────────────────────
   *
   * Slack répond « ok » quand le message est dans le salon, Discord 204. Teams,
   * lui, ne reçoit pas le message : c'est un flux Power Automate qui le reçoit,
   * répond 202 « accepté » dans tous les cas, puis publie — ou échoue, sans rien
   * nous dire (mesuré par d'autres avant nous : un format qu'il ne comprend pas
   * est accepté puis jeté en silence). Enregistrer le canal sur ce 202 serait
   * refaire l'ancien écran : « Branché », et rien dans le salon.
   *
   * Pour ces services, l'écran demande donc : « le message est-il arrivé ? ».
   */
  confirmation?: boolean;
  /**
   * Le canal ne se branche pas en collant une adresse : c'est la PERSONNE qui
   * s'inscrit, depuis son téléphone, par un code que le Dirigeant lui remet.
   *
   * ── Pourquoi WhatsApp, et lui seul ────────────────────────────────────────
   *
   * WhatsApp n'accepte un message automatique que vers quelqu'un qui a demandé
   * à le recevoir — et le Dirigeant ne peut pas le demander à sa place. Le
   * message que la personne envoie est à la fois son accord et la preuve que
   * le numéro est le sien (`lib/connecteurs/whatsapp/`).
   *
   * ⚠️  Un genre « par invitation » n'est proposé qu'aux espaces où il est
   *     ouvert (`WHATSAPP_ESPACES`) : l'écran l'écarte sinon.
   */
  parInvitation?: boolean;
}

export const GENRES_CANAL: readonly DefinitionGenre[] = [
  {
    genre: "slack",
    nom: "Slack",
    famille: "discussion",
    resume: "Un message dans le salon de votre choix quand un événement survient.",
    obtenir: [
      "Dans Slack, ouvrez api.slack.com/apps et créez une application « From scratch » dans votre espace.",
      "Activez « Incoming Webhooks », puis « Add New Webhook to Workspace » et choisissez le salon.",
      "Copiez l'adresse qui commence par https://hooks.slack.com/services/ et collez-la ici.",
    ],
    exemple: "https://hooks.slack.com/services/T…/B…/…",
    aide: "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks",
  },
  {
    genre: "discord",
    nom: "Discord",
    famille: "discussion",
    resume: "Un message dans le salon de votre choix quand un événement survient.",
    obtenir: [
      "Dans Discord, ouvrez les paramètres du salon, puis « Intégrations ».",
      "Cliquez sur « Créer un webhook », donnez-lui un nom, puis « Copier l'URL du webhook ».",
      "Collez ici l'adresse qui commence par https://discord.com/api/webhooks/.",
    ],
    exemple: "https://discord.com/api/webhooks/…/…",
    aide: "https://support.discord.com/hc/fr/articles/228383668",
  },
  {
    genre: "google_chat",
    nom: "Google Chat",
    famille: "discussion",
    resume: "Un message dans l'espace Google Chat de votre équipe.",
    obtenir: [
      "Dans Google Chat, ouvrez l'espace, puis son menu « Applications et intégrations ».",
      "Cliquez sur « Ajouter des webhooks », donnez un nom, puis « Enregistrer ».",
      "Copiez l'adresse qui commence par https://chat.googleapis.com/v1/spaces/ et collez-la ici.",
    ],
    exemple: "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…",
    aide: "https://developers.google.com/workspace/chat/quickstart/webhooks",
    reserve:
      "Google réserve les webhooks aux comptes Google Workspace Business ou Enterprise, et votre administrateur doit les avoir autorisés.",
  },
  {
    genre: "teams",
    nom: "Microsoft Teams",
    famille: "discussion",
    resume: "Un message dans le canal Teams de votre choix quand un événement survient.",
    obtenir: [
      "Dans Teams, ouvrez le canal, puis « … » (Autres options) et « Workflows » (« Flux de travail »).",
      "Choisissez le modèle « Send webhook alerts to a channel » (« Envoyer des alertes webhook à un canal »), puis l'équipe et le canal, et enregistrez.",
      "Copiez l'adresse du webhook que Teams affiche à la fin, et collez-la ici.",
    ],
    exemple: "https://….environment.api.powerplatform.com/powerautomate/automations/direct/workflows/…",
    aide: "https://support.microsoft.com/fr-fr/office/323660ec-12ca-40b1-a1d3-a3df47e808c4",
    reserve:
      "Prenez bien le modèle ouvert à « n'importe qui » : ceux réservés à certaines personnes exigent une connexion Microsoft que NØDE OS n'a pas. Microsoft accepte l'envoi sans dire si le flux l'a publié : c'est vous qui confirmerez que le message d'essai est arrivé.",
    confirmation: true,
  },
  {
    genre: "whatsapp",
    nom: "WhatsApp",
    famille: "discussion",
    resume: "Un message sur le téléphone de la personne quand un événement survient.",
    obtenir: [
      "Dites qui prévenir, et de quoi.",
      "Ouvrez le lien d'invitation sur SON téléphone, ou envoyez-le-lui.",
      "WhatsApp s'ouvre sur un message tout prêt : dès qu'il est envoyé, c'est branché.",
    ],
    // Ni adresse à coller, ni page d'aide d'un fournisseur : tout se passe ici.
    exemple: "",
    aide: "",
    reserve:
      "C'est la personne qui s'inscrit, depuis son téléphone : WhatsApp l'exige, et c'est ce qui prouve que le numéro est le sien. Elle en sort quand elle veut, en répondant STOP.",
    parInvitation: true,
  },
  {
    genre: "webhook",
    nom: "Zapier, Make, n8n ou votre propre outil",
    famille: "automatisation",
    resume:
      "Les données de l'événement, envoyées à l'adresse que vous indiquez. De là, votre outil d'automatisation alimente un tableur, une comptabilité, un SMS…",
    obtenir: [
      "Dans votre outil, créez un déclencheur de type « Webhook » (Zapier : « Webhooks by Zapier — Catch Hook » ; Make : « Webhooks — Custom webhook » ; n8n : nœud « Webhook », méthode POST).",
      "Copiez l'adresse https:// qu'il vous donne et collez-la ici.",
      "Envoyez l'essai : votre outil reçoit un exemple et apprend ainsi la forme des données.",
    ],
    exemple: "https://hooks.zapier.com/hooks/catch/…",
    aide: "https://zapier.com/apps/webhook/integrations",
  },
];

export function genreDeCanal(genre: string): DefinitionGenre | undefined {
  return GENRES_CANAL.find((g) => g.genre === genre);
}

/** Un espace ne garde pas plus de canaux que ce qu'un Dirigeant peut suivre des yeux. */
export const MAX_CANAUX = 10;

// ─────────────────────────────────────────────────────────────────────────────
// Les événements
// ─────────────────────────────────────────────────────────────────────────────

export type EvenementId =
  | "piste_creee"
  | "affaire_creee"
  | "affaire_gagnee"
  | "commande_validee"
  | "facture_emise"
  | "paiement_recu";

export interface DefinitionEvenement {
  id: EvenementId;
  libelle: string;
  /** La phrase du pluriel, pour le message groupé : « 12 nouvelles pistes ». */
  pluriel: string;
  detail: string;
  fonction: FeatureId;
  /** L'écran vers lequel le message renvoie : `base/slug`. */
  ecran: string;
}

/**
 * ── Pourquoi rien de ce qui touche aux salariés ─────────────────────────────
 *
 * ⚠️  Aucun événement RH (demande de congé, arrêt, note de frais), et ce n'est
 *     pas un oubli. Un salon de discussion est lu par toute l'équipe et hébergé
 *     par un tiers : y écrire qu'une personne s'absente, et pourquoi, sort une
 *     donnée personnelle — parfois de santé — du logiciel où le Dirigeant l'a
 *     cloisonnée écran par écran. Les événements d'ici sont commerciaux.
 */
export const EVENEMENTS: readonly DefinitionEvenement[] = [
  {
    id: "piste_creee",
    libelle: "Nouvelle piste",
    pluriel: "nouvelles pistes",
    detail: "Une piste vient d'être créée dans le CRM.",
    fonction: "crm",
    ecran: "crm/pistes",
  },
  {
    id: "affaire_creee",
    libelle: "Nouvelle affaire",
    pluriel: "nouvelles affaires",
    detail: "Une affaire vient d'être ouverte.",
    fonction: "crm",
    ecran: "crm/affaires",
  },
  {
    id: "affaire_gagnee",
    libelle: "Affaire gagnée",
    pluriel: "affaires gagnées",
    detail: "Une affaire vient de passer à un état gagné.",
    fonction: "crm",
    ecran: "crm/affaires",
  },
  {
    id: "commande_validee",
    libelle: "Commande validée",
    pluriel: "commandes validées",
    detail: "Une commande client vient d'être validée.",
    fonction: "erp",
    ecran: "erp/commandes",
  },
  {
    id: "facture_emise",
    libelle: "Facture émise",
    pluriel: "factures émises",
    detail: "Une facture de vente vient d'être validée (les avoirs ne sont pas annoncés).",
    fonction: "erp",
    ecran: "erp/factures-vente",
  },
  {
    id: "paiement_recu",
    libelle: "Paiement reçu",
    pluriel: "paiements reçus",
    detail: "Un encaissement vient d'être enregistré.",
    fonction: "erp",
    ecran: "erp/paiements",
  },
];

export function evenementParId(id: string): DefinitionEvenement | undefined {
  return EVENEMENTS.find((e) => e.id === id);
}

/** Les événements que le forfait de l'entreprise permet de surveiller. */
export function evenementsOuverts(plan: PlanId): DefinitionEvenement[] {
  return EVENEMENTS.filter((e) => planAllows(plan, e.fonction));
}

/** Ne garde que des événements connus ET ouverts au forfait, sans doublon. */
export function evenementsValides(demandes: unknown, plan: PlanId): EvenementId[] {
  if (!Array.isArray(demandes)) return [];
  const voulus = new Set(demandes.map((v) => String(v)));
  return evenementsOuverts(plan)
    .filter((e) => voulus.has(e.id))
    .map((e) => e.id);
}

/**
 * Ce que reçoit une automatisation — montré tel quel sur l'écran, pour que le
 * Dirigeant sache quoi relier dans son outil avant même le premier essai.
 *
 * ⚠️  CE N'EST PAS LE CODE QUI ENVOIE : c'est une illustration, et elle peut donc
 *     mentir. Un test (`tests/connecteurs-catalogue.test.mts`) compare ses clés,
 *     une à une, à celles d'un véritable envoi : ajouter un champ d'un côté sans
 *     l'autre le fait échouer.
 */
export const EXEMPLE_WEBHOOK = {
  evenement: "affaire_gagnee",
  libelle: "Affaire gagnée",
  espace: "Votre entreprise",
  envoye_le: "2026-01-15T09:30:00.000Z",
  essai: false,
  document: {
    identifiant: "CRM-DEAL-2026-00012",
    societe: "Exemple SARL",
    montant: 12400,
    devise: "EUR",
    statut: "Won",
    responsable: "vous@exemple.fr",
    cloture_prevue: "2026-01-31",
    cloture: "2026-01-15",
  },
  lien: "https://votre-espace.node-os.fr/crm/affaires/CRM-DEAL-2026-00012",
} as const;

/** Les en-têtes qui accompagnent chaque envoi vers une automatisation. */
export const EN_TETES_WEBHOOK = {
  evenement: "X-NodeOS-Evenement",
  signature: "X-NodeOS-Signature",
  /**
   * Le numéro de l'occurrence, le même à chaque nouvelle tentative.
   *
   * Un envoi peut arriver DEUX fois : si notre serveur s'arrête entre l'instant
   * où le message part et celui où il le note, il le renverra. C'est le prix de
   * « ne jamais en perdre un ». Ce numéro permet à l'outil d'en face d'écarter
   * le doublon — et c'est la seule façon honnête de le lui permettre.
   */
  identifiant: "X-NodeOS-Identifiant",
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Ce qui est relié ailleurs dans le produit, et ce qui ne l'est pas
// ─────────────────────────────────────────────────────────────────────────────

export interface DejaRelie {
  nom: string;
  detail: string;
  /** L'écran où cela se règle. Absent : rien à régler, c'est en place. */
  href?: string;
  libelleLien?: string;
  /** Réservé au Dirigeant : le lien n'est proposé qu'à lui. */
  dirigeant?: boolean;
  fonction?: FeatureId;
}

/**
 * Ce qui tourne déjà, et qui se règle sur un autre écran.
 *
 * La page des connecteurs ne les porte pas — deux écrans pour un même réglage
 * donnent deux vérités — mais elle les nomme : qui cherche « Gmail » ou « la
 * facture électronique » ici doit apprendre où c'est, pas conclure que cela
 * n'existe pas.
 */
export const DEJA_RELIES: readonly DejaRelie[] = [
  {
    nom: "Votre messagerie",
    detail:
      "Gmail et Google Workspace (par mot de passe d'application), OVHcloud, Gandi, IONOS, Infomaniak, ou tout serveur IMAP et SMTP. Vos devis et factures partent de votre propre adresse.",
    href: "/settings/messagerie",
    libelleLien: "Régler la messagerie",
    fonction: "mail",
  },
  {
    nom: "Connexion par Google ou Microsoft",
    detail: "Chacun peut ouvrir sa session avec son compte professionnel, sans mot de passe de plus.",
  },
  {
    nom: "Facturation électronique",
    detail:
      "L'émission, la réception et le suivi de vos factures passent par SUPER PDP, votre plateforme agréée, une fois votre compte relié.",
    href: "/settings/facturation-electronique",
    libelleLien: "Relier la facturation électronique",
    dirigeant: true,
    fonction: "erp",
  },
  {
    nom: "Reprise de vos fichiers",
    detail: "Excel, CSV, PDF ou export SQL : l'assistant lit vos fichiers et propose les fiches à créer.",
  },
];

export interface PasEncore {
  nom: string;
  /** Pourquoi ce n'est pas là — le vrai motif, pas une date. */
  pourquoi: string;
  /** Ce qui s'en approche aujourd'hui, quand quelque chose s'en approche. */
  enAttendant?: string;
  /**
   * Cette ligne ne vaut que tant que la fonction n'est PAS ouverte à l'espace :
   * là où elle l'est, un écran la propose, et l'écrire en plus sous « Pas
   * encore » serait dire une chose et son contraire.
   */
  saufSiOuvert?: Ouverture;
}

/**
 * Ce qui peut être ouvert à un espace, et retire alors une ligne de « Pas
 * encore » : la liaison d'un agenda (par fournisseur), l'envoi d'e-mails depuis
 * une boîte Microsoft 365 et la réception de ses messages, l'import d'un carnet
 * de contacts, le rangement des documents, la lecture des rendez-vous, celle
 * des dossiers par l'assistant (chacun par fournisseur) — autant de réglages
 * distincts côté serveur.
 */
export type Ouverture =
  | Fournisseur
  | "courrier-microsoft"
  | "reception-microsoft"
  | `contacts-${Fournisseur}`
  | `documents-${FournisseurDeCompte}`
  | `rendezvous-${Fournisseur}`
  | `dossiers-${Fournisseur}`
  // WhatsApp, pour prévenir l'équipe : un réglage à lui (`WHATSAPP_ESPACES`).
  | "whatsapp";

/**
 * Ce qui n'existe pas encore. Sans bouton, sans date.
 *
 * ⚠️  NE PAS REMETTRE UN BOUTON ICI « en attendant ». C'est exactement ce que
 *     faisait l'écran précédent : « Connecter avec Google » menait à un message
 *     d'erreur, et « Configurer » enregistrait un réglage qui ne servait à rien.
 */
/** Ce qui reste « pas encore » pour un espace, selon ce qui lui est ouvert. */
export function pasEncorePour(ouvertes: readonly Ouverture[]): PasEncore[] {
  return PAS_ENCORE.filter((p) => !(p.saufSiOuvert && ouvertes.includes(p.saufSiOuvert)));
}

export const PAS_ENCORE: readonly PasEncore[] = [
  {
    nom: "Votre agenda Outlook, tenu à jour par votre compte Microsoft 365",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu sur de vrais agendas. Il demandera l'accord de l'administrateur de votre Microsoft 365 — c'est Microsoft qui l'exige.",
    enAttendant:
      "L'abonnement d'agenda ci-dessus fonctionne déjà avec Outlook, au rythme où Outlook relit le lien ; et un message peut partir dans un canal Teams.",
    saufSiOuvert: "microsoft",
  },
  {
    nom: "Votre Google Agenda, tenu à jour par votre compte Google",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu sur de vrais agendas, et que Google a validé NØDE OS pour cette autorisation.",
    enAttendant: "L'abonnement d'agenda ci-dessus fonctionne déjà avec Google Agenda, au rythme où Google relit le lien — parfois une fois par jour.",
    saufSiOuvert: "google",
  },
  {
    nom: "Vos e-mails envoyés depuis votre boîte Microsoft 365",
    pourquoi:
      "Microsoft n'accepte plus de mot de passe pour ses boîtes : l'envoi passe par votre compte Microsoft. C'est écrit, mais pas encore éprouvé sur une vraie boîte : nous l'ouvrons dès qu'il a tenu sur de vrais envois. Il demandera l'accord de l'administrateur de votre Microsoft 365.",
    enAttendant:
      "Vos devis et vos factures partent d'une boîte raccordée par son mot de passe (Gmail, OVH, Hostinger…), dans Paramètres, « Boîtes mail ».",
    saufSiOuvert: "courrier-microsoft",
  },
  {
    nom: "Vos contacts Outlook, ajoutés à vos pistes",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai carnet : nous l'ouvrons dès qu'il a tenu sur de vrais comptes. Ce sera une lecture unique, à votre demande, des contacts que vous cochez — et elle pourra demander l'accord de l'administrateur de votre Microsoft 365.",
    enAttendant: "Vos contacts s'importent par fichier : exportez-les d'Outlook, l'assistant du CRM lit le fichier et propose les fiches.",
    saufSiOuvert: "contacts-microsoft",
  },
  {
    nom: "Vos contacts Google, ajoutés à vos pistes",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai carnet : nous l'ouvrons dès qu'il a tenu sur de vrais comptes, et que Google a validé NØDE OS pour cette autorisation. Ce sera une lecture unique, à votre demande, des contacts que vous cochez.",
    enAttendant: "Vos contacts s'importent par fichier : exportez-les de Google Contacts, l'assistant du CRM lit le fichier et propose les fiches.",
    saufSiOuvert: "contacts-google",
  },
  {
    nom: "Vos devis et vos factures, rangés dans votre OneDrive",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu sur de vrais dépôts. NØDE OS n'y verra qu'un dossier, le sien — et il demandera l'accord de l'administrateur de votre Microsoft 365.",
    enAttendant: "Chaque devis et chaque facture se télécharge en PDF depuis sa fiche.",
    saufSiOuvert: "documents-microsoft",
  },
  {
    nom: "Vos devis et vos factures, rangés dans votre Google Drive",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu sur de vrais dépôts. NØDE OS n'y verra qu'un dossier, le sien.",
    enAttendant: "Chaque devis et chaque facture se télécharge en PDF depuis sa fiche.",
    saufSiOuvert: "documents-google",
  },
  // ⚠️  Jusqu'au 08/10/2026 : « une autorisation bien plus large que celle
  //     d'envoyer, que nous ne demandons pas ». Elle se demande désormais, À
  //     PART, à qui le veut (`lib/mail/releve*.ts`) : la ligne ne reste que là
  //     où la réception n'est pas encore ouverte, et dit pourquoi.
  {
    nom: "Lire votre messagerie Outlook dans NØDE OS",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur une vraie boîte : nous l'ouvrons dès qu'il a tenu. Ce sera à votre demande seulement — les messages reçus dans votre boîte Microsoft 365, copiés ici sans rien changer dans Outlook — et il demandera l'accord de l'administrateur de votre Microsoft 365.",
    enAttendant: "Les réponses de vos clients se lisent dans Outlook.",
    saufSiOuvert: "reception-microsoft",
  },
  // ⚠️  Jusqu'au 07/10/2026, une seule ligne : « Vos rendez-vous Outlook ou
  //     Google, lus dans NØDE OS — une autorisation bien plus large, que nous
  //     ne demandons pas ». Elle se demande désormais, À PART, à qui le veut
  //     (`lib/agenda/rendezvous.ts`) : la ligne ne reste que là où la lecture
  //     n'est pas encore ouverte, et dit pourquoi.
  {
    nom: "Vos rendez-vous Outlook, affichés dans NØDE OS",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur de vrais agendas : nous l'ouvrons dès qu'il a tenu. Ce sera à votre demande seulement — vos rendez-vous d'aujourd'hui et de demain, lus quand vous ouvrez votre accueil, jamais enregistrés — et il pourra demander l'accord de l'administrateur de votre Microsoft 365.",
    enAttendant: "Vos échéances NØDE OS, elles, vont déjà dans votre agenda : c'est la tuile « Votre agenda », plus haut.",
    saufSiOuvert: "rendezvous-microsoft",
  },
  {
    nom: "Vos rendez-vous Google Agenda, affichés dans NØDE OS",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur de vrais agendas : nous l'ouvrons dès qu'il a tenu, et que Google a validé NØDE OS pour cette autorisation. Ce sera à votre demande seulement — vos rendez-vous d'aujourd'hui et de demain, lus quand vous ouvrez votre accueil, jamais enregistrés.",
    enAttendant: "Vos échéances NØDE OS, elles, vont déjà dans votre agenda : c'est la tuile « Votre agenda », plus haut.",
    saufSiOuvert: "rendezvous-google",
  },
  // ⚠️  Jusqu'au 08/10/2026, une seule ligne : « WhatsApp, en envoi automatique
  //     — exige un compte Meta Business vérifié ». Prévenir l'ÉQUIPE s'écrit
  //     désormais (`lib/connecteurs/whatsapp/`) : la ligne ne reste que là où
  //     ce n'est pas encore ouvert. Écrire aux CLIENTS, lui, reste à faire —
  //     et pour une raison qui n'est pas la même.
  {
    nom: "WhatsApp, pour prévenir votre équipe",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur de vrais téléphones : nous l'ouvrons dès qu'il a tenu. Chacun s'y inscrira lui-même, depuis son téléphone — c'est WhatsApp qui l'exige — et en sortira d'un mot.",
    enAttendant: "Vos salons Teams, Slack, Discord ou Google Chat préviennent déjà votre équipe : c'est la tuile « Les salons de l'équipe », plus haut.",
    saufSiOuvert: "whatsapp",
  },
  {
    nom: "WhatsApp, pour écrire à vos clients",
    pourquoi:
      "Qu'un message parte tout seul vers vos clients, depuis VOTRE numéro, exige que Meta habilite NØDE OS à gérer le compte WhatsApp d'autres entreprises. Ce n'est pas fait.",
    enAttendant: "Sur chaque fiche de piste, d'interlocuteur ou de client, le bouton « WhatsApp » ouvre la conversation avec la personne : c'est vous qui écrivez et envoyez.",
  },
  // ⚠️  Jusqu'au 10/10/2026, une seule ligne : « La lecture de vos dossiers par
  //     l'assistant — il ne lit aucun de vos dossiers, chez personne ». Elle se
  //     demande désormais, À PART, à qui le veut (`lib/dossiers/`) : chez
  //     Google Drive et OneDrive, la ligne ne reste que là où ce n'est pas
  //     encore ouvert.
  {
    nom: "Vos dossiers OneDrive, lus par votre assistant",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu. Ce sera à votre demande seulement — vous cocherez les dossiers où votre assistant peut chercher et lire, et il ne verra rien d'autre — et il pourra demander l'accord de l'administrateur de votre Microsoft 365.",
    // ⚠️  Jusqu'au 07/10/2026, cette ligne disait « vos documents se déposent
    //     dans Documents d'entreprise ». C'était FAUX : cette page annonce une
    //     fonction qui n'existe encore pour personne, et n'accepte aucun
    //     fichier. Ce qui est vrai : un assistant lit le fichier qu'on lui joint.
    enAttendant: "Un assistant lit le fichier que vous joignez à la conversation — un tableau, un PDF.",
    saufSiOuvert: "dossiers-microsoft",
  },
  {
    nom: "Vos dossiers Google Drive, lus par votre assistant",
    pourquoi:
      "C'est écrit, mais pas encore éprouvé sur un vrai compte : nous l'ouvrons dès qu'il a tenu, et que Google a validé NØDE OS pour cette autorisation — lire un Drive est celle qu'il surveille le plus. Ce sera à votre demande seulement : vous cocherez les dossiers où votre assistant peut chercher et lire, et il ne verra rien d'autre.",
    enAttendant: "Un assistant lit le fichier que vous joignez à la conversation — un tableau, un PDF.",
    saufSiOuvert: "dossiers-google",
  },
];
