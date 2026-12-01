import { TEXTES_DU_STOCKAGE } from "@/config/rangement";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * Ce que NØDE OS DIT de la lecture des dossiers par l'assistant : sur l'écran
 * des connecteurs, et dans les réponses de ses routes.
 *
 * ── Une seule source pour les deux ──────────────────────────────────────────
 *
 * La phrase que la personne lit après avoir cliqué (réponse de la route) et
 * celle qu'elle relit en rechargeant la page (état rendu par le serveur)
 * viennent d'ici : elles ne peuvent pas se contredire.
 *
 * ── Ce qu'on promet, et qui doit rester vrai ────────────────────────────────
 *
 * ⚠️  Chaque garantie ci-dessous est tenue par du code, et un test la relit
 *     (`tests/dossiers.test.mts`). En changer une, c'est changer le code
 *     d'abord :
 *       • « ceux que vous cochez »   → `lib/dossiers/enclos.ts`, par où passe
 *                                      tout ce que l'assistant voit ;
 *       • « vous seul »              → chaque requête de `lib/dossiers/depot.ts`
 *                                      porte la personne ;
 *       • « en lecture seule »       → l'explorateur n'a aucun geste d'écriture,
 *                                      et l'autorisation demandée n'en permet pas ;
 *       • « rien n'est copié ici »   → aucune table ne porte un fichier ; ce qui
 *                                      est lu vit dans la conversation ;
 *       • « un PDF tel quel »        → `lib/onboarding/extraction.ts` : on ne
 *                                      masque pas une image.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucun secret.
 */

export const TEXTES_DOSSIERS = {
  titre: "Vos dossiers, lus par votre assistant",
  resume: "Cochez les dossiers où votre assistant a le droit de chercher et de lire. Il ne voit rien d'autre de votre stockage.",
  /** Sur la carte d'un stockage où des dossiers sont ouverts. */
  essayer: "Demandez-le à votre assistant : « cherche le devis Martin dans mes dossiers ».",
} as const;

export interface GarantieDesDossiers {
  cle: "choix" | "lecture" | "copie" | "ia";
  titre: string;
  texte: string;
}

/** Ce que la personne doit savoir AVANT de relier son stockage — quatre lignes, pas une de plus. */
export const GARANTIES_DES_DOSSIERS: readonly GarantieDesDossiers[] = [
  {
    cle: "choix",
    titre: "Vous choisissez les dossiers.",
    texte: " Votre assistant ne voit que ceux que vous cochez, et ce qu'ils contiennent. Vous seul — pas votre Dirigeant, ni son assistant.",
  },
  {
    cle: "lecture",
    titre: "En lecture seule.",
    texte: " Rien n'est écrit, déplacé ni supprimé dans votre stockage.",
  },
  {
    cle: "copie",
    titre: "Rien n'est copié ici.",
    texte: " Un fichier est lu quand vous le demandez à votre assistant. Ce qu'il en a lu reste dans la conversation, et part avec elle.",
  },
  {
    cle: "ia",
    titre: "Ce qui part chez l'IA.",
    texte: " Le texte lu est envoyé au modèle qui vous répond. Un PDF lui est envoyé tel quel, pour être lu.",
  },
];

export interface TextesDuStockageLu {
  /** « Google Drive », « OneDrive ». */
  stockage: string;
  /** « votre Google Drive », « votre OneDrive ». */
  votreStockage: string;
  /** « Google », « Microsoft 365 » — le compte. */
  compte: string;
  /** Le bouton qui envoie chez le fournisseur. */
  relier: string;
  /** Ce que l'écran du fournisseur va demander, dit AVANT le clic — y compris ce qu'il a de large. */
  avantDePartir: string;
  /** Ce qu'il faut savoir de cet écran tant que la lecture est à l'essai. */
  pendantLEssai?: string;
  /** Le fournisseur refuse-t-il les fenêtres d'application ? (Google.) */
  navigateurSeulement: boolean;
  /** L'organisation doit-elle approuver d'abord ? (Microsoft.) */
  avecApprobation: boolean;
}

