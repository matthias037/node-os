import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { phraseDIssue } from "@/lib/connecteurs/affichage";

/**
 * Ce que l'écran DIT de l'import des contacts.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucun secret.
 *
 * ── Peu de mots à l'écran, tous les mots à portée de main ──────────────────
 *
 * La première version de cet écran expliquait tout, en paragraphes : on ne
 * voyait plus le bouton. Celle-ci montre trois étapes, quatre garanties en un
 * mot chacune, et garde LA PHRASE EXACTE de chaque garantie sous « En savoir
 * plus » — parce que ce sont elles qu'on se demande devant un écran qui veut
 * lire son carnet d'adresses, et qu'elles engagent :
 *
 *   • c'est une LECTURE, une seule fois — NØDE OS ne garde aucun accès ;
 *   • il n'écrit rien dans le compte ;
 *   • RIEN n'entre dans le CRM sans avoir été coché ;
 *   • ce qui n'est pas importé est effacé — tout de suite si on le demande, au
 *     bout de vingt-quatre heures sinon.
 */

export interface Retour {
  ton: "ok" | "erreur";
  texte: string;
}

/** Une garantie : un mot pour l'écran, la phrase exacte pour qui veut la lire. */
export interface Garantie {
  cle: "lecture" | "unique" | "accord" | "efface";
  libelle: string;
  detail: string;
}

export const TEXTES_CONTACTS = {
  /** L'intertitre de l'écran des connecteurs. */
  titre: "Vos contacts",
  /** Le titre du bloc. */
  bloc: "Importer vos contacts",
  /** Le parcours, en trois temps : ce que la personne fait, pas ce que le logiciel fait. */
  etapes: [
    { titre: "Vous autorisez", detail: "Une lecture de votre carnet, une seule." },
    { titre: "Vous cochez", detail: "Rien n'est choisi à votre place." },
    { titre: "C'est dans vos pistes", detail: "Le reste est effacé." },
  ],
  garanties: [
    {
      cle: "lecture",
      libelle: "Lecture seule",
      detail:
        "L'autorisation demandée est en lecture seule : NØDE OS n'écrit rien dans votre compte. Il n'y lit que le nom, l'organisation, la fonction, une adresse e-mail et un téléphone.",
    },
    {
      cle: "unique",
      libelle: "Une seule fois",
      detail: "NØDE OS lit votre carnet une seule fois et n'en garde aucun accès : il ne pourra pas le relire plus tard.",
    },
    {
      cle: "accord",
      libelle: "Rien sans vous",
      detail: "Rien n'entre dans votre CRM sans que vous l'ayez coché. Le carnet relu n'est visible que de vous.",
    },
    {
      cle: "efface",
      libelle: "Effacé sous 24 h",
      detail: "Ce que vous n'importez pas est effacé dès que vous avez fini, et au plus tard au bout de vingt-quatre heures.",
    },
  ] satisfies Garantie[],
  copie: "C'est une copie à un instant donné : ce que vous changez ensuite dans votre carnet ne revient pas ici.",
  /** Le carnet relu est privé ; une piste ne l'est pas. À dire AVANT que le contact y entre. */
  partage:
    "Une fois ajouté, un contact est une piste comme les autres : les personnes de votre entreprise qui ont accès au CRM la voient.",
  /** Ce que « professionnels » veut dire — dit seulement quand on s'en sert. */
  professionnels: "Ceux qui ont une organisation, ou une adresse qui n'est pas celle d'une boîte personnelle (gmail, orange…). Ce n'est qu'un tri : à vous de juger.",
} as const;

export interface TextesDuCarnet {
  /** « Google », « Microsoft 365 » — le compte. */
  compte: string;
  /** « Google », « Outlook » — ce qui suit « votre carnet ». */
  carnet: string;
  /** Le libellé de la tuile : court, il se lit d'un coup d'œil. */
  bouton: string;
  /** Qui peut s'en servir, en quelques mots, sous le libellé de la tuile. */
  pourQui: string;
  /** Ce qu'il faut savoir de l'écran du fournisseur AVANT d'y partir. Replié. */
  avantLeClic: string;
  /** L'organisation doit-elle approuver d'abord ? (Microsoft.) */
  avecApprobation: boolean;
  /** Le fournisseur refuse-t-il les fenêtres d'application ? (Google.) */
  navigateurSeulement: boolean;
}

export const TEXTES_PAR_FOURNISSEUR: Record<Fournisseur, TextesDuCarnet> = {
  google: {
    compte: "Google",
    carnet: "Google",
    bouton: "Depuis Google",
    pourQui: "Compte personnel ou Workspace",
    avantLeClic:
      "Tant que Google n'a pas validé NØDE OS pour cette autorisation, il peut afficher « Google n'a pas validé cette application » : cliquez sur « Paramètres avancés », puis « Accéder à NØDE OS ». Si une case « consulter vos contacts » s'affiche, laissez-la cochée.",
    avecApprobation: false,
    // Google refuse d'afficher son écran de connexion dans la fenêtre d'une application.
    navigateurSeulement: true,
  },
  microsoft: {
    compte: "Microsoft 365",
    carnet: "Outlook",
    bouton: "Depuis Outlook",
    pourQui: "Compte professionnel Microsoft 365",
    avantLeClic:
      "Comptes professionnels uniquement. L'administrateur du Microsoft 365 de votre entreprise doit d'abord approuver NØDE OS, une fois pour tous : c'est Microsoft qui l'exige.",
    avecApprobation: true,
    navigateurSeulement: false,
  },
};

