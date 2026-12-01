import { CAPACITES, MESSAGES_DE_RETOUR as RETOURS_MICROSOFT } from "@/config/microsoft365";
import { RACCORDS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * Ce que l'écran des connecteurs DIT de chaque compte qu'une personne peut
 * relier pour son agenda : Microsoft 365 (Outlook) et Google (Google Agenda).
 *
 * Le bloc est le même pour les deux — relier, la preuve de la dernière mise à
 * jour, arrêter, délier. Ce qui diffère est dit ici, et ce sont de vraies
 * différences, pas des variantes de vocabulaire :
 *
 *   • chez Microsoft, l'ADMINISTRATEUR de l'organisation doit approuver une
 *     fois ; chez Google, chacun consent pour soi ;
 *   • chez Microsoft, la plus petite autorisation qui permette d'écrire ouvre
 *     l'agenda entier ; chez Google, elle n'ouvre QUE les agendas que nous
 *     créons — avec elle, NØDE OS ne peut pas lire l'agenda de la personne,
 *     même s'il le voulait. (Afficher ses rendez-vous est une AUTRE demande,
 *     avec une autre autorisation : `config/rendezvous.ts`. D'où les phrases
 *     ci-dessous, qui parlent de « l'autorisation demandée ici ».) ;
 *   • Microsoft n'admet ici que les comptes professionnels ; Google les admet
 *     tous.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucun secret.
 */

export interface Retour {
  ton: "ok" | "erreur";
  texte: string;
}

export interface TextesDuCompte {
  /** « Microsoft 365 », « Google » — le compte. */
  compte: string;
  /** « Outlook », « Google Agenda » — l'agenda. */
  agenda: string;
  /** « votre agenda Outlook », « votre Google Agenda » — le même, dans une phrase. */
  votreAgenda: string;
  titre: string;
  /** Où la personne retrouvera ses échéances, en une phrase qui suit le nom du calendrier. */
  ou: string;
  /** Ce que NØDE OS fait dans le compte, et ce qu'il n'y fait pas. Montré AVANT de relier. */
  acces: string;
  /** Qui peut relier — et quoi faire sinon. */
  quelsComptes: string;
  /** L'organisation doit-elle approuver d'abord ? (Microsoft.) */
  avecApprobation: boolean;
  /**
   * Ce qu'il faut savoir de l'écran du fournisseur, tant que la liaison est à
   * l'essai. Montré aux seuls espaces qui l'éprouvent.
   */
  pendantLEssai?: string;
  /** Le fournisseur refuse-t-il les fenêtres d'application ? (Google.) */
  navigateurSeulement: boolean;
  /** Ce que la personne lit en revenant de chez le fournisseur — une phrase par issue. */
  retours: Record<string, Retour>;
}

const COMMUNS: Record<string, Retour> = {
  navigateur: {
    ton: "erreur",
    texte: "La liaison doit se terminer dans le navigateur où elle a commencé. Recommencez depuis cette page.",
  },
};

export const TEXTES_DES_COMPTES: Record<Fournisseur, TextesDuCompte> = {
  microsoft: {
    compte: "Microsoft 365",
    agenda: RACCORDS.microsoft.agenda,
    votreAgenda: RACCORDS.microsoft.votreAgenda,
    titre: "Dans Outlook, par votre compte Microsoft 365",
    ou: "Vous les retrouvez dans Outlook, dans Teams et sur votre téléphone.",
    acces: CAPACITES.find((c) => c.id === "agenda")!.acces,
    quelsComptes:
      "Comptes professionnels uniquement. Pour une adresse outlook.com ou hotmail, le lien d'abonnement ci-dessous fait le même travail, au rythme d'Outlook.",
    avecApprobation: true,
    navigateurSeulement: false,
    retours: { ...RETOURS_MICROSOFT, ...COMMUNS },
  },
  google: {
    compte: "Google",
    agenda: RACCORDS.google.agenda,
    votreAgenda: RACCORDS.google.votreAgenda,
    titre: "Dans Google Agenda, par votre compte Google",
    ou: "Vous les retrouvez dans Google Agenda, sur votre ordinateur et sur votre téléphone.",
    acces:
      "NØDE OS crée un agenda à part, nommé « NØDE OS », et n'écrit que dans celui-là. L'autorisation demandée ici ne couvre que les agendas qu'il crée lui-même : elle ne permet ni de lire ni de modifier vos autres agendas, ni même d'en voir la liste.",
    quelsComptes: "Tout compte Google, personnel ou Google Workspace.",
    avecApprobation: false,
    pendantLEssai:
      "Tant que Google n'a pas validé NØDE OS pour cette autorisation, il peut afficher « Google n'a pas validé cette application » : c'est attendu pendant l'essai. Cliquez sur « Paramètres avancés », puis « Accéder à NØDE OS », et laissez cochée l'autorisation de l'agenda.",
    // Google refuse d'afficher son écran de connexion dans la fenêtre d'une application.
    navigateurSeulement: true,
    retours: {
      relie: {
        ton: "ok",
        texte: "Votre compte Google est relié. La première mise à jour de votre Google Agenda est en cours.",
      },
      annule: {
        ton: "erreur",
        texte: "Vous êtes revenu sans relier votre compte : rien n'a été modifié.",
      },
      agenda_refuse: {
        ton: "erreur",
        texte:
          "L'autorisation de l'agenda n'a pas été donnée : sur l'écran de Google, laissez cochée la ligne qui parle de vos agendas, puis recommencez.",
      },
      accord_requis: {
        ton: "erreur",
        texte:
          "Google refuse cette liaison pour votre compte : l'administrateur de votre Google Workspace bloque les applications tierces. C'est à lui d'autoriser NØDE OS.",
      },
      indisponible: {
        ton: "erreur",
        texte: "Google n'a pas pu terminer la liaison pour l'instant. Réessayez dans quelques minutes.",
      },
      refuse: {
        ton: "erreur",
        texte: "Google a refusé la liaison. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.",
      },
      ferme: {
        ton: "erreur",
        texte: "La liaison Google n'est pas ouverte à votre espace.",
      },
      ...COMMUNS,
    },
  },
};
