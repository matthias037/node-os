import {
  MOIS_OFFERTS_ANNUEL,
  PLANS,
  REMISE_ANNUELLE_POURCENT,
  type PlanId,
  type FeatureId,
} from "@/config/plans";
import { CREDIT_PACKS } from "@/config/credit-packs";
import { CREDITS_PAR_TOUR } from "@/config/modeles-ia";
import { CREDITS_PAR_MINUTE_AUDIO, CREDITS_ANALYSE } from "@/config/sessions";
import { COUT_ETUDE } from "@/config/marketseek";
import { COUT_MESSAGE, COUT_REDACTION } from "@/config/growth";
import { AI_MODELS } from "@/types/conversation-types";
import { PARCOURS_LOGICIELS, type Course } from "@/config/courses";

/**
 * Contenu de la page publique.
 *
 * ── Une règle, et une seule : ne présenter que ce qui existe ────────────────
 *
 * Vendre une fonction qui n'est pas livrable est une pratique commerciale
 * trompeuse (art. L121-2 du code de la consommation). Ce n'est pas un risque
 * théorique : la page porte le SIRET de l'éditeur.
 *
 * État vérifié le 6 septembre 2026, dans le code et sur le serveur :
 *
 *   ✅ CRM ........................... écrans natifs du launcher (05/09)
 *   ✅ ERP (devis, factures, stock, production, FEC)
 *   ✅ Facture électronique (18/09/2026) — éprouvée en PRODUCTION sur l'espace
 *      de l'éditeur, relié à SUPER PDP : envoi depuis la fiche, étapes
 *      remontées, encaissement signalé, réception en brouillon d'achat
 *      (`lib/facturation-electronique/`, `docs/facturation-electronique.md`).
 *      Ce n'est PAS un logiciel de plus : c'est une fonction de l'ERP.
 *   ✅ RH ............................ sans la paie, qui n'est pas vendue
 *   ✅ Projets & planning
 *   ✅ NØDE Mail ..................... relève IMAP et envoi vérifiés (02/09)
 *   ✅ Conversation IA
 *   ✅ Sessions IA ................... reconstruites dans le launcher (07/08)
 *   ✅ Autopilot + Atelier ........... essai réel chez un client (04/09)
 *   ✅ Pointage ...................... borne éprouvée de bout en bout (05/09)
 *   ✅ Support client, reprise de données, connexion Google et Microsoft
 *   ✅ Connecteurs ................... refaits le 06/10/2026 : l'agenda par
 *      abonnement (Google Agenda, Outlook, Apple), un message dans un salon
 *      (Slack, Discord, Google Chat), les automatisations par webhook. Les
 *      requêtes ont été rejouées sur le bac à sable ; AUCUN envoi n'a été
 *      constaté vers un vrai salon — le produit refuse d'enregistrer un canal
 *      qui n'a pas reçu son message d'essai, c'est ce qui tient la promesse.
 *   🧪 Microsoft Teams ................ canal livré le 06/10/2026, « à l'essai » :
 *      jamais vu arriver dans un vrai Teams. Il n'entre PAS dans `SOCLE` tant
 *      que ce n'est pas constaté ; la FAQ le dit « à l'essai ».
 *   🧪 Agenda par le compte relié (Outlook par Microsoft 365, Google Agenda)
 *      … écrit les 06 et 07/10/2026, FERMÉ aux clients (`MICROSOFT365_ESPACES`,
 *      `GOOGLE_AGENDA_ESPACES`) tant qu'il n'a pas tenu sur un vrai compte. Il
 *      est dans « ce qui n'existe pas encore ».
 *   🧪 Import des contacts (Google Contacts, Outlook) dans les pistes … écrit
 *      le 07/10/2026 : une lecture UNIQUE du carnet, à la demande de la
 *      personne, qui coche ce qui entre dans le CRM. FERMÉ aux clients
 *      (`GOOGLE_CONTACTS_ESPACES`, `MICROSOFT365_CONTACTS_ESPACES`) tant qu'il
 *      n'a pas tenu sur un vrai carnet. Il est dans « ce qui n'existe pas
 *      encore ». Ce n'est PAS une synchronisation : ne jamais l'écrire ainsi.
 *   🧪 Rangement des devis et des factures dans Google Drive, OneDrive ou
 *      Dropbox … écrit le 07/10/2026 (Dropbox : le 08/10) : le PDF de chaque
 *      document validé, déposé dans UN dossier du stockage du Dirigeant, que
 *      NØDE OS est seul à voir de son côté. FERMÉ aux clients
 *      (`GOOGLE_DRIVE_ESPACES`, `MICROSOFT365_FICHIERS_ESPACES`,
 *      `DROPBOX_ESPACES`) tant qu'il n'a pas tenu sur un vrai
 *      compte. Il est dans « ce qui n'existe pas encore ». Ce n'est NI une
 *      sauvegarde, NI une synchronisation : ne jamais l'écrire ainsi.
 *   🧪 WhatsApp pour prévenir l'ÉQUIPE … écrit le 08/10/2026 : ce qui
 *      s'annonce dans les salons arrive aussi sur le téléphone de qui s'y est
 *      inscrit LUI-MÊME (un code envoyé depuis son téléphone), depuis le numéro
 *      de NØDE OS. FERMÉ aux clients (`WHATSAPP_ESPACES`) tant qu'il n'a pas
 *      tenu sur de vrais téléphones. Il est dans « ce qui n'existe pas
 *      encore ». Ce n'est PAS « WhatsApp intégré », ni un envoi aux CLIENTS du
 *      client : cela, personne ne l'a, et il ne faut jamais l'écrire.
 *   🧪 Réception des messages d'une boîte Microsoft 365 … écrite le
 *      08/10/2026 : les messages REÇUS, copiés dans la messagerie de NØDE OS
 *      toutes les cinq minutes, à la demande du titulaire. FERMÉE aux clients
 *      (`MICROSOFT365_RECEPTION_ESPACES`) tant qu'elle n'a pas tenu sur une
 *      vraie boîte. Elle est dans « ce qui n'existe pas encore ». Ce n'est PAS
 *      une synchronisation : rien de ce qu'on fait ici ne change dans Outlook.
 *   🧪 Lecture des dossiers par l'assistant (Google Drive, OneDrive) … écrite
 *      le 10/10/2026 : chacun coche les dossiers de SON stockage où son
 *      assistant peut chercher et lire. FERMÉE aux clients
 *      (`GOOGLE_DOSSIERS_ESPACES`, `MICROSOFT365_DOSSIERS_ESPACES`) tant
 *      qu'elle n'a pas tenu sur un vrai compte — et, chez Google, tant qu'il
 *      n'a pas validé l'application pour une autorisation « restreinte ». Elle
 *      est dans « ce qui n'existe pas encore ». Ce n'est PAS « l'assistant
 *      connaît votre Drive » : il ne voit que les dossiers cochés, rien n'est
 *      indexé ni copié, et Dropbox n'en est pas.
 *   ❌ Lecture de l'agenda (sens retour) : N'EXISTE PAS. Les cartes d'origine
 *      de Frappe — jamais reliées, par aucun client, et qui ne pouvaient pas
 *      l'être — ont quitté l'écran le 06/10/2026. « Sauvegardes sur Dropbox » a été écrit ici
 *      pendant un mois sans qu'aucune sauvegarde n'y soit jamais partie : ce
 *      que Dropbox reçoit depuis le 08/10/2026, ce sont des devis et des
 *      factures (ligne 🧪 au-dessus), JAMAIS des sauvegardes.
 *   ✅ MarketSeek ..................... étude réelle de bout en bout (06/09)
 *   ✅ Growth Engine ................. séquences construites le 06/09 ; vendu sur
 *                                       décision du client, envoi réel non éprouvé
 *                                       en recette (aucune boîte raccordée)
 *
 * Tous figurent ci-dessous. La liste « en préparation » est vide depuis le
 * 6 septembre 2026 ; elle reste pour le prochain module.
 *
 * ⚠️  N'ajouter un module aux LOGICIELS qu'une fois vérifié qu'il fonctionne de
 *     bout en bout pour un client qui vient de payer.
 *
 * ⚠️  Chaque libellé d'écran est RECOPIÉ des registres (`config/crm.ts`,
 *     `config/erp.ts`, `config/rh.ts`, `config/gantt.ts`, `config/sessions.ts`)
 *     et des actions d'Autopilot. Rien n'est reformulé au goût du jour : ce
 *     que le prospect lit ici est exactement ce qu'il trouvera à l'écran.
 */

export interface Logiciel {
  /** Ancre de la section, et clé de l'extrait affiché à côté. */
  id: string;
  nom: string;
  accroche: string;
  detail: string;
  points: string[];
  /** Forfait à partir duquel le logiciel est ouvert. */
  forfait: PlanId;
}

/**
 * Quand le contenu de la vitrine a changé pour la dernière fois.
 *
 * ── À quoi elle sert, et pourquoi elle est écrite à la main ─────────────────
 *
 * Le plan du site la donne aux moteurs comme `lastmod`. Jusqu'au 16/10/2026,
 * TOUTES les pages y portaient la même date figée (« 2026-09-07 »), y compris
 * après six semaines de modifications : un moteur en déduit que rien ne bouge
 * et espace ses passages. Les pages légales, elles, ont déjà une vraie date
 * (`DERNIERE_MISE_A_JOUR`, tenue par un test) — la vitrine n'en avait aucune.
 *
 * ⚠️  Celle-ci ne peut pas se deviner : la date du build dirait « tout a changé »
 *     à chaque livraison, même celles qui ne touchent pas une ligne de la page,
 *     et un `lastmod` que le moteur juge faux est simplement ignoré. À avancer
 *     quand le CONTENU de la vitrine change — pas à chaque déploiement.
 */
export const MISE_A_JOUR_VITRINE = "2026-11-25";