export const TEXTES_DU_STOCKAGE_LU: Record<Fournisseur, TextesDuStockageLu> = {
  google: {
    // Le nom du service ne s'écrit qu'à un endroit (`config/rangement.ts`) : c'est
    // ce qui permet de vérifier qu'aucun fichier n'écrit plus dans l'ancienne
    // intégration de Frappe qui portait ce nom (`tests/connecteurs-catalogue`).
    stockage: TEXTES_DU_STOCKAGE.google.nom,
    votreStockage: `votre ${TEXTES_DU_STOCKAGE.google.nom}`,
    compte: "Google",
    relier: "Relier mon Google Drive en lecture",
    avantDePartir:
      "Google vous demandera de laisser NØDE OS voir et télécharger tous les fichiers de votre Drive : il ne propose rien de plus étroit. NØDE OS, lui, ne lit que dans les dossiers que vous cochez ensuite.",
    pendantLEssai:
      "Tant que Google n'a pas validé NØDE OS pour cette autorisation, il peut afficher « Google n'a pas validé cette application » : c'est attendu pendant l'essai. Cliquez sur « Paramètres avancés », puis « Accéder à NØDE OS », et laissez cochée la ligne qui parle de vos fichiers Google Drive.",
    navigateurSeulement: true,
    avecApprobation: false,
  },
  microsoft: {
    stockage: TEXTES_DU_STOCKAGE.microsoft.nom,
    votreStockage: `votre ${TEXTES_DU_STOCKAGE.microsoft.nom}`,
    compte: "Microsoft 365",
    relier: "Relier mon OneDrive en lecture",
    avantDePartir:
      "Microsoft vous demandera la lecture de tout votre OneDrive : il ne propose rien de plus étroit. NØDE OS, lui, ne lit que dans les dossiers que vous cochez ensuite. Comptes professionnels uniquement.",
    navigateurSeulement: false,
    avecApprobation: true,
  },
};

const s = (n: number) => (n > 1 ? "s" : "");

/** « 3 dossiers ouverts », « 1 dossier ouvert ». */
export function compteDeDossiers(n: number): string {
  return `${n} dossier${s(n)} ouvert${s(n)}`;
}

/** « 12 fichiers lus », « 1 fichier lu », « aucun fichier lu ». */
export function compteDeFichiersLus(n: number): string {
  return n === 0 ? "aucun fichier lu" : `${n} fichier${s(n)} lu${s(n)}`;
}

export type IssueDeGeste = "ouvert" | "deja" | "plein" | "introuvable" | "racine" | "ferme" | "deja_ferme";

/** Ce que la personne lit après avoir coché ou décoché un dossier. */
export function phraseDuGeste(issue: IssueDeGeste, nom: string, plafond: number): { ton: "ok" | "erreur"; texte: string } {
  switch (issue) {
    case "ouvert":
      return { ton: "ok", texte: `« ${nom} » est ouvert à votre assistant, avec tout ce qu'il contient.` };
    case "deja":
      return { ton: "ok", texte: `« ${nom} » était déjà ouvert à votre assistant.` };
    case "plein":
      return { ton: "erreur", texte: `Vous avez déjà ouvert ${plafond} dossiers, le plus que NØDE OS accepte. Refermez-en un — ou cochez un dossier plus haut, qui les contient.` };
    case "introuvable":
      return { ton: "erreur", texte: "Ce dossier est introuvable dans votre stockage : il a peut-être été déplacé ou supprimé. Rechargez la liste." };
    case "racine":
      return { ton: "erreur", texte: "La racine de votre stockage ne se coche pas : choisissez les dossiers à ouvrir, un par un." };
    case "ferme":
      return { ton: "ok", texte: `« ${nom} » est refermé : votre assistant n'y lit plus rien.` };
    case "deja_ferme":
      return { ton: "ok", texte: "Ce dossier n'était plus ouvert." };
  }
}

/**
 * Ce que la personne lit après avoir tout refermé. `delie` : le compte ne
 * servait qu'à cela, il n'est plus relié.
 *
 * ⚠️  Quand le compte reste relié, il PORTE encore l'autorisation de lecture :
 *     on ne peut pas la rendre sans repasser chez le fournisseur. La phrase le
 *     dit, et ne promet que ce qui est vrai — chez Google, délier le compte la
 *     fait révoquer et la liaison suivante ne la redemande pas ; chez
 *     Microsoft, c'est l'organisation qui tient les accords : on n'y promet rien.
 */
