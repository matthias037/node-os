import type { FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";

/**
 * Ce que l'écran dit du rangement des documents.
 *
 * ── Peu de mots, et les engagements à un clic ───────────────────────────────
 *
 * Le panneau tient en trois étapes et quelques boutons. Ce qui ENGAGE — un seul
 * dossier, dépôt seulement, les fichiers restent à la personne — est écrit en
 * étiquettes, et détaillé sous « En savoir plus ».
 *
 * ⚠️  Chaque phrase d'engagement correspond à quelque chose que le code tient
 *     ou que le fournisseur impose (`lib/rangement`, `config/microsoft365.ts`).
 *     En changer une sans l'autre fait mentir l'écran.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucun secret, aucune dépendance
 *     serveur.
 */

export interface GarantieDeRangement {
  cle: "dossier" | "depot" | "avous" | "dirigeant";
  libelle: string;
  detail: string;
}

export const TEXTES_RANGEMENT = {
  titre: "Vos devis et vos factures, rangés chez vous",
  resume: "Le PDF de chaque devis et de chaque facture que vous validez, déposé tout seul dans votre stockage.",
  etapes: [
    { titre: "Reliez votre stockage", detail: "Il vous demande votre accord, sur son propre écran." },
    { titre: "Choisissez quoi ranger", detail: "Vos factures, vos devis, ou les deux." },
    { titre: "C'est rangé tout seul", detail: "Dans les cinq minutes qui suivent chaque validation." },
  ],
  garanties: [
    {
      cle: "dossier",
      libelle: "Un seul dossier",
      detail:
        "NØDE OS ne voit que le dossier qu'il a chez vous, et ce qu'il y a déposé. Vos autres dossiers et vos autres fichiers lui restent invisibles : c'est votre stockage lui-même qui l'y limite, pas seulement notre code.",
    },
    {
      cle: "depot",
      libelle: "Dépôt seulement",
      detail: "Il dépose des PDF. Il n'ouvre aucun de vos fichiers, n'en modifie aucun, n'en supprime aucun.",
    },
    {
      cle: "avous",
      libelle: "Les fichiers sont à vous",
      detail:
        "Ils sont dans votre stockage : vous les déplacez, les partagez avec votre comptable, les supprimez comme les autres. Arrêter le rangement n'en retire aucun.",
    },
    {
      cle: "dirigeant",
      libelle: "Réglé par le Dirigeant",
      detail:
        "Ce sont les documents de toute l'entreprise : seul un Dirigeant peut les faire ranger, et ils vont dans SON stockage. S'il cesse d'être Dirigeant, le rangement s'arrête de lui-même.",
    },
  ] satisfies readonly GarantieDeRangement[],
  /** Ce qu'il faut savoir du repère « depuis quand », sans l'écrire sur le bouton. */
  precisionDuDepart:
    "Le repère est la dernière modification du document : une facture plus ancienne que vous réglez ensuite est rangée elle aussi, dans le dossier de son année.",
  rythme: "Une douzaine de documents toutes les cinq minutes : une année entière se range dans l'après-midi.",
} as const;

export interface TextesDuStockage {
  /** « Google Drive », « OneDrive », « Dropbox ». */
  nom: string;
  /** Qui le tient — celui dont la personne voit l'écran en reliant : « Google », « Microsoft », « Dropbox ». */
  chez: string;
  /** « votre Google Drive ». */
  votre: string;
  bouton: string;
  pourQui: string;
  /** Où sont les fichiers, dit avant de relier. */
  dossier: string;
  /**
   * Où trouver le dossier, quand le stockage ne donne pas d'adresse où
   * l'ouvrir (Dropbox) : l'écran l'écrit à la place du bouton « Ouvrir le
   * dossier ».
   */
  ouLeTrouver?: string;
  /** Ce qui, chez ce stockage en particulier, rompt la liaison sans que la personne s'en doute. */
  siRompue?: string;
  /** L'administrateur du client doit approuver NØDE OS une fois (Microsoft). */
  avecApprobation: boolean;
  /** La liaison ne se fait que depuis un navigateur, pas depuis la fenêtre d'une application (Google, Dropbox). */
  navigateurSeulement: boolean;
  /**
   * Pourquoi, dit à la personne — et rien de plus que ce qui est établi :
   * Google REFUSE d'afficher son écran dans une application (constaté) ;
   * Dropbox le demande dans sa documentation, sans que nous l'ayons vu refuser.
   */
  pourquoiNavigateur?: string;
}

/** La phrase affichée à la place du bouton, dans l'application de bureau. */
export const raisonDuNavigateur = (t: TextesDuStockage): string =>
  `À faire depuis votre navigateur : ${t.pourquoiNavigateur ?? `la liaison avec ${t.chez} ne se fait pas depuis une application.`}`;

export const TEXTES_DU_STOCKAGE: Record<FournisseurDeCompte, TextesDuStockage> = {
  google: {
    nom: "Google Drive",
    chez: "Google",
    votre: "votre Google Drive",
    bouton: "Relier Google Drive",
    pourQui: "Compte Google, personnel ou professionnel",
    dossier: "Un dossier « NØDE OS », à la racine de votre Drive.",
    avecApprobation: false,
    navigateurSeulement: true,
    pourquoiNavigateur: "Google refuse d'afficher son écran de connexion dans une application.",
  },
  microsoft: {
    nom: "OneDrive",
    chez: "Microsoft",
    votre: "votre OneDrive",
    bouton: "Relier OneDrive",
    pourQui: "Compte Microsoft 365 professionnel",
    dossier: "Le dossier que Microsoft réserve à NØDE OS dans votre OneDrive : « Apps », puis le nom de l'application.",
    avecApprobation: true,
    navigateurSeulement: false,
  },
};

/**
 * Ce que la tuile « Vos documents » dit sous son titre : les stockages
 * PROPOSÉS à l'espace, et eux seuls — nommer Dropbox là où il n'est pas ouvert
 * serait annoncer un bouton qui n'existe pas.
 */
export function accrocheDuRangement(fournisseurs: readonly FournisseurDeCompte[]): string {
  const noms = fournisseurs.map((f) => TEXTES_DU_STOCKAGE[f].nom);
  const liste = noms.length > 1 ? `${noms.slice(0, -1).join(", ")} ou ${noms[noms.length - 1]}` : (noms[0] ?? "votre stockage");
  return `Vos devis et vos factures, rangés tout seuls dans ${liste}.`;
}

/** Ce que le Dirigeant lit en revenant de chez le fournisseur — une phrase par issue. */
export const RETOURS_RANGEMENT: Record<string, { ton: "ok" | "erreur"; texte: (f: FournisseurDeCompte) => string }> = {
  relie: {
    ton: "ok",
    texte: (f) => `Votre ${TEXTES_DU_STOCKAGE[f].nom} est relié. Dites maintenant ce que vous voulez y ranger.`,
  },
  annule: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Vous êtes revenu sans relier votre OneDrive. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS : transmettez-lui le lien ci-dessous, puis recommencez."
        : `Vous êtes revenu sans relier votre ${TEXTES_DU_STOCKAGE[f].nom}. Rien n'a été changé.`,
  },
  accord_requis: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Microsoft demande l'accord de l'administrateur de votre organisation avant de laisser NØDE OS déposer des fichiers. Transmettez-lui le lien ci-dessous ; une fois qu'il a approuvé, recommencez."
        : "Votre Google Workspace bloque NØDE OS : son administrateur doit l'autoriser avant que vous puissiez relier votre Drive.",
  },
  fichiers_refuses: {
    ton: "erreur",
    texte: () => "Vous avez décoché l'accès à Google Drive sur l'écran de Google : sans lui, rien ne peut y être déposé. Recommencez en le laissant coché.",
  },
  navigateur: {
    ton: "erreur",
    texte: () => "La liaison doit se terminer dans le navigateur où elle a commencé. Recommencez depuis cette page.",
  },
  compte_personnel: {
    ton: "erreur",
    texte: () => "Ce compte Microsoft est un compte personnel (outlook.com, hotmail…) : seuls les comptes professionnels se relient.",
  },
  indisponible: {
    ton: "erreur",
    texte: (f) => `${TEXTES_DU_STOCKAGE[f].chez} n'a pas pu terminer la liaison pour l'instant. Réessayez dans quelques minutes.`,
  },
  refuse: {
    ton: "erreur",
    texte: (f) => `${TEXTES_DU_STOCKAGE[f].chez} a refusé la liaison. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.`,
  },
  ferme: {
    ton: "erreur",
    texte: (f) => `Le rangement dans ${TEXTES_DU_STOCKAGE[f].nom} n'est pas ouvert à votre espace.`,
  },
};

/** « 128 documents rangés », « 1 document rangé », « Rien encore ». */
export function compteDeRanges(n: number): string {
  if (n <= 0) return "Rien encore";
  return n === 1 ? "1 document rangé" : `${n} documents rangés`;
}