export const LOGICIELS: Logiciel[] = [
  {
    id: "crm",
    nom: "CRM",
    accroche: "De la piste à l'affaire signée, sur un seul tableau",
    detail:
      "Les pistes entrent, se qualifient, deviennent des affaires. Chaque affaire avance sur un tableau à sept colonnes — de la qualification à la signature — et se glisse d'une colonne à l'autre. Entreprises, interlocuteurs et produits vivent sur la même base que vos devis et vos factures.",
    points: [
      "Affaires en tableau : Qualification, Démonstration, Proposition, Négociation, Prête à conclure, Gagnée, Perdue",
      "Pistes en six états, de « Nouvelle » à « Qualifiée », avec leur origine et leur secteur",
      "Relances à échéance, notes et journal d'appels rattachés au dossier",
      "Un assistant qui ouvre le bon écran et prépare la saisie d'une piste",
    ],
    forfait: "essentiel",
  },
  {
    id: "erp",
    nom: "ERP",
    accroche: "Vendre, acheter, stocker, fabriquer, tenir les comptes",
    detail:
      "Vingt et un écrans en trois pôles. Un devis accepté devient une facture sans rien retaper, la facture électronique obligatoire part et arrive par une plateforme agréée, la TVA française est préinstallée, l'export comptable est au format exigé par l'administration, et les articles, les stocks, les achats et la production partagent la même base.",
    points: [
      "TVA française préconfigurée : 20, 10, 5,5 et 2,1 %, plus le régime « Exonéré »",
      "Remises par ligne, totaux calculés, devis converti en facture d'un clic",
      "Facture électronique : envoi d'un clic par une plateforme agréée, étapes suivies sur la fiche, factures des fournisseurs reçues en brouillon d'achat",
      "Devis et factures envoyés par e-mail depuis votre propre adresse, PDF joint",
      "Export FEC conforme à l'article A.47 A-1 du livre des procédures fiscales",
      "Nomenclatures, ordres de fabrication et fiches de travail pour ceux qui fabriquent",
    ],
    forfait: "starter",
  },
  {
    id: "rh",
    nom: "Ressources humaines",
    accroche: "Vos salariés, leurs absences, leurs présences",
    detail:
      "Les fiches du personnel, l'organisation en services et postes, les demandes de congé et leurs soldes, les présences alimentées par la borne de pointage, les notes de frais. Reliés au reste de la gestion plutôt que dispersés dans des tableurs.",
    points: [
      "Fiches salariés : poste, service, date d'entrée, statut",
      "Congés, soldes de congés, jours fériés et présences",
      "Notes de frais par nature, avec leur montant",
      "Présences remplies chaque nuit depuis la borne de pointage",
    ],
    forfait: "starter",
  },
  {
    id: "projets",
    nom: "Projets & planning",
    accroche: "Qui fait quoi, et pour quand",
    detail:
      "Des projets, des tâches avec leurs jalons et leur hiérarchie, des feuilles de temps par activité. Le diagramme se lit en chronologie ou en calendrier, projet par projet, week-ends ombrés — et les retards se voient avant qu'il soit trop tard.",
    points: [
      "Projets, tâches, jalons, priorités, tâches parentes",
      "Diagramme en deux vues : chronologie et calendrier, avec filtre par projet",
      "Feuilles de temps par salarié et par type d'activité",
    ],
    forfait: "starter",
  },
  {
    id: "mail",
    nom: "NØDE Mail",
    accroche: "Vos boîtes professionnelles, rattachées à vos dossiers",
    detail:
      "Raccordez les adresses de votre entreprise — Gmail ou Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak, Hostinger, ou vos propres serveurs. Les messages arrivent ici, les devis et factures en partent, et chaque échange reste attaché au document qu'il concerne.",
    points: [
      "Réception, messages suivis, envoyés, corbeille, indésirables",
      "Pièces jointes dans les deux sens, signature par boîte",
      "Le dirigeant décide quelle boîte partagée est lue par qui",
      "Un assistant qui lit, résume et rédige un brouillon — il n'envoie jamais rien",
    ],
    forfait: "starter",
  },
  {
    id: "conversation",
    nom: "Conversation IA",
    // ⚠️  Corrigé le 16/10/2026 : la conversation ne lit PAS les documents de
    //     l'entreprise (aucun outil, aucun dépôt — note « Conversation IA »). Ce
    //     sont les assistants de chaque logiciel qui lisent les données du
    //     client. Depuis le 19/10/2026, elle lit les fichiers joints à une
    //     question (`lib/orchestrator/pieces-jointes.ts`) : à annoncer ici le
    //     jour où c'est en production, pas avant.
    accroche: "Un assistant en français pour écrire et réfléchir — le web seulement quand vous le demandez",
    detail:
      "Posez vos questions en français à un modèle de Mistral AI, traité dans l'Union européenne. Le web ne s'en mêle que si vous l'activez. Les données personnelles sont masquées avant l'envoi, et une conversation s'efface trente jours après son dernier message, sauf si vous l'épinglez.",
    points: [
      "Niveau « Automatique », « Rapide » ou « Approfondi », effort maximal en Pro Business",
      "Recherche web sur demande",
      "Dictée, conversations épinglées, effacement à trente jours",
    ],
    forfait: "essentiel",
  },
  {
    id: "sessions",
    nom: "Sessions IA",
    accroche: "La réunion finit avec un compte rendu qu'on peut vérifier",
    detail:
      "Enregistrez depuis le navigateur, une fois les participants prévenus. Chaque décision, chaque action reçoit la phrase exacte qui l'a fondée, retrouvée dans la transcription — pas une reformulation. Un entretien, un audit ont chacun leur grille, et une action devient une tâche du projet d'un clic.",
    points: [
      "Réunions : décisions actées, actions à mener, sociétés et interlocuteurs évoqués",
      "Entretiens : objectifs et engagements. Audits : constats, non-conformités cotées, plan d'action",
      "Consentement des participants exigé avant tout enregistrement",
      "Privé ou partagé, réglé par le dirigeant ; journal d'accès ; export PDF",
    ],
    forfait: "starter",
  },
  {
    id: "autopilot",
    nom: "NØDE Autopilot",
    accroche: "Les relances et le point du lundi, faits avant que vous n'arriviez",
    detail:
      "Une alerte sur les factures en retard, calculée sur vos vraies factures ; un point d'équipe le vendredi ; un travail de l'atelier rejoué chaque matin. Vous lisez le message avant de le programmer, il part d'une boîte de votre entreprise, et il s'exécute avec vos droits — jamais un de plus.",
    points: [
      "Alerte sur les factures en retard, calculée sur vos vraies factures — rien à signaler, pas de message",
      "Résumé envoyé aux personnes de votre choix, à l'heure que vous fixez",
      "Un travail de l'atelier rejoué chaque semaine, résultat par e-mail",
      "Aperçu du message, choix de la boîte d'envoi, modification à tout moment",
    ],
    forfait: "pro_business",
  },
  {
    id: "marketseek",
    nom: "NØDE MarketSeek",
    accroche: "Une étude de marché avec ses sources, prête dans l'heure",
    detail:
      "Décrivez un produit, une zone, la décision à prendre. L'étude parcourt le web, lit les pages, rédige six sections et une synthèse ; chaque chiffre porte la page d'où il vient, et ce qui n'a pas été trouvé est dit tel quel. Elle continue si vous fermez l'onglet, et confronte ses conclusions à ce que disent vos propres ventes.",
    points: [
      "Six sections : le marché, les clients, la concurrence, prix et modèles économiques, canaux et distribution, réglementation et contraintes",
      "Chaque chiffre porte sa source [n], vérifiée contre les pages réellement consultées",
      "Synthèse, forces et faiblesses, recommandations classées — et votre position d'après vos données ERP et CRM",
      `${COUT_ETUDE} crédits l'étude, connus avant de cliquer et remboursés si elle échoue ; export en PDF`,
    ],
    forfait: "pro_business",
  },
  {
    id: "growth",
    nom: "NØDE Growth Engine",
    accroche: "Relancer les devis sans réponse, depuis votre boîte, sans jamais insister",
    detail:
      "L'audience vient de vos dossiers — pistes, affaires immobiles, devis sans réponse, clients sans commande. Un à quatre messages espacés de quelques jours, envoyés de votre messagerie aux heures ouvrées. La première réponse, un devis accepté ou un « ne plus recevoir » sortent le destinataire de la séquence. Jamais une adresse achetée.",
    points: [
      "Quatre audiences lues dans votre CRM et votre ERP, avec vos droits — chacun n'entre qu'une fois",
      "Messages écrits par vous ou proposés par l'IA, champs de fusion, relus avant activation, testables sur votre adresse",
      "Arrêt à la réponse, au devis accepté, à l'affaire qui bouge ; lien « ne plus recevoir » dans chaque message",
      `Envoi depuis votre boîte, avec sa signature, ${COUT_MESSAGE} crédit par message ; mise en pause expliquée plutôt qu'échec muet`,
    ],
    forfait: "pro_business",
  },
  {
    id: "discussions",
    nom: "NØDE Discussions",
    accroche: "Discuter entre collègues, projet par projet",
    detail:
      "Ouvrez une discussion, donnez-lui un nom, rattachez-la à un projet et choisissez qui en fait partie. Les messages arrivent en direct. Une discussion à quelques personnes reste invisible aux autres salariés.",
    points: [
      "Un nom, un projet, les personnes choisies",
      "Les messages en direct, sur ordinateur comme sur téléphone",
      "Chacun peut ouvrir la discussion de son chantier",
      "Le Dirigeant voit toutes les discussions de l'entreprise",
    ],
    forfait: "starter",
  },
  {
    id: "pointage",
    nom: "Pointage & atelier",
    accroche: "Une borne à l'entrée, sans clavier ni session",
    detail:
      "Un écran tactile mural, un code de deux à six chiffres par personne. L'opérateur pointe sa présence, ou sa production — le numéro de l'affaire, puis les pièces bonnes et rebutées — ou lance le compteur d'une machine qui tourne seule. Les présences arrivent dans les RH chaque nuit, les temps dans les feuilles de temps du projet.",
    points: [
      "Présence : arrivée et départ, convertis chaque nuit en journée de présence",
      "Production : code, numéro d'affaire, pièces bonnes et rebutées à la fin",
      "Temps masqué : un début, une fin, compté sur l'affaire et non sur la personne",
      "La borne ne sait que pointer : aucun écran, aucune lecture depuis ce poste",
    ],
    forfait: "starter",
  },
];

/** Le forfait dit en français, pour les cartes de logiciels. */
export function forfaitMinimal(id: PlanId): string {
  // « le » devant le Freemium, qu'on ne vend plus mais qu'un espace d'avant
  // le 16/10/2026 peut encore porter.
  return id === "freemium" ? "Dès le Freemium" : `Dès ${PLANS[id].labelFr}`;
}

/**
 * Le même, au milieu d'une phrase : « dès Starter ».
 *
 * ⚠️  Pas de `toLowerCase()` sur le tout : le nom d'un forfait est un nom propre,
 *     et la page a affiché « dès starter » le temps d'une relecture.
 */
