import { CAPACITES } from "@/config/microsoft365";

/**
 * Ce que l'écran des réglages de la messagerie DIT d'une boîte Microsoft 365.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucun secret.
 *
 * Trois choses à dire sans détour, parce que ce sont elles qui surprennent :
 *   • la boîte ENVOIE, elle ne reçoit pas ici — les réponses arrivent dans Outlook ;
 *   • c'est Microsoft qui peut exiger l'accord de l'administrateur ;
 *   • un message accepté par Microsoft n'est pas encore un message arrivé.
 */

export interface Retour {
  ton: "ok" | "erreur";
  texte: string;
}

const COURRIER = CAPACITES.find((c) => c.id === "courrier")!;

export const TEXTES_BOITE_MICROSOFT = {
  titre: "Votre boîte Microsoft 365",
  resume: COURRIER.resume,
  /** Ce que NØDE OS fait dans le compte, et ce qu'il n'y fait pas. Montré AVANT de relier. */
  acces: COURRIER.acces,
  quelsComptes:
    "Comptes professionnels Microsoft 365, avec une boîte Exchange Online. Une adresse outlook.com ou hotmail ne se relie pas.",
  limites:
    "Pour l'instant : pas d'envoi programmé depuis cette boîte, et des pièces jointes limitées à 1,8 Mo au total par message.",
  approbation:
    "Microsoft peut exiger que l'administrateur du Microsoft 365 de votre entreprise approuve NØDE OS, une fois pour tous. Si vous l'êtes, cochez la case de consentement « pour le compte de votre organisation » sur l'écran de Microsoft. Sinon, transmettez-lui ce lien : il n'a pas besoin de compte NØDE OS, et le lien reste valable trente jours.",
  essai:
    "NØDE OS envoie un message d'essai depuis votre boîte, à votre propre adresse. Microsoft dit seulement s'il l'a pris en charge : c'est en le voyant arriver dans Outlook que l'on sait qu'il est parti.",
} as const;

/** Ce que la personne lit en revenant de chez Microsoft — une phrase par issue. */
export const RETOURS_BOITE_MICROSOFT: Record<string, Retour> = {
  relie: {
    ton: "ok",
    texte: "Votre boîte Microsoft 365 est reliée : vos devis, vos factures et vos relances peuvent partir de cette adresse.",
  },
  annule: {
    ton: "erreur",
    texte:
      "Vous êtes revenu sans relier votre boîte. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS : transmettez-lui le lien ci-dessous, puis recommencez.",
  },
  accord_requis: {
    ton: "erreur",
    texte:
      "Microsoft demande l'accord de l'administrateur de votre organisation avant de laisser NØDE OS envoyer depuis votre boîte. Transmettez-lui le lien ci-dessous ; une fois qu'il a approuvé, cliquez de nouveau sur « Relier ».",
  },
  sans_boite: {
    ton: "erreur",
    texte:
      "Ce compte Microsoft n'a pas de boîte Exchange Online (licence sans messagerie, ou boîte hébergée ailleurs) : il n'a pas d'adresse depuis laquelle envoyer.",
  },
  adresse_prise: {
    ton: "erreur",
    texte:
      "L'adresse de ce compte Microsoft est déjà une boîte de votre espace, déclarée autrement ou par quelqu'un d'autre. Retirez-la d'abord de la liste, puis reliez de nouveau.",
  },
  compte_personnel: {
    ton: "erreur",
    texte: "Ce compte Microsoft est un compte personnel (outlook.com, hotmail…) : seuls les comptes professionnels se relient.",
  },
  navigateur: {
    ton: "erreur",
    texte: "La liaison doit se terminer dans le navigateur où elle a commencé. Recommencez depuis cette page.",
  },
  indisponible: {
    ton: "erreur",
    texte: "Microsoft n'a pas pu terminer la liaison pour l'instant. Réessayez dans quelques minutes.",
  },
  refuse: {
    ton: "erreur",
    texte: "Microsoft a refusé la liaison. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.",
  },
  ferme: {
    ton: "erreur",
    texte: "L'envoi par Microsoft 365 n'est pas ouvert à votre espace.",
  },
};

/**
 * Ce que le bloc dit quand une boîte outlook.com, hotmail ou live se relie
 * aussi (`OffreMicrosoft.outlook`).
 */