/** L'accroche du bloc, selon ce qui est ouvert à l'espace : on ne nomme pas un carnet qu'on ne peut pas relire. */
export function resumeDesContacts(fournisseurs: readonly Fournisseur[]): string {
  const carnets = fournisseurs.map((f) => TEXTES_PAR_FOURNISSEUR[f].carnet);
  return carnets.length > 0
    ? `Choisissez dans votre carnet ${carnets.join(" ou ")} qui devient une piste de votre CRM.`
    : "Choisissez dans votre carnet qui devient une piste de votre CRM.";
}

/** Ce que la personne lit en revenant de chez le fournisseur — une phrase par issue. */
export const RETOURS_CONTACTS: Record<string, Retour> = {
  pret: { ton: "ok", texte: "Votre carnet est prêt à être relu. Cochez les contacts à ajouter à vos pistes." },
  vide: {
    ton: "erreur",
    texte: "Ce carnet ne contient aucun contact que l'on puisse joindre (ni e-mail, ni téléphone) : il n'y a rien à importer.",
  },
  contacts_refuses: {
    ton: "erreur",
    texte: "L'autorisation de lire vos contacts n'a pas été donnée : sur l'écran du fournisseur, laissez-la cochée, puis recommencez.",
  },
  annule: { ton: "erreur", texte: "Vous êtes revenu sans donner l'autorisation : rien n'a été lu." },
  accord_requis: {
    ton: "erreur",
    texte:
      "La lecture de vos contacts a été refusée pour votre compte : l'administrateur de votre organisation bloque les applications tierces. C'est à lui d'autoriser NØDE OS.",
  },
  pas_active: {
    ton: "erreur",
    // ⚠️  Pas de « nous sommes prévenus » : aucune alerte ne part de ce refus, il
    //     est seulement journalisé. La phrase dit donc quoi faire.
    texte: "La lecture des contacts n'est pas encore activée de notre côté chez ce fournisseur : rien n'a été lu. Dites-le-nous depuis le support, c'est à nous de le régler.",
  },
  sans_boite: {
    ton: "erreur",
    texte: "Ce compte Microsoft n'a pas de boîte Exchange Online : il n'a pas de carnet de contacts à lire.",
  },
  compte_personnel: {
    ton: "erreur",
    texte: "Ce compte Microsoft est un compte personnel (outlook.com, hotmail…) : seuls les comptes professionnels se relient.",
  },
  navigateur: {
    ton: "erreur",
    texte: "La lecture doit se terminer dans le navigateur où elle a commencé. Recommencez depuis l'écran des connecteurs.",
  },
  indisponible: { ton: "erreur", texte: "Le fournisseur n'a pas pu répondre pour l'instant. Réessayez dans quelques minutes." },
  refuse: { ton: "erreur", texte: "La lecture du carnet a été refusée. Réessayez ; si cela se reproduit, écrivez-nous depuis le support." },
  ferme: { ton: "erreur", texte: "L'import des contacts n'est pas ouvert à votre espace." },
};

/**
 * Ce qui se dit autrement chez Microsoft, où l'accord de l'administrateur est
 * la règle et non l'exception.
 *
 * ⚠️  « annule » y parle aussi de l'approbation, et ce n'est pas un doublon :
 *     quand la personne clique « revenir à l'application » sur l'écran
 *     « Approbation requise », Microsoft rend le même signal que si elle avait
 *     refermé la fenêtre (voir `config/microsoft365.ts`).
 */
const CHEZ_MICROSOFT: Record<string, Retour> = {
  annule: {
    ton: "erreur",
    texte:
      "Vous êtes revenu sans donner l'autorisation : rien n'a été lu. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS : le lien à lui transmettre est sur l'écran des connecteurs, sous « Vos contacts ».",
  },
  accord_requis: {
    ton: "erreur",
    texte:
      "Microsoft demande l'accord de l'administrateur de votre organisation avant de laisser lire vos contacts. Transmettez-lui le lien d'approbation — il est sur l'écran des connecteurs, sous « Vos contacts » — puis recommencez une fois qu'il a approuvé.",
  },
};

/** La phrase d'une issue, chez ce fournisseur. `undefined` : un mot qui n'est pas de notre liste — l'écran ne dit rien. */
export function retourDesContacts(fournisseur: Fournisseur, issue: string): Retour | undefined {
  // Une issue lue dans une adresse : on ne suit que les clés qui sont les nôtres.
  return (fournisseur === "microsoft" ? phraseDIssue(CHEZ_MICROSOFT, issue) : undefined) ?? phraseDIssue(RETOURS_CONTACTS, issue);
}