export function forfaitEnPhrase(id: PlanId): string {
  const t = forfaitMinimal(id);
  return t.charAt(0).toLowerCase() + t.slice(1);
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce qui se lit PAR logiciel — pour la page d'accueil et les pages dédiées
// ═══════════════════════════════════════════════════════════════════════════

/** Les identifiants de la vitrine qui diffèrent de ceux du catalogue. */
const APP_PAR_LOGICIEL: Record<string, string> = { projets: "gantt" };

/** L'identifiant de catalogue (et de formation) d'un logiciel de la vitrine. */
export function appDe(idLogiciel: string): string {
  return APP_PAR_LOGICIEL[idLogiciel] ?? idLogiciel;
}

/** Le nom court, pour le noyau, la bande défilante et les tuiles du bureau. */
export const NOMS_COURTS: Record<string, string> = {
  crm: "CRM",
  erp: "ERP",
  rh: "RH",
  projets: "Projets",
  mail: "NØDE Mail",
  conversation: "Conversation",
  sessions: "Sessions IA",
  autopilot: "Autopilot",
  marketseek: "MarketSeek",
  growth: "Growth Engine",
  pointage: "Pointage",
  discussions: "Discussions",
};

export function logicielParId(id: string): Logiciel | undefined {
  return LOGICIELS.find((l) => l.id === id);
}

/**
 * Les écrans d'un logiciel, relevés dans `DETAILS`.
 *
 * Quatre modules y ont leur propre entrée ; les trois de l'intelligence
 * partagent la rubrique « Intelligence & automatisation », pôle par pôle. Les
 * autres n'ont pas de liste d'écrans : leurs `points` les décrivent.
 */
export function ecransDe(id: string): Pole[] {
  const parModule: Record<string, string> = {
    crm: "CRM",
    erp: "ERP",
    rh: "Ressources humaines",
    projets: "Projets & planning",
  };
  const parPole: Record<string, string> = {
    sessions: "Sessions IA",
    autopilot: "Autopilot",
    conversation: "Assistants",
  };
  if (parModule[id]) return DETAILS.find((d) => d.module === parModule[id])?.poles ?? [];
  if (parPole[id]) {
    const ia = DETAILS.find((d) => d.module === "Intelligence & automatisation");
    const pole = ia?.poles.find((p) => p.titre === parPole[id]);
    return pole ? [pole] : [];
  }
  return [];
}

/** Les métiers qui citent ce logiciel. */
export function secteursDe(id: string): Secteur[] {
  return SECTEURS.filter((s) => s.logiciels.includes(id));
}

/**
 * Ce qu'un logiciel consomme en crédits — les lignes de `COUTS_CREDITS` qui le
 * concernent. Sans entrée ici, un logiciel consomme l'appel à son assistant ;
 * une liste vide dit qu'il ne consomme rien (la borne de pointage).
 */
const MOTS_COUTS: Record<string, string[]> = {
  conversation: ["conversation"],
  sessions: ["réunion", "séance"],
  autopilot: ["autopilot", "atelier"],
  marketseek: ["étude de marché"],
  growth: ["growth engine", "séquence"],
  pointage: [],
  // Aucun message n'est envoyé à un modèle.
  discussions: [],
};

export function coutsDe(id: string): CoutCredit[] {
  const mots = MOTS_COUTS[id] ?? ["assistant d'un logiciel"];
  return COUTS_CREDITS.filter((c) => mots.some((m) => c.usage.toLowerCase().includes(m)));
}

/** La formation intégrée qui apprend ce logiciel, par convention `logiciel-<app>`. */
export function coursDe(id: string): Course | null {
  return PARCOURS_LOGICIELS.find((c) => c.id === `logiciel-${appDe(id)}`) ?? null;
}

/**
 * La description d'une page, coupée proprement.
 *
 * Les moteurs affichent environ cent soixante caractères ; au-delà, ils
 * coupent eux-mêmes, au milieu d'un mot.
 */
export function descriptionCourte(l: Logiciel, max = 160): string {
  const texte = `${l.accroche}. ${l.detail}`;
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max - 1);
  return `${coupe.slice(0, coupe.lastIndexOf(" "))}…`;
}

/**
 * Annoncés, jamais vendus comme disponibles.
 *
 * Miroir des modules en `coming_soon` dans `apps.config`. Les deux listes
 * doivent rester cohérentes — la vitrine ne doit jamais promettre ce que le
 * catalogue verrouille, ni l'inverse. Vide depuis le 6 septembre 2026
 * (MarketSeek puis Growth Engine en sont sortis) ; la page masque alors le
 * bloc « En préparation ».
 */
export const A_VENIR: string[] = [
  // ⚠️  Pas des modules du catalogue, mais des connecteurs qui n'existent pas
  //     encore (voir la note au-dessus de `SOCLE`). Google Agenda existe DANS UN
  //     SENS, par abonnement : c'est l'autre sens qui est ici, et il attend une
  //     validation de l'application par Google.
  "Votre agenda tenu à jour par votre compte Google ou Microsoft 365, vos contacts Google ou Outlook ajoutés à vos pistes, vos devis et vos factures rangés dans Google Drive ou OneDrive",
  "Messagerie Microsoft 365",
];

/**
 * Les trois piliers — ce qui distingue réellement le produit.
 *
 * Le brief de la vitrine (`docs/brief-vitrine.md`) les nomme : ce sont eux qui
 * portent l'accroche, et non « tout dans un seul outil », qui est mot pour mot
 * le positionnement de trois concurrents. Chacun est vérifiable dans le code.
 */
export interface Pilier {
  titre: string;
  texte: string;
  /** Où le lecteur peut le CONSTATER sur la page. */
  ancre: string;
}

export const PILIERS: Pilier[] = [
  {
    titre: "Une IA qui lit vos dossiers, pas le web",
    texte:
      "« Quelles factures sont en retard ? » se répond depuis vos factures. Chaque assistant part de l'écran où vous êtes, lit vos devis, vos congés, vos tâches, vos messages — avec les droits de la personne qui l'interroge, jamais davantage.",
    ancre: "#ia",
  },
  {
    titre: "Installé chez vous, pas dans le cloud",
    texte:
      "NØDE OS s'installe sur un serveur ou un ordinateur de votre entreprise, et vos équipes l'ouvrent depuis leurs postes. Pas d'abonnement en ligne ni d'inscription : une démonstration, un devis, puis nous l'installons et le réglons avec vous.",
    ancre: "#installation",
  },
  {
    titre: "Vos données chez vous, et vous en restez maîtres",
    texte:
      "La base de données vit sur votre matériel, dans vos locaux. L'accès se règle écran par écran. Export FEC pour votre comptable, et un logiciel libre sous la gestion : vos données ne dépendent pas de nous.",
    ancre: "#preuves",
  },
];

/**
 * Les métiers — ce que chaque secteur y trouve, avec les écrans qui existent.
 *
 * ⚠️  Chaque exemple est relevé dans `DETAILS` ou dans les `points` des
 *     logiciels ci-dessus : ce sont des écrans et des fonctions réels, décrits
 *     du point de vue d'un métier. Aucun n'annonce une fonction propre à un
 *     secteur — il n'en existe pas. Un chantier se suit comme un projet, parce
 *     que c'en est un ; le mot « chantier » est celui du client, l'écran est
 *     « Projets ». Le test `tests/vitrine.test.mts` vérifie que les
 *     identifiants de logiciels cités existent.
 */
export interface Secteur {
  id: string;
  titre: string;
  /** Ce que ce secteur fait avec le logiciel, en une phrase. */
  pour: string;
  /** Identifiants de `LOGICIELS`, dans l'ordre d'importance pour ce métier. */
  logiciels: string[];
  /** Quatre usages concrets, avec les mots des écrans. */
  exemples: string[];
}

export const SECTEURS: Secteur[] = [
  {
    id: "industrie",
    titre: "Industrie & ateliers",
    pour: "Fabriquer, pointer la production, tenir le stock des composants.",
    logiciels: ["erp", "pointage", "projets", "rh"],
    exemples: [
      "Nomenclatures, ordres de fabrication et fiches de travail",
      "Borne à l'entrée : présence, production avec pièces bonnes et rebutées, temps masqué d'une machine",
      "Mouvements de stock, réceptions fournisseurs, entrepôts",
      "Le temps pointé sur une affaire arrive dans la feuille de temps du projet",
    ],
  },
  {
    id: "negoce",
    titre: "Négoce & distribution",
    pour: "Acheter, stocker, livrer, facturer — et relancer qui ne commande plus.",
    logiciels: ["erp", "crm", "growth", "mail"],
    exemples: [
      "Articles, entrepôts — y compris véhicules et dépôts —, bons de livraison",
      "Factures d'achat, réceptions et règlements fournisseurs",
      "Devis converti en facture d'un clic, TVA française préinstallée",
      "Une séquence de relance vers les clients sans commande, depuis votre boîte",
    ],
  },
  {
    id: "batiment",
    titre: "Bâtiment & artisans",
    pour: "Chiffrer vite, suivre chaque chantier, savoir qui était où.",
    logiciels: ["erp", "projets", "pointage", "mail", "discussions"],
    exemples: [
      "Devis avec remises par ligne, aux taux de 20, 10 et 5,5 %",
      "Chaque chantier suivi comme un projet : tâches, jalons, avancement",
      "Présences pointées à la borne, notes de frais des équipes",
      "Devis et factures envoyés en PDF depuis votre propre adresse",
    ],
  },
  {
    id: "services",
    titre: "Conseil, services & agences",
    pour: "Vendre du temps, le suivre, et garder la trace de ce qui a été décidé.",
    logiciels: ["crm", "projets", "sessions", "marketseek"],
    exemples: [
      "Affaires par étape, relances à échéance, notes rattachées au dossier",
      "Feuilles de temps par salarié et par type d'activité",
      "Réunions transcrites : décisions actées avec la citation exacte, actions devenues tâches",
      "Une étude de marché documentée avant de se lancer sur une offre",
    ],
  },
  {
    id: "vente",
    titre: "Équipes commerciales B2B",
    pour: "Faire avancer les affaires, sans laisser un devis sans réponse.",
    logiciels: ["crm", "growth", "autopilot", "conversation"],
    exemples: [
      "Pistes en six états, tableau des affaires à sept colonnes",
      "Séquences de relance des devis sans réponse, arrêt dès qu'on vous répond",
      "Alerte sur les factures en retard chaque lundi, calculée sur vos vraies factures",
      "Un assistant qui ouvre le bon écran et prépare la saisie d'une piste",
    ],
  },
  {
    id: "qualite",
    titre: "Audit, qualité & organismes",
    pour: "Constater, tracer, prouver — et gérer une équipe et ses absences.",
    logiciels: ["sessions", "rh", "crm", "erp"],
    exemples: [
      "Audits transcrits : constats, non-conformités cotées, plan d'action",
      "Entretiens : objectifs et engagements, citations vérifiées dans la transcription",
      "Journal d'accès et export PDF de chaque séance",
      "Congés, soldes, jours fériés et présences des équipes",
    ],
  },
];

/**
 * Ce qui sert à tous les logiciels — le socle.
 *
 * Les formations sont comptées, pas décrites : leur nombre est lu dans le
 * catalogue (`config/courses`) par la page, pour qu'il ne dérive jamais.
 */
export interface Socle {
  titre: string;
  texte: string;
}

export const SOCLE: Socle[] = [
  {
    titre: "Reprise de vos données",
    texte:
      "Déposez un export Excel, CSV, PDF ou SQL de vos clients, articles ou salariés : l'assistant propose les fiches, vous validez.",
  },
  {
    titre: "Accès écran par écran",
    texte:
      "Le dirigeant coche, pour chaque personne, les écrans qu'elle peut ouvrir — et voit qui consomme les crédits d'intelligence artificielle.",
  },
  {
    titre: "Support de l'éditeur",
    texte:
      "Un ticket depuis vos réglages — problème, question, suggestion, facturation — qui arrive directement chez l'éditeur. C'est lui qui répond.",
  },
  // ⚠️  « Connecteurs Google : Agenda, Contacts, Drive » a été RETIRÉ d'ici le
  //     08/09/2026. Le raccordement OAuth fonctionne, mais la synchronisation
  //     ne peut pas suivre : Frappe rafraîchit le jeton avec les identifiants de
  //     son `Google Settings`, vides sur tous les sites — et de toute façon
  //     différents de ceux qui ont émis le jeton. Mesuré : les trois cartes sont
  //     « bloquées » sur les quatre sites. On ne vend pas ce qui ne tourne pas ;
  //     ils sont dans `A_VENIR`, sans date.
  //
  // ⚠️  « Notifications Slack, sauvegardes sur Dropbox » a été RETIRÉ d'ici le
  //     06/10/2026, pour la même raison, constatée un mois trop tard : Slack
  //     enregistrait une adresse vers laquelle rien n'écrivait, Dropbox des
  //     clés sans l'autorisation qui va avec. Ce qui suit décrit les
  //     connecteurs refaits ce jour-là (`config/connecteurs.ts`).
  {
    titre: "Vos outils, sans mot de passe confié",
    texte:
      "Connexion par compte Google ou Microsoft. Messagerie raccordée chez Gmail et Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak ou tout serveur IMAP et SMTP. Vos échéances dans Google Agenda, Outlook ou le Calendrier d'Apple ; un message dans Slack, Discord ou Google Chat quand une affaire est gagnée ; Zapier, Make ou n8n pour le reste.",
  },
];