export const TEXTES_OUTLOOK = {
  titre: "Votre boîte Outlook ou Microsoft 365",
  resume:
    "Vos devis, vos factures et vos relances partent de votre adresse Outlook ou Microsoft 365, et se retrouvent dans vos « Éléments envoyés ».",
  quelsComptes:
    "Microsoft 365 : les comptes professionnels, avec une boîte Exchange Online. Outlook.com : les adresses outlook, hotmail, live et msn, reliées par votre compte Microsoft personnel — sans administrateur à prévenir.",
} as const;

/**
 * Ce que la personne lit en revenant de chez Microsoft, quand c'est une boîte
 * outlook.com qu'elle reliait : les mêmes issues, sans administrateur ni
 * Exchange Online — un compte personnel n'a ni l'un ni l'autre.
 */
export const RETOURS_OUTLOOK: Record<string, Retour> = {
  // Celles qui ne disent rien de la sorte du compte : les mêmes mots. Pas
  // « compte_personnel » : par cette porte, un compte personnel est le bon.
  navigateur: RETOURS_BOITE_MICROSOFT.navigateur,
  indisponible: RETOURS_BOITE_MICROSOFT.indisponible,
  refuse: RETOURS_BOITE_MICROSOFT.refuse,
  adresse_prise: RETOURS_BOITE_MICROSOFT.adresse_prise,
  relie: {
    ton: "ok",
    texte: "Votre boîte Outlook est reliée : vos devis, vos factures et vos relances peuvent partir de cette adresse.",
  },
  annule: {
    ton: "erreur",
    texte: "Vous êtes revenu sans relier votre boîte : rien n'a été enregistré. Recommencez quand vous voulez.",
  },
  accord_requis: {
    ton: "erreur",
    texte: "Microsoft n'a pas accordé ce que NØDE OS demandait pour cette boîte. Recommencez, et acceptez sur l'écran de Microsoft ; si cela se reproduit, écrivez-nous depuis le support.",
  },
  sans_boite: {
    ton: "erreur",
    texte: "Microsoft n'a donné aucune adresse de boîte pour ce compte : il n'a pas de boîte Outlook.com depuis laquelle envoyer.",
  },
  compte_professionnel: {
    ton: "erreur",
    texte: "Ce compte est un compte professionnel Microsoft 365 : il se relie par le bouton « Relier ma boîte Microsoft 365 ».",
  },
  deja_pro: {
    ton: "erreur",
    texte:
      "Un compte Microsoft 365 professionnel est déjà relié à votre profil. Une boîte Outlook.com ne prend pas sa place : cela arrêterait ce qu'il fait pour vous (agenda, rendez-vous, dossiers). Reliez plutôt la boîte de ce compte-là, ou déliez-le d'abord depuis l'écran des connecteurs.",
  },
  lecture_refusee: {
    ton: "erreur",
    texte: "Votre boîte est reliée pour l'envoi, mais la lecture de vos messages n'a pas été accordée. Recommencez, et acceptez-la sur l'écran de Microsoft.",
  },
  reception_fermee: {
    ton: "erreur",
    texte: "La réception des messages n'est pas ouverte à votre espace.",
  },
  ferme: {
    ton: "erreur",
    texte: "La liaison d'une boîte Outlook.com n'est pas ouverte à votre espace.",
  },
};

/**
 * La même chose, dite à la personne dont c'est la boîte : elle n'a pas à lire
 * « son titulaire » pour comprendre que c'est à elle d'agir.
 */
export const ETATS_DE_MA_LIAISON: Record<"absente" | "rompue" | "sans_envoi", string> = {
  absente: "Votre compte Microsoft n'est plus relié : cette boîte n'envoie plus. Reliez-la de nouveau.",
  rompue: "Microsoft ne reconnaît plus la liaison de votre boîte : elle n'envoie plus. Reliez-la de nouveau.",
  sans_envoi: "Votre compte Microsoft est relié, mais sans l'autorisation d'envoyer des e-mails. Reliez votre boîte de nouveau pour la donner.",
};

/** Ce qu'il faut savoir d'une boîte dont la liaison ne vaut plus. `active` : rien à dire. */
export const ETATS_DE_LIAISON: Record<"absente" | "rompue" | "sans_envoi", string> = {
  absente: "Le compte Microsoft de cette boîte n'est plus relié : elle n'envoie plus. Son titulaire doit la relier de nouveau.",
  rompue: "Microsoft ne reconnaît plus la liaison de cette boîte : elle n'envoie plus. Son titulaire doit la relier de nouveau.",
  sans_envoi:
    "Le compte de cette boîte est relié, mais sans l'autorisation d'envoyer des e-mails : son titulaire doit la relier de nouveau.",
};