export function phraseDArret(fournisseur: Fournisseur, delie: boolean): string {
  const t = TEXTES_DU_STOCKAGE_LU[fournisseur];
  if (delie) return `Votre assistant ne lit plus rien dans ${t.votreStockage}, et votre compte ${t.compte} n'est plus relié : il ne servait qu'à cela.`;
  const reste = `Votre assistant ne lit plus rien dans ${t.votreStockage}. Votre compte ${t.compte} reste relié pour le reste, avec une autorisation de lecture dont NØDE OS ne se sert plus.`;
  return fournisseur === "google"
    ? `${reste} Pour la retirer aussi chez Google, déliez votre compte dans « Votre agenda », puis reliez-le : elle ne sera pas redemandée.`
    : reste;
}

/** Pourquoi le stockage n'a pas pu être parcouru, dit à la personne qui est en train de cocher. */
export type RefusDeParcours = "a_relier" | "autorisation" | "indisponible" | "introuvable";

export function phraseDuParcours(fournisseur: Fournisseur, refus: RefusDeParcours): string {
  const t = TEXTES_DU_STOCKAGE_LU[fournisseur];
  switch (refus) {
    case "a_relier":
      return `${t.compte} ne reconnaît plus la liaison de votre compte : reliez de nouveau ${t.votreStockage}.`;
    case "autorisation":
      return t.avecApprobation
        ? `Votre compte ${t.compte} n'a pas — ou plus — l'autorisation de lire vos fichiers. Reliez de nouveau ${t.votreStockage} ; si Microsoft affiche « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS.`
        : `Votre compte ${t.compte} n'a pas — ou plus — l'autorisation de lire vos fichiers. Reliez de nouveau ${t.votreStockage}, en laissant cochée la ligne qui parle de vos fichiers.`;
    case "introuvable":
      return "Ce dossier est introuvable : il a peut-être été déplacé ou supprimé.";
    case "indisponible":
      return `${t.stockage} n'a pas répondu. Rien à faire de votre côté : réessayez dans un instant.`;
  }
}

/**
 * Ce que la personne lit en revenant de chez le fournisseur, quand elle en
 * revient POUR ses dossiers.
 */
export const RETOURS_DOSSIERS: Record<string, { ton: "ok" | "erreur"; texte: (f: Fournisseur) => string }> = {
  relie: {
    ton: "ok",
    texte: (f) => `${TEXTES_DU_STOCKAGE_LU[f].stockage} est relié, en lecture. Rien n'est encore ouvert : cochez les dossiers où votre assistant peut chercher.`,
  },
  annule: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Vous êtes revenu sans donner l'autorisation : rien n'a changé. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS."
        : "Vous êtes revenu sans donner l'autorisation : rien n'a changé.",
  },
  dossiers_refuses: {
    ton: "erreur",
    texte: () => "L'autorisation de lire vos fichiers n'a pas été donnée : sur l'écran de Google, laissez cochée la ligne qui parle de vos fichiers Google Drive, puis recommencez.",
  },
  accord_requis: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Microsoft demande l'accord de l'administrateur de votre organisation avant de laisser NØDE OS lire vos fichiers. Transmettez-lui le lien ci-dessous, puis recommencez."
        : "Google refuse cette autorisation pour votre compte : l'administrateur de votre Google Workspace bloque les applications tierces. C'est à lui d'autoriser NØDE OS.",
  },
  navigateur: {
    ton: "erreur",
    texte: () => "La demande doit se terminer dans le navigateur où elle a commencé. Recommencez depuis cette page.",
  },
  compte_personnel: {
    ton: "erreur",
    texte: () => "Ce compte Microsoft est un compte personnel (outlook.com, hotmail…) : seuls les comptes professionnels se relient.",
  },
  indisponible: {
    ton: "erreur",
    texte: (f) => `${TEXTES_DU_STOCKAGE_LU[f].compte} n'a pas pu terminer la demande pour l'instant. Réessayez dans quelques minutes.`,
  },
  refuse: {
    ton: "erreur",
    texte: (f) => `${TEXTES_DU_STOCKAGE_LU[f].compte} a refusé la demande. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.`,
  },
  ferme: {
    ton: "erreur",
    texte: () => "La lecture de vos dossiers par l'assistant n'est pas ouverte à votre espace.",
  },
};