/**
 * Le problème, dit avec les mots du dirigeant.
 *
 * Personne n'achète une fonction : on achète la fin d'un agacement. Nommer
 * précisément l'agacement fait plus pour la conviction que trois arguments.
 */
export interface Friction {
  situation: string;
  consequence: string;
}

export const FRICTIONS: Friction[] = [
  {
    situation: "Le client est saisi dans le CRM, puis dans le logiciel de devis, puis dans la compta.",
    consequence:
      "Trois fiches pour une seule entreprise, et trois occasions de se tromper d'adresse sur une facture.",
  },
  {
    situation: "Le devis part par e-mail depuis une boîte personnelle.",
    consequence:
      "Personne d'autre ne sait qu'il a été envoyé, ni à quel prix, ni s'il a été relancé.",
  },
  {
    situation: "La réunion du lundi finit sans compte rendu, ou avec un compte rendu que personne ne relit.",
    consequence:
      "Les décisions se perdent, et trois semaines plus tard on ne sait plus qui s'était engagé à quoi.",
  },
  {
    situation: "Les congés se posent dans un tableur, les heures d'atelier sur un cahier.",
    consequence:
      "En fin de mois, quelqu'un recopie tout à la main — et découvre les conflits de planning trop tard.",
  },
  {
    situation: "Depuis septembre 2026, vos fournisseurs vous facturent sous forme électronique — et ce sera bientôt votre tour d'émettre.",
    consequence:
      "Un abonnement de plus à prendre, un portail de plus à surveiller, et des factures à recopier à la main dans vos achats.",
  },
  {
    situation: "Le comptable réclame l'export réglementaire.",
    consequence:
      "Il faut ressortir douze mois de documents, dans un format qu'aucun des outils ne produit.",
  },
];

/**
 * Ce que le Dirigeant décide, et que ses salariés n'ont pas à subir.
 *
 * Différenciateur réel, vérifiable dans le produit, et absent de la plupart des
 * concurrents : l'accès se règle ÉCRAN PAR ÉCRAN, pas par un rôle global.
 */
export interface Controle {
  titre: string;
  texte: string;
}

export const CONTROLES: Controle[] = [
  {
    titre: "Écran par écran",
    texte:
      "Vous choisissez, pour chaque personne, les écrans auxquels elle accède. Un commercial n'a pas à voir les notes de frais, un apprenti n'a pas à voir la marge.",
  },
  {
    titre: "Les conversations, privées ou partagées",
    texte:
      "Chacun ne voit que ses propres échanges avec les assistants ; vous, Dirigeant, voyez aussi ceux de votre équipe, un partage que nous coupons sur simple demande. Et pour les séances enregistrées, vous fixez la règle par type — réunion, entretien, audit.",
  },
  {
    titre: "Qui consomme les crédits",
    texte:
      "La consommation d'intelligence artificielle est visible par personne. Aucune surprise en fin de mois, et rien à couper dans l'urgence.",
  },
  {
    titre: "Quelle boîte est lue par qui",
    texte:
      "Les boîtes partagées de l'entreprise sont ouvertes à qui vous désignez. Les boîtes personnelles restent personnelles : le dirigeant ne les lit pas.",
  },
];

/**
 * Le détail de ce que contient chaque module, écran par écran.
 *
 * ── Pourquoi cette section existe, et ce qu'elle coûtait de ne pas l'avoir ──
 *
 * La page annonçait « devis, factures et comptabilité » pour un ERP qui compte
 * SEIZE écrans, dont toute une logistique et toute une production. Un dirigeant
 * qui fabrique quelque chose repartait sans savoir que les nomenclatures et les
 * ordres de fabrication existent. On perdait le client faute de le lui dire.
 *
 * ⚠️  `bulletins-paie` existe dans le registre RH et n'apparaît PAS ici. Le
 *     module porte un avertissement réglementaire non refermable ; l'annoncer
 *     reviendrait à vendre ce que le produit déconseille d'utiliser.
 */
export interface Pole {
  titre: string;
  ecrans: Array<{ nom: string; texte: string }>;
}

export interface DetailModule {
  module: string;
  chapeau: string;
  poles: Pole[];
}

export const DETAILS: DetailModule[] = [
  {
    module: "CRM",
    chapeau: "Huit écrans, du premier contact au produit vendu.",
    poles: [
      {
        titre: "Prospection",
        ecrans: [
          { nom: "Pistes", texte: "Les contacts pas encore qualifiés : ce qui entre, avant d'en faire une affaire. Liste ou tableau." },
          { nom: "Affaires", texte: "Une vente suivie du premier rendez-vous à la signature, avec son montant attendu et son échéance. Le tableau est la raison d'être de cet écran." },
        ],
      },
      {
        titre: "Carnet d'adresses",
        ecrans: [
          { nom: "Entreprises", texte: "Raison sociale, secteur, taille, chiffre d'affaires." },
          { nom: "Interlocuteurs", texte: "Les personnes que vous appelez chez vos prospects. Ce carnet est partagé avec vos devis et vos factures." },
        ],
      },
      {
        titre: "Suivi & catalogue",
        ecrans: [
          { nom: "Relances", texte: "Les tâches commerciales à échéance : en réserve, à faire, en cours, fait." },
          { nom: "Notes", texte: "Comptes rendus libres attachés à une affaire." },
          { nom: "Journal d'appels", texte: "L'historique téléphonique, en lecture." },
          { nom: "Produits", texte: "Ce qui se vend, avec son prix de référence." },
        ],
      },
    ],
  },
  {
    module: "ERP",
    chapeau:
      "Vingt et un écrans, trois métiers. Vous n'ouvrez que ceux dont vous avez besoin — mais ils sont là le jour où vous en avez besoin.",
    poles: [
      {
        titre: "Comptabilité & finance",
        ecrans: [
          { nom: "Devis", texte: "Vos propositions commerciales, leur validité et leur suite donnée." },
          { nom: "Commandes", texte: "Ce que vos clients ont commandé : à livrer, puis à facturer." },
          { nom: "Factures de vente", texte: "Vos factures clients, leur état d'encaissement et leurs échéances." },
          { nom: "Factures d'achat", texte: "Les factures de vos fournisseurs et ce qu'il vous reste à régler." },
          { nom: "Commandes fournisseur", texte: "Ce que vous avez commandé à vos fournisseurs : à recevoir, puis à régler." },
          { nom: "Paiements", texte: "Encaissements clients et règlements fournisseurs." },
          { nom: "Écritures comptables", texte: "Les écritures saisies à la main, hors factures et paiements." },
          { nom: "Plan comptable", texte: "L'arborescence de vos comptes généraux." },
          // ⚠️  Deux écrans dans le registre, pas un : les fusionner ici faisait
          //     compter un écran de moins que ce que la page annonce.
          { nom: "Clients", texte: "Les tiers que vous facturez." },
          { nom: "Fournisseurs", texte: "Ceux dont vous recevez des factures." },
        ],
      },
      {
        titre: "Logistique & stock",
        ecrans: [
          { nom: "Articles", texte: "Ce que vous vendez, achetez ou stockez." },
          { nom: "Mouvements de stock", texte: "Entrées, sorties et transferts entre entrepôts." },
          { nom: "Bons de livraison", texte: "Ce qui est parti chez vos clients, et ce qui reste à facturer." },
          { nom: "Réceptions", texte: "Ce que vous avez reçu de vos fournisseurs." },
          { nom: "Entrepôts", texte: "Les lieux où vous stockez, y compris les véhicules et dépôts." },
        ],
      },
      {
        titre: "Production",
        ecrans: [
          { nom: "Postes de travail", texte: "Vos machines et vos postes, et ce que coûte une heure sur chacun." },
          { nom: "Opérations", texte: "Les gestes de votre atelier : tournage, fraisage, contrôle…" },
          { nom: "Gammes", texte: "La suite des opérations qui font une pièce, avec le temps de chacune." },
          { nom: "Nomenclatures", texte: "La composition de ce que vous fabriquez." },
          { nom: "Ordres de fabrication", texte: "Ce qui est lancé en production, et où ça en est." },
          { nom: "Fiches de travail", texte: "Le détail des opérations d'un ordre de fabrication." },
        ],
      },
    ],
  },
  {
    module: "Ressources humaines",
    chapeau:
      "Le personnel, le temps et les frais. Sans la paie, que nous ne prétendons pas savoir faire.",
    poles: [
      {
        titre: "Personnel",
        ecrans: [
          { nom: "Salariés", texte: "Nom, poste, service, date d'entrée, statut." },
          { nom: "Services & postes", texte: "L'organisation de l'entreprise, telle que vous la décrivez." },
        ],
      },
      {
        titre: "Temps & absences",
        ecrans: [
          { nom: "Congés", texte: "Les demandes, leur motif et leur validation." },
          { nom: "Soldes de congés", texte: "Les droits acquis par chaque salarié." },
          { nom: "Présences", texte: "Qui était là, et quand — rempli chaque nuit depuis la borne de pointage." },
          { nom: "Jours fériés", texte: "Le calendrier qui s'applique à votre entreprise." },
        ],
      },
      {
        titre: "Frais",
        ecrans: [
          { nom: "Notes de frais", texte: "Les dépenses avancées par vos salariés, et leur remboursement." },
        ],
      },
    ],
  },
  {
    module: "Projets & planning",
    chapeau: "Quatre écrans et un diagramme.",
    poles: [
      {
        titre: "Planning",
        ecrans: [
          { nom: "Projets", texte: "Avancement, état, priorité, dates de début et de fin." },
          { nom: "Tâches", texte: "Hiérarchie parent-enfant, jalons, priorités, états." },
        ],
      },
      {
        titre: "Suivi du temps",
        ecrans: [
          { nom: "Feuilles de temps", texte: "Le temps passé par salarié et par activité — y compris celui pointé à la borne." },
          { nom: "Types d'activité", texte: "La nomenclature du temps passé." },
        ],
      },
    ],
  },
  {
    module: "Intelligence & automatisation",
    chapeau: "Ce qui lit, transcrit, propose et s'exécute à heure fixe.",
    poles: [
      {
        titre: "Sessions IA",
        ecrans: [
          { nom: "Réunions", texte: "Décisions actées, actions à mener, sociétés et interlocuteurs évoqués." },
          { nom: "Entretiens", texte: "Objectifs et engagements pris." },
          { nom: "Audits", texte: "Constats, non-conformités avec leur gravité, plan d'action." },
        ],
      },
      {
        titre: "Autopilot",
        ecrans: [
          { nom: "Alerter sur les factures en retard", texte: "Vérifie les factures dont l'échéance est dépassée et qui restent à payer. N'envoie rien quand il n'y a rien." },
          { nom: "Envoyer un résumé par e-mail", texte: "Un message aux personnes de votre choix, à l'heure que vous fixez." },
          { nom: "Refaire un travail de l'atelier", texte: "Rejoue une consigne — « fais le point sur les impayés » — et vous envoie le résultat." },
        ],
      },
      {
        titre: "Assistants",
        ecrans: [
          { nom: "Conversation IA", texte: "Un assistant généraliste, la recherche web sur demande, trois niveaux d'effort." },
          { nom: "L'atelier", texte: "Un assistant qui agit : lit des champs, cherche des documents, rédige un e-mail. Le réversible part seul, le sensible attend votre clic." },
          { nom: "Un agent par logiciel", texte: "CRM, ERP, RH, Projets, Messagerie, Sessions — chacun avec vos droits, jamais plus." },
        ],
      },
    ],
  },
];

/**
 * Ce que l'intelligence artificielle sait faire.
 *
 * ⚠️  Tout ce qui suit est relevé dans le code. En particulier, ce que
 *     l'assistant NE FAIT PAS est dit aussi clairement que ce qu'il fait :
 *     dans le CRM, il oriente et prépare la saisie, il ne lit pas la base ;
 *     dans la gestion, les RH et les projets, il conduit à l'écran, il ne
 *     valide aucun document. Le laisser croire vaudrait une déception au
 *     premier essai.
 */
export interface CapaciteIA {
  titre: string;
  texte: string;
}

export const IA_CAPACITES: CapaciteIA[] = [
  {
    titre: "Un assistant dans chaque logiciel",
    texte:
      "Il part de l'écran où vous êtes. Dans la gestion, il interroge sept familles : factures de vente, factures d'achat, articles, mouvements de stock, bons de livraison, ordres de fabrication, paiements. Dans les RH : salariés, congés, soldes, présences, notes de frais. Dans les projets : tâches, jalons, feuilles de temps. Dans la messagerie : vos messages.",
  },
  {
    titre: "Des questions en français, pas des filtres",
    texte:
      "« Quelles factures sont en retard ? », « Qui est en congé la semaine prochaine ? », « Où en est le projet en cours ? », « Résume les échanges avec ce client ». Il connaît la date du jour — sans elle, « en retard » ne veut rien dire.",
  },
  {
    titre: "Il propose, vous confirmez",
    texte:
      "Il prépare une action — une piste, une tâche, un brouillon de réponse — et vous cliquez. Rien ne s'écrit, rien ne part sans votre geste. Dans la messagerie, il lit, résume et rédige ; il n'envoie jamais.",
  },
  {
    titre: "L'atelier : un assistant qui agit, dans une frontière nette",
    texte:
      "Il lit des champs, cherche des documents, compose un e-mail. Ce qui est réversible part seul ; ce qui ne l'est pas — un envoi, un document qui porte un montant — attend votre clic. Une conversation aboutie devient une habitude hebdomadaire d'un seul bouton.",
  },
  {
    titre: "À heure fixe, avec vos droits et depuis votre adresse",
    texte:
      "Une automatisation s'exécute avec les droits de la personne qui l'a créée, jamais plus, et écrit depuis une boîte de votre entreprise — jamais depuis la nôtre. Plusieurs boîtes ? Elle vous demande laquelle, elle ne devine pas. Le message est lisible avant d'être programmé.",
  },
  {
    titre: "Des comptes rendus avec la preuve dedans",
    texte:
      "Chaque décision d'une réunion porte la citation exacte et son auteur, retrouvés dans la transcription. Une citation introuvable est dite introuvable, une attribution corrigée est dite corrigée. Un compte rendu doit pouvoir être contrôlé six mois plus tard.",
  },
  {
    titre: "Déposez un fichier, il en fait des fiches",
    texte:
      "À l'installation, déposez un export de vos clients, de vos articles ou de vos salariés — Excel, CSV, PDF ou une sauvegarde SQL. Il vous propose les fiches à créer, vous relisez, vous validez. C'est la reprise de vos données sans ressaisie.",
  },
  {
    titre: "Une conversation séparée, avec recherche web",
    texte:
      "Pour tout ce qui ne concerne pas vos dossiers, un espace autonome, et un bouton « Web » qui commande réellement la recherche. Il n'a aucun accès à votre CRM ni à votre facturation — et c'est voulu.",
  },
];

/**
 * Les garanties.
 *
 * Elles valent autant que les fonctions, parce que ce sont elles qu'un
 * dirigeant se demande à voix basse avant de confier sa comptabilité à une IA.
 */
export const IA_GARANTIES: CapaciteIA[] = [
  {
    titre: "Vos données personnelles sont masquées avant l'envoi",
    texte:
      "Adresses e-mail, téléphones, IBAN et clés d'API sont remplacés par des jetons avant que la demande ne parte, puis restitués dans la réponse : vous lisez la vraie adresse, le fournisseur n'a vu qu'un jeton. En cas de doute, l'envoi est refusé plutôt que tenté. Les noms de personnes, eux, ne sont pas masqués — et l'audio d'une séance part tel quel, c'est pourquoi le consentement des participants est exigé.",
  },
  {
    titre: "Il travaille avec VOS droits, jamais avec un passe-partout",
    texte:
      "L'assistant utilise la session de la personne qui l'interroge ; une automatisation, la clé de la personne qui l'a créée. Un commercial ne peut pas lui faire lire ce qu'il n'a pas le droit de voir, et si le dirigeant lui a retiré un écran, l'assistant le lui dit au lieu de contourner. Sans clé, une automatisation refuse de s'exécuter plutôt que d'agir avec des droits qu'elle n'a pas.",
  },
  {
    titre: "Une réponse que vous n'avez pas eue n'est pas facturée",
    texte:
      "Y compris si vous fermez l'onglet en pleine réponse, et y compris une transcription qui échoue chez le fournisseur. Les demandes destructrices — « supprime tout », « efface la base » — sont interceptées avant même d'atteindre le modèle, sans consommer un crédit.",
  },
  {
    titre: "Un modèle français, et la mention obligatoire",
    texte:
      "Vos demandes sont traitées par Mistral AI, société française déclarée dans notre registre de sous-traitants, sur des serveurs de l'Union européenne. Chaque écran d'intelligence artificielle est nommé comme tel, et les réponses des agents métier portent un marqueur lisible par machine — ce que demande l'article 50 du règlement européen.",
  },
  {
    titre: "Il n'invente pas de chiffres",
    texte:
      "L'alerte sur les factures en retard n'est pas un modèle : c'est un calcul sur vos factures. Et les assistants ont pour consigne de ne jamais produire un tableau d'exemple ou une valeur plausible : s'ils n'ont pas la donnée, ils disent qu'ils ne l'ont pas.",
  },
  {
    titre: "Des garde-fous sur ce qui tourne sans vous",
    texte:
      "Une automatisation ne se répète jamais plus souvent que toutes les quinze minutes, porte un plafond de crédits par jour, se met en pause — pas en échec répété — quand le solde manque, et repart depuis maintenant après une pause, jamais avec un mois d'e-mails d'un coup.",
  },
];

export interface Preuve {
  titre: string;
  texte: string;
  /** Où le lecteur peut CONTRÔLER l'affirmation. Sans lien, ce n'est qu'une phrase. */
  lien?: { href: string; libelle: string };
}

export const PREUVES: Preuve[] = [
  {
    titre: "Hébergé en France",
    texte:
      "Serveurs situés en France, chez Hostinger. Vos données ne quittent pas l'Union européenne du fait de l'hébergement — c'est écrit dans nos mentions légales, pas seulement ici.",
    lien: { href: "/mentions-legales", libelle: "Voir l'hébergeur" },
  },
  {
    titre: "Qui accède à quoi",
    texte:
      "La liste nominative de nos prestataires est publique : leur rôle, les données qu'ils voient, leur pays. Vous pouvez la reporter telle quelle dans votre registre de traitements.",
    lien: { href: "/sous-traitants", libelle: "Voir la liste" },
  },
  {
    titre: "Vos données restent vôtres",
    texte:
      "Une base de données par entreprise, isolée par trois barrières indépendantes. Exportables à tout moment dans un format ouvert, jamais revendues, jamais utilisées pour entraîner un modèle.",
    lien: { href: "/politique-confidentialite", libelle: "Ce que nous traitons" },
  },
  {
    titre: "Conforme à l'administration",
    texte:
      "Factures électroniques émises et reçues à la norme européenne EN 16931, par une plateforme agréée immatriculée par l'administration. Export FEC au format de l'article A.47 A-1 du livre des procédures fiscales, celui qu'un contrôleur exige. Quatre taux de TVA préinstallés — 20, 10, 5,5 et 2,1 % — plus un régime « Exonéré ». Aucun pointage biométrique, conformément au règlement type de la CNIL.",
  },
];

/**
 * Ce qui répond à « et si l'éditeur s'arrête ? ».
 *
 * Un éditeur seul, en franchise de TVA, l'annonce lui-même sur la page : la
 * question suit aussitôt, et la taire y répondrait à notre place. On y répond
 * par ce qui EXISTE — chaque ligne a été vérifiée le 12 septembre 2026 sur le
 * serveur (cron de sauvegarde, rotation, restauration rejouée), dans le code
 * (export FEC, export des listes) ou dans les conditions générales (art. 8).
 *
 * ⚠️  « Vos sauvegardes chez vous : raccordez votre Dropbox » a tenu la deuxième
 *     ligne jusqu'au 06/10/2026. C'était vérifié « dans le code » — le
 *     formulaire existait — et FAUX en service : aucun espace n'a jamais pu
 *     relier Dropbox, et aucune sauvegarde n'y est jamais partie. Vérifier une
 *     affirmation, c'est la voir fonctionner, pas lire le code qui la promet.
 *
 * ⚠️  « Une sauvegarde complète » était FAUX du 12 au 15/09/2026 : la sauvegarde
 *     ne contenait qu'un site Frappe sur cinq — pas un seul espace client — et
 *     la restauration rejouée ne le voyait pas. Vérifier une affirmation, c'est
 *     aussi chercher ce qui MANQUE. Depuis le 15/09 (ops/backup.sh) : cinq sites
 *     sur cinq, chaque base rejouée dans MariaDB, contrôle chaque dimanche.
 */
export const REVERSIBILITE: Preuve[] = [
  {
    titre: "Une sauvegarde complète chaque nuit",
    texte:
      "Les deux bases sont sauvegardées chaque nuit et gardées quatorze jours. La sauvegarde est rejouée dans une base à part pour vérifier qu'elle se restaure — une sauvegarde jamais restaurée ne compte pas.",
  },
  {
    titre: "Vos données sortent sans nous",
    texte:
      "Clients, devis, factures, salariés, projets : chaque liste de gestion s'exporte en un fichier qu'Excel ouvre, et vos écritures au format FEC pour votre comptable. Quand vous le décidez, sans rien nous demander.",
  },
  {
    titre: "Un logiciel libre sous la gestion",
    texte:
      "Devis, factures, stock, RH et projets reposent sur ERPNext, un logiciel libre né en 2008. Une sauvegarde de votre site se restaure chez n'importe quel hébergeur qui le connaît — vous n'êtes prisonnier d'aucun format.",
  },
  {
    titre: "Arrêter n'efface rien",
    texte:
      "Export FEC pour votre comptable à tout moment. À la fin d'un abonnement, votre espace se met en pause et vos données y restent. Elles ne sont détruites que si vous fermez l'espace vous-même, sous quatre-vingt-dix jours — c'est écrit dans les conditions générales.",
    lien: { href: "/conditions-generales", libelle: "Article 8" },
  },
];

/**
 * Ce que le logiciel remplace — la comparaison, chiffrée avec CE QU'ON SAIT.
 *
 * ⚠️  Aucun prix de concurrent : ils changent, se négocient, et une publicité
 *     comparative doit rester objective et vérifiable (art. L122-1 du code de
 *     la consommation). Ce qui se compte sans risque : le NOMBRE d'outils, donc
 *     d'abonnements, de mots de passe et de ressaisies — et notre prix, lu
 *     dans `config/plans`. Le forfait qui couvre chaque besoin est CALCULÉ
 *     depuis `LOGICIELS` par la page, jamais écrit ici.
 */
export interface Remplacement {
  besoin: string;
  /** L'outil qu'une PME paie à part aujourd'hui — une catégorie, pas une marque. */
  outil: string;
  /** Identifiant dans `LOGICIELS`. */
  logiciel: string;
}

/**
 * Le diagnostic gratuit (20/10/2026) : le produit d'appel choisi par
 * l'éditeur pour les entreprises du Calvados, mené par l'agence NODE-TECH.
 *
 * ⚠️  GRATUIT, puis SUR DEVIS. Aucun « prix réduit » : il n'existe aucun prix
 *     de référence pratiqué, et annoncer une réduction qui n'existe pas est une
 *     pratique commerciale trompeuse (art. L121-2 du code de la consommation).
 *     Le lien mène à la page de l'agence, qui décrit le déroulé.
 */
export const DIAGNOSTIC = {
  pour: "Entreprises du Calvados",
  titre: "Un diagnostic gratuit de 45 minutes, dans vos locaux",
  texte:
    "Vous nous montrez la tâche qui vous prend le plus de temps, nous vous montrons comment la réduire. Vous repartez avec une proposition écrite, sans engagement.",
  ensuite: "La reprise de vos fichiers et la connexion à vos outils se font ensuite sur devis.",
  lien: { href: "https://node-tech.eu/diagnostic", libelle: "Réserver un diagnostic" },
} as const;

export const REMPLACEMENTS: Remplacement[] = [
  { besoin: "Suivre les prospects et les affaires", outil: "un CRM", logiciel: "crm" },
  { besoin: "Faire les devis et les factures, électroniques comprises", outil: "un logiciel de facturation", logiciel: "erp" },
  { besoin: "Tenir les congés, les présences et les notes de frais", outil: "un logiciel RH", logiciel: "rh" },
  { besoin: "Planifier les projets et suivre le temps", outil: "un outil de gestion de projet", logiciel: "projets" },
  { besoin: "Lire et envoyer les e-mails de l'entreprise", outil: "une messagerie partagée", logiciel: "mail" },
  { besoin: "Garder la trace des réunions", outil: "un preneur de notes", logiciel: "sessions" },
  { besoin: "Relancer les devis et les clients endormis", outil: "un outil d'e-mailing", logiciel: "growth" },
  { besoin: "Pointer les présences à l'atelier", outil: "une badgeuse", logiciel: "pointage" },
];

// ═══════════════════════════════════════════════════════════════════════════
// La facture électronique — section dédiée de l'accueil (18 septembre 2026)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * ── Pourquoi elle a sa section, alors qu'elle n'est pas un logiciel ─────────
 *
 * C'est une fonction de l'ERP, et elle figure à ce titre dans ses points. Mais
 * c'est aussi la seule OBLIGATION datée que porte la page : un dirigeant qui
 * arrive avec « il faut que je me mette à la facture électronique » doit la
 * trouver sans ouvrir la fiche d'un logiciel.
 *
 * ── Ce qu'on ne dit PAS, et pourquoi ───────────────────────────────────────
 *
 *   • « agréé », « certifié », « plateforme agréée NØDE OS » : ce statut est
 *     celui des opérateurs IMMATRICULÉS par l'administration. NØDE OS est relié
 *     à l'un d'eux — le dire autrement serait une tromperie sur une qualité.
 *   • La déclaration des ventes aux particuliers : elle n'est pas écrite, et
 *     `LIMITES` le dit.
 *
 * ── Le logotype « Solution compatible » (ajouté le 18/09/2026) ─────────────
 *
 * Affiché sur décision de l'éditeur, le jour où les conditions ont été réunies
 * en production. Son usage est LIBRE (aucune demande à déposer) mais conditionné
 * par la charte de la DGFiP du 30/07/2025 : émettre et recevoir dans les formats
 * de la réforme, et être raccordé à une plateforme agréée immatriculée. Le droit
 * est non permanent : si le raccordement à SUPER PDP cesse, le logotype et toute
 * référence à lui sortent de la page le jour même.
 *
 *   • Le fichier est CELUI DE L'ÉTAT, extrait tel quel de la charte officielle
 *     (empreinte dans `LABEL_SOLUTION_COMPATIBLE`, gardée par le test). On ne le
 *     redessine pas, on ne le recompresse pas, on ne le recadre pas : il porte
 *     son cartouche blanc et sa zone de protection (48 px = la hauteur « X » du
 *     bandeau « Solution compatible »).
 *   • Taille minimale de la charte : X ≥ 12 px, soit 189 px de large pour ce
 *     fichier. `largeurAffichee` est au-dessus, et le test refuse qu'on descende
 *     — comme il refuse qu'on dépasse la moitié du fichier, où il deviendrait flou.
 *   • Toujours sur fond blanc, y compris en thème sombre ; ni ombre, ni arrondi
 *     sur l'image, ni inclinaison, ni transparence.
 *   • Toujours accompagné de la mention « Solution compatible facturation
 *     électronique » (charte, p. 14) — et de sa PORTÉE : le label s'apprécie
 *     fonction par fonction. NØDE OS émet et reçoit ; il ne fait pas la
 *     déclaration des ventes aux particuliers, et la légende ne le laisse pas
 *     croire.
 *
 * ⚠️  Chaque point renvoie à ce qui existe dans `lib/facturation-electronique` :
 *     `emission.ts` (contrôle puis envoi), `etats.ts` (les étapes),
 *     `synchronisation.ts` (réception, encaissement), `depot.ts` (la réservation
 *     qui empêche un double envoi). Les étapes de l'extrait sont des CODES : leur
 *     libellé est lu dans `etats.ts`, il ne peut pas dériver du produit.
 */
export interface EcheanceFacture {
  date: string;
  texte: string;
}

export interface PointFacture {
  titre: string;
  texte: string;
}

/** Le logiciel qui porte la fonction : son forfait est celui de la facture électronique. */
export const LOGICIEL_FACTURE = LOGICIELS.find((l) => l.id === "erp") as Logiciel;

export const FACTURE_ELECTRONIQUE: {
  echeances: EcheanceFacture[];
  points: PointFacture[];
  /** Codes d'étapes montrés par l'extrait — libellés lus dans `etats.ts`. */
  etapesExtrait: Array<{ code: string; quand: string }>;
  plateforme: { nom: string; qualite: string };
} = {
  echeances: [
    {
      date: "Depuis le 1er septembre 2026",
      texte:
        "Toute entreprise doit pouvoir recevoir ses factures sous forme électronique — micro-entreprises et franchise de TVA comprises.",
    },
    {
      date: "Au 1er septembre 2027",
      texte: "Les PME et les micro-entreprises doivent à leur tour émettre les leurs ainsi.",
    },
  ],
  points: [
    {
      titre: "Envoyée depuis sa fiche, contrôlée avant de partir",
      texte:
        "Une facture validée part d'un clic. Avant l'envoi, le logiciel vérifie ce que la réforme exige — le SIREN de votre client, vos mentions, les totaux, la TVA — et vous dit en clair ce qui manque, au lieu de laisser la plateforme la rejeter.",
    },
    {
      titre: "Suivie jusqu'à l'encaissement",
      texte:
        "Déposée, émise, reçue par la plateforme de votre client, refusée, encaissée : chaque étape s'inscrit sur la fiche. Quand la facture est soldée dans vos comptes, l'encaissement est déclaré à votre place.",
    },
    {
      titre: "Celles de vos fournisseurs arrivent dans vos achats",
      texte:
        "Relevées en continu, elles sont rangées en brouillon : le fournisseur reconnu par son SIREN, les lignes, la TVA et l'échéance déjà saisis. Vous relisez, vous validez — rien n'entre dans vos comptes sans vous.",
    },
    {
      titre: "Jamais envoyée deux fois",
      texte:
        "Un double clic, une coupure au mauvais moment : la facture ne part pas en double. Quand l'issue d'un envoi est incertaine, le logiciel interroge la plateforme avant de vous laisser réessayer.",
    },
  ],
  etapesExtrait: [
    { code: "fr:200", quand: "16 sept., 09:00" },
    { code: "fr:201", quand: "16 sept., 09:00" },
    { code: "fr:202", quand: "16 sept., 09:01" },
    { code: "fr:212", quand: "24 sept., 08:30" },
  ],
  plateforme: {
    nom: "SUPER PDP",
    qualite: "plateforme agréée, immatriculée par l'administration et certifiée ISO 27001",
  },
};

/**
 * Le logotype de la DGFiP — voir les règles plus haut. `empreinte` est le
 * SHA-256 du fichier extrait de la charte officielle : un fichier « retouché »
 * (recompressé, recadré, détouré) ne passe plus le test.
 */
export const LABEL_SOLUTION_COMPATIBLE = {
  fichier: "/labels/solution-compatible-facturation-electronique.jpg",
  empreinte: "719a60e802be1a07175666c1cdda6eb2feb081ccccc72320db629dd78fe8add9",
  largeur: 753,
  hauteur: 351,
  /** Hauteur du bandeau « Solution compatible » dans le fichier : le « X » de la charte. */
  x: 48,
  /** « X » ne doit jamais s'afficher sous 12 px (charte, p. 27). */
  xMinimal: 12,
  /**
   * Agrandi le 18/09/2026 (« un peu plus grand et plus visible »). Plafond : la
   * moitié de la largeur du fichier, pour rester net sur un écran à double
   * densité — on n'a pas de fichier plus fin, et on ne le redessine pas.
   */
  largeurAffichee: 340,
  alternative: "Logotype de l'administration : Solution compatible – Facturation électronique",
  mention: "solution compatible facturation électronique",
  portee: "pour l'envoi et la réception de vos factures",
  charte:
    "https://www.impots.gouv.fr/sites/default/files/media/1_metier/2_professionnel/EV/2_gestion/290_facturation_electronique/fe_charte-utilisation-logotype-solution-compatible.pdf",
} as const;

export interface Etape {
  titre: string;
  texte: string;
}

export const ETAPES: Etape[] = [
  {
    titre: "Une démonstration",
    texte:
      "Vous réservez un créneau : nous vous montrons les logiciels sur des cas de votre métier, à distance ou dans vos locaux. Elle est gratuite et n'engage à rien.",
  },
  {
    titre: "Un devis",
    texte:
      "Selon les logiciels retenus, le nombre de postes et vos données à reprendre, vous recevez un devis écrit. Rien n'est facturé avant votre accord.",
  },
  {
    titre: "L'installation chez vous",
    texte:
      "Nous installons NØDE OS sur votre serveur ou sur un ordinateur dédié, nous reprenons vos clients, vos articles et vos salariés, et nous raccordons votre messagerie.",
  },
  {
    titre: "La prise en main",
    texte:
      "Chaque personne reçoit son accès et apprend ses écrans. Vous décidez, écran par écran, de ce que chacun peut voir.",
  },
];

export interface Question {
  q: string;
  r: string;
}

/**
 * Questions fréquentes.
 *
 * ⚠️  Elles sont aussi publiées en données structurées (`FAQPage`) : chaque
 *     réponse doit se suffire à elle-même, sans « voir plus haut ».
 */
export const QUESTIONS: Question[] = [
  {
    q: "NØDE OS est-il un CRM, un ERP ou un logiciel RH ?",
    r: "Les trois, et davantage, sur une seule base de données : CRM, ERP (devis, factures, achats, stock, production, écritures et export FEC), ressources humaines, projets et planning, messagerie, comptes rendus de réunion, automatisations et pointage. Un client saisi dans le CRM est celui de la facture ; un salarié en congé est celui qui manque au planning.",
  },
  {
    q: "NØDE OS est-il prêt pour la facturation électronique obligatoire ?",
    // Se suffit à elle-même (publiée en `FAQPage`).
    r: "Oui. Depuis le 1er septembre 2026, toute entreprise doit pouvoir recevoir ses factures sous forme électronique ; les PME et les micro-entreprises devront aussi les émettre ainsi à partir du 1er septembre 2027. NØDE OS se relie à SUPER PDP, une plateforme agréée immatriculée par l'administration : une facture validée s'envoie d'un clic depuis sa fiche, ses étapes s'y inscrivent jusqu'à l'encaissement, et les factures de vos fournisseurs arrivent dans vos achats, en brouillon à relire. Le raccordement se fait à l'installation, et demande que votre serveur ait accès à Internet. NØDE OS n'est pas lui-même une plateforme agréée : votre entreprise ouvre son propre compte chez SUPER PDP.",
  },
  {
    q: "Où NØDE OS est-il installé ?",
    r: "Chez vous : sur un serveur ou sur un ordinateur dédié de votre entreprise. Vos équipes l'ouvrent depuis le navigateur de leurs postes, sur votre réseau. Nous ne proposons plus d'abonnement en ligne ni d'hébergement : vos données restent sur votre matériel.",
  },
  {
    q: "Combien coûte NØDE OS ?",
    r: "Le prix est établi sur devis, après une démonstration gratuite : il dépend des logiciels retenus, du nombre de postes, de vos données à reprendre et de l'accompagnement souhaité. Vous recevez un devis écrit, et rien n'est facturé avant votre accord.",
  },
  {
    q: "Comment se passe la démonstration ?",
    r: "Vous réservez un créneau sur la page « Réserver une démo ». Nous vous montrons les logiciels sur des cas de votre métier, à distance ou dans vos locaux, et nous répondons à vos questions. Elle est gratuite et n'engage à rien.",
  },
  {
    q: "Les assistants d'intelligence artificielle fonctionnent-ils aussi chez moi ?",
    r: "Oui, si vous le souhaitez. Les assistants s'appuient sur les modèles de Mistral AI, une entreprise française : les questions qui leur sont posées partent donc chez ce prestataire, par Internet. À l'installation, vous choisissez de les activer ou non ; tout le reste du logiciel fonctionne sans eux.",
  },
  {
    q: "Puis-je envoyer mes devis et mes factures depuis ma propre adresse e-mail ?",
    r: "Oui, et c'est le seul chemin : NØDE OS ne devient jamais l'expéditeur à votre place. Vous raccordez les adresses de votre entreprise — Gmail ou Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak, Hostinger, ou vos propres serveurs IMAP et SMTP — et vos documents, vos réponses et vos relances automatiques en partent. Microsoft 365 n'est pas encore raccordable.",
  },
  {
    q: "Comment fonctionne le pointage ?",
    r: "Une borne s'ouvre sur n'importe quel écran tactile ou PC de l'entrée, sans session ni clavier. Chaque salarié a un code de deux à six chiffres. Il pointe sa présence, ou sa production — le numéro de l'affaire, puis les pièces bonnes et rebutées — ou lance le compteur d'une machine qui tourne seule. Les présences remplissent les RH chaque nuit. Aucun pointage biométrique : le règlement type de la CNIL ne le permet pas dans ce cadre.",
  },
  {
    q: "Les comptes rendus de réunion sont-ils fiables ?",
    r: "Chaque décision, chaque action porte la citation exacte et son auteur, retrouvés dans la transcription — pas résumés. Ce qui n'est pas retrouvé est dit introuvable. Et l'enregistrement exige que les participants aient été informés : sans cette case, rien ne démarre.",
  },
  {
    q: "Une automatisation peut-elle agir sans moi ?",
    r: "Elle s'exécute à l'heure fixée, avec les droits de la personne qui l'a créée — jamais plus — et depuis une boîte de votre entreprise. Vous lisez le message avant de la programmer, vous pouvez la corriger, la mettre en pause ou l'arrêter. Elle ne se répète jamais plus souvent que toutes les quinze minutes.",
  },
  {
    q: "Puis-je limiter ce que voit chaque salarié ?",
    r: "Oui, écran par écran : le dirigeant coche, pour chaque personne, les écrans qu'elle peut ouvrir. Les assistants respectent ces mêmes limites — ils travaillent avec les droits de celui qui les interroge.",
  },
  {
    q: "Mes données servent-elles à entraîner une intelligence artificielle ?",
    r: "Non. Si vous activez les assistants, les demandes qui leur sont adressées sont transmises à Mistral AI pour produire la réponse, et ne servent à entraîner aucun modèle. Les données personnelles qu'elles contiennent sont masquées avant l'envoi.",
  },
  {
    q: "Où sont mes données ?",
    r: "Chez vous. La base de données est installée sur votre serveur ou votre ordinateur dédié, dans vos locaux : nous n'en gardons aucune copie. La sauvegarde se règle avec vous à l'installation, sur le support de votre choix.",
  },
  {
    q: "Puis-je reprendre mes données actuelles ?",
    r: "Oui, et nous le faisons avec vous à l'installation. À partir d'un export de vos clients, de vos articles ou de vos salariés — un fichier Excel, CSV, PDF ou une sauvegarde SQL — le logiciel propose les fiches à créer. Vous relisez, vous corrigez, vous validez. Rien n'est écrit sans votre accord.",
  },
  {
    q: "Que se passe-t-il si j'arrête ?",
    r: "Vos données restent chez vous, sur votre matériel, exportables dans un format ouvert. Aucun service en ligne ne se coupe, puisqu'il n'y en a pas.",
  },
  {
    q: "Et si l'éditeur cessait son activité ?",
    r: "Votre installation continuerait de fonctionner, et vos données resteraient chez vous. La gestion — devis, factures, stock, RH, projets — repose sur ERPNext, un logiciel libre que d'autres prestataires connaissent. Vos listes s'exportent en fichiers qu'Excel ouvre, et l'export FEC part chez votre comptable quand vous le décidez.",
  },
  {
    q: "Comment obtenir de l'aide ?",
    r: "Vous joignez directement l'éditeur, par téléphone ou par e-mail : c'est lui qui a installé votre logiciel et c'est lui qui répond. L'accompagnement après l'installation est précisé dans votre devis.",
  },
  {
    q: "Y a-t-il de la TVA sur vos devis ?",
    r: "Non. L'éditeur relève de la franchise en base de TVA : le prix du devis est le prix dû, aucune taxe ne s'y ajoute. En contrepartie, aucune TVA n'est déductible.",
  },
];

/**
 * Ce que le logiciel ne fait PAS encore.
 *
 * Un dirigeant qui compare trois outils sait qu'aucun ne fait tout. Celui qui
 * le dit lui-même devient le seul crédible des trois — et il s'épargne les
 * clients qu'il aurait déçus au bout d'un mois.
 */
export interface Limite {
  titre: string;
  texte: string;
}

export const LIMITES: Limite[] = [
  {
    titre: "La paie",
    texte:
      "Le logiciel gère les salariés, leurs absences et leurs présences, mais n'édite pas de bulletins de paie : cela demande des barèmes URSSAF, le prélèvement à la source et la DSN, que nous ne fournissons pas. Gardez votre expert-comptable ou votre outil de paie.",
  },
  {
    // ⚠️  Jusqu'au 18/09/2026 cette ligne disait que la facture électronique
    //     n'était pas faite. Elle l'est ; ce qui suit est ce qui ne l'est PAS.
    //     À tenir à jour : la déclaration des ventes aux particuliers est le
    //     § 4.6 de `docs/facturation-electronique.md`, et elle n'est pas écrite.
    titre: "Ce que la facture électronique ne couvre pas encore",
    texte:
      "L'envoi et la réception des factures entre entreprises sont en service. Trois choses ne le sont pas : la déclaration à l'administration de vos ventes aux particuliers et à l'étranger, exigée des PME à partir de septembre 2027 ; les factures dans une autre devise que l'euro ; et un avoir reçu d'un fournisseur, qui arrive bien mais que vous saisissez vous-même. NØDE OS n'est pas une plateforme agréée : il est relié à l'une d'elles. Et si votre entreprise est en diffusion restreinte à l'INSEE, son inscription chez la plateforme peut demander un échange avec son support.",
  },
  {
    titre: "Les états comptables",
    texte:
      "Les écritures sont là, le plan comptable aussi, et l'export FEC part correctement chez votre comptable. Mais le grand livre, la balance et le bilan ne s'affichent pas à l'écran : c'est votre expert-comptable qui les produit, à partir de l'export.",
  },
  {
    titre: "Les intégrations",
    texte:
      "Ce qui existe : votre messagerie (IMAP et SMTP — Gmail par mot de passe d'application), la connexion par compte Google ou Microsoft, vos échéances dans votre agenda (Google Agenda, Outlook, Apple — par abonnement, dans un seul sens et au rythme de votre agenda), un message dans Slack, Discord ou Google Chat, et un webhook pour Zapier, Make ou n8n. Ce qui est à l'essai : un message dans Microsoft Teams — le canal n'est enregistré que si vous confirmez avoir vu arriver le message d'essai. Ce qui n'existe pas encore : votre agenda Outlook ou Google Agenda tenu à jour toutes les cinq minutes par votre compte Microsoft 365 ou Google (écrit, pas encore éprouvé sur un vrai compte), l'envoi de vos e-mails depuis une boîte Microsoft 365 (écrit lui aussi, pas encore éprouvé sur une vraie boîte), l'ajout à vos pistes des contacts de votre carnet Google ou Outlook (écrit, pas encore éprouvé sur un vrai carnet), le rangement de vos devis et de vos factures dans votre Google Drive, votre OneDrive ou votre Dropbox (écrit, pas encore éprouvé sur un vrai compte), l'affichage sur votre accueil de vos rendez-vous Google Agenda ou Outlook (écrit, pas encore éprouvé sur de vrais agendas), la réception dans NØDE OS des messages d'une boîte Microsoft 365 (écrite, pas encore éprouvée sur une vraie boîte), les notifications de votre équipe sur WhatsApp (écrites, pas encore éprouvées sur de vrais téléphones), l'envoi automatique de messages WhatsApp à vos clients, la connexion à votre banque, à votre boutique en ligne ou à votre caisse. La reprise de l'existant se fait par import de fichiers.",
  },
  {
    titre: "Les séquences commerciales",
    texte:
      "Growth Engine n'écrit qu'aux relations que vous avez déjà — pistes, affaires, devis, clients — depuis votre propre messagerie. Pas de listes achetées, pas de prospection à froid vers des particuliers, pas de réseaux sociaux : ce que la loi admet en B2B, et rien d'autre.",
  },
  {
    titre: "Une longue liste de clients",
    texte:
      "NØDE OS est récent. Nous n'avons pas de logos à afficher ni d'avis à citer, et nous préférons le dire plutôt que d'en fabriquer. Vous seriez parmi les premiers, et c'est l'éditeur lui-même qui vous installe.",
  },
];

/**
 * Le mot de l'éditeur.
 *
 * ⚠️  Ce sont SES phrases. On n'invente pas une motivation, un parcours ou une
 *     conviction à sa place : ce serait exactement le faux témoignage qu'on
 *     s'interdit, à ceci près qu'il porterait sur lui.
 */
export const EDITEUR_MOT =
  "J'ai construit NØDE OS parce qu'une entreprise ne devrait pas avoir à " +
  "assembler cinq abonnements pour se gérer. Je voulais un outil unique, et " +
  // ⚠️  PAS « hébergée en France » pour l'IA : le code appelle api.mistral.ai.
  //     Ce qui est prouvable : un modèle FRANÇAIS, traité dans l'Union
  //     européenne. L'HÉBERGEMENT DES DONNÉES, lui, est bien en France.
  "une intelligence artificielle française — un modèle Mistral, traité dans " +
  "l'Union européenne, qui lit vos documents et pas le web — capable de vous " +
  "faire gagner du temps et, " +
  "parfois, de vous faire regarder un dossier autrement. C'est moi qui réponds " +
  "quand vous écrivez.";

/**
 * Témoignages de clients.
 *
 * ⚠️  VIDE, et c'est délibéré. Un faux avis est une pratique commerciale
 *     trompeuse, sanctionnée en France par une amende pouvant atteindre 300 000 €
 *     et deux ans d'emprisonnement (art. L132-2 du code de la consommation).
 *     La section ne s'affiche QUE si ce tableau contient quelque chose. Ajoutez
 *     ici vos premiers retours réels — avec l'accord écrit de la personne citée.
 */
export interface Temoignage {
  citation: string;
  auteur: string;
  role: string;
  entreprise: string;
}

export const TEMOIGNAGES: Temoignage[] = [];

// ═══════════════════════════════════════════════════════════════════════════
// Les tarifs, dérivés de `config/plans` — jamais recopiés
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Une ligne du tableau comparatif.
 *
 * ⚠️  La disponibilité par forfait est CALCULÉE depuis `PLANS[].features`, pas
 *     écrite ici. Une grille qui diverge du code fait facturer autre chose que
 *     ce qui est affiché — et c'est le code qui gagne, silencieusement.
 */
export interface LigneOption {
  libelle: string;
  detail?: string;
  /** Une valeur par forfait ; `true` = coche, `false` = tiret, chaîne = texte. */
  valeur: (plan: PlanId) => boolean | string;
}

export interface GroupeOptions {
  titre: string;
  lignes: LigneOption[];
}

const a = (feature: FeatureId) => (plan: PlanId) => PLANS[plan].features.includes(feature);

export const OPTIONS_FORFAITS: GroupeOptions[] = [
  {
    titre: "L'essentiel",
    lignes: [
      {
        libelle: "Utilisateurs",
        detail: "Sièges actifs, dirigeant compris. Facturés à l'acceptation de l'invitation, jamais à l'envoi.",
        valeur: (p) => `jusqu'à ${PLANS[p].maxSeats}`,
      },
      {
        libelle: "Crédits d'intelligence artificielle",
        detail: "Renouvelés chaque mois, que vous payiez au mois ou à l'année.",
        valeur: (p) => `${PLANS[p].monthlyCredits.toLocaleString("fr-FR")} / mois`,
      },
      {
        libelle: "Hébergement en France, base isolée par entreprise",
        valeur: () => true,
      },
      {
        libelle: "Accès réglé écran par écran, consommation visible par personne",
        valeur: () => true,
      },
      {
        libelle: "Support par ticket, réponse de l'éditeur",
        valeur: () => true,
      },
      {
        libelle: "Reprise de données par fichier (Excel, CSV, PDF, SQL)",
        valeur: () => true,
      },
      {
        libelle: "Connexion par compte Google ou Microsoft ; agenda, salons d'équipe et automatisations reliés",
        valeur: () => true,
      },
    ],
  },
  {
    titre: "Les logiciels",
    lignes: [
      { libelle: "CRM — pistes, affaires, entreprises, interlocuteurs, relances, produits", valeur: a("crm") },
      { libelle: "Conversation IA — assistant généraliste et recherche web", valeur: a("conversation") },
      { libelle: "ERP — devis, factures, achats, stock, production, export FEC", valeur: a("erp") },
      {
        libelle: "Facture électronique — envoi, suivi et réception par une plateforme agréée",
        detail: "Comprise dans le forfait : aucun coût par facture envoyée ou reçue.",
        valeur: a("erp"),
      },
      { libelle: "Ressources humaines — salariés, congés, présences, notes de frais", valeur: a("rh") },
      { libelle: "Projets & planning — tâches, jalons, feuilles de temps, diagramme", valeur: a("gantt") },
      { libelle: "NØDE Mail — vos boîtes raccordées, documents envoyés de votre adresse", valeur: a("mail") },
      { libelle: "Sessions IA — réunions, entretiens et audits transcrits et dépouillés", valeur: a("sessions") },
      {
        libelle: "Pointage & atelier — borne, présence, production, temps masqué",
        detail: "Ouvert avec les ressources humaines, dont il alimente les présences.",
        valeur: a("rh"),
      },
      {
        libelle: "NØDE Autopilot & atelier — automatisations à heure fixe, assistant qui agit",
        valeur: a("autopilot"),
      },
      {
        libelle: "NØDE MarketSeek — études de marché documentées, six sections, sources citées",
        valeur: a("marketseek"),
      },
      {
        libelle: "NØDE Growth Engine — séquences de relance depuis votre boîte, règles d'arrêt",
        valeur: a("growth"),
      },
      {
        libelle: "Effort maximal — les réponses les plus approfondies de la conversation",
        detail: "Coûte le double d'une question ordinaire.",
        valeur: a("max_effort"),
      },
    ],
  },
  {
    titre: "L'accompagnement",
    lignes: [
      {
        libelle: "Reprise de données accompagnée",
        detail: "Vos exports repris avec vous, écran par écran.",
        valeur: (p) => p === "enterprise",
      },
      {
        libelle: "Interlocuteur dédié",
        valeur: (p) => p === "enterprise",
      },
    ],
  },
];

/** Les quatre recharges, telles que Stripe les facture. */
export const RECHARGES = Object.values(CREDIT_PACKS);

/**
 * Ce qu'un crédit achète, relevé dans le code qui débite.
 *
 * ⚠️  Les nombres sont IMPORTÉS de la source qui facture : `config/agents.ts`,
 *     `config/sessions.ts`, `types/conversation-types.ts`. Le seul écrit ici
 *     est celui d'Autopilot, dont le registre vit côté serveur seulement — voir
 *     `lib/autopilot/actions/*.ts`, `coutCredits: 1`.
 */
export interface CoutCredit {
  usage: string;
  cout: string;
}

const modeleRapide = AI_MODELS.find((m) => m.id === "mistral-small-latest");
const modeleApprofondi = AI_MODELS.find((m) => m.id === "approfondi");

export const COUTS_CREDITS: CoutCredit[] = [
  {
    usage: "Une question à la conversation, niveau « Rapide »",
    cout: `${modeleRapide?.creditsPerQuery ?? 1} crédit`,
  },
  {
    usage: "Une question à la conversation, niveau « Approfondi »",
    cout: `${modeleApprofondi?.creditsPerQuery ?? 2} crédits`,
  },
  // ⚠️  Cette ligne annonçait « 3 crédits par appel » : le prix de l'ANCIENNE
  //     plateforme d'agents. Depuis le 01/10/2026 les assistants passent par la
  //     boucle de l'Atelier et se paient AU TOUR — une demande simple coûte un
  //     crédit, un devis cinq ou six. Le prix affiché ici est donc celui d'une
  //     étape, lu là où la boucle le lit.
  {
    usage: "Un travail confié à l'assistant d'un logiciel ou à l'Atelier, par étape de travail",
    cout: `${CREDITS_PAR_TOUR.moyen} crédit, ${CREDITS_PAR_TOUR.fort} en « Expert »`,
  },
  {
    usage: "Une minute de réunion transcrite, à la minute entamée",
    cout: `${CREDITS_PAR_MINUTE_AUDIO} crédits`,
  },
  {
    usage: "Le compte rendu d'une séance, au forfait",
    cout: `${CREDITS_ANALYSE} crédits`,
  },
  {
    usage: "Une alerte ou un résumé d'Autopilot, par exécution",
    cout: "1 crédit",
  },
  {
    usage: "Une étude de marché complète — plan, six sections, synthèse",
    cout: `${COUT_ETUDE} crédits, remboursés si l'étude échoue`,
  },
  {
    usage: "Un message de séquence Growth Engine, par envoi",
    cout: `${COUT_MESSAGE} crédit`,
  },
  {
    usage: "Les messages d'une séquence rédigés par l'IA",
    cout: `${COUT_REDACTION} crédits`,
  },
];

/**
 * L'offre depuis le 25/11/2026 : NØDE OS installé chez le client, sur devis.
 *
 * ⚠️  Aucun prix, aucun délai, aucun engagement de disponibilité ici : rien de
 *     tout cela n'est fixé. Ce qui est écrit décrit ce que l'éditeur FAIT lors
 *     d'une installation ; le reste se lit dans le devis de chaque client.
 */
export const INSTALLATION = {
  compris: [
    {
      titre: "Sur votre matériel",
      texte:
        "Un serveur ou un ordinateur dédié dans vos locaux. Vos équipes ouvrent NØDE OS depuis le navigateur de leurs postes, sur votre réseau.",
    },
    {
      titre: "Installé et réglé avec vous",
      texte:
        "Nous installons les logiciels retenus, reprenons vos clients, vos articles et vos salariés, et raccordons votre messagerie.",
    },
    {
      titre: "Vos données restent chez vous",
      texte:
        "La base de données ne quitte pas votre entreprise. Nous n'en gardons aucune copie, et vous pouvez l'exporter quand vous voulez.",
    },
  ],
  etapes: ETAPES,
  /** Ce qu'il faut de votre côté. Volontairement sans chiffres : ils dépendent de l'entreprise. */
  prerequis: [
    "Un ordinateur ou un serveur qui reste allumé, relié à votre réseau.",
    "Un accès à Internet pour la facture électronique, l'envoi des e-mails et les assistants, si vous les activez.",
    "Une personne de l'entreprise qui connaît vos clients, vos articles et votre façon de travailler.",
  ],
} as const;
