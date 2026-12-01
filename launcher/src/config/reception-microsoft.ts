import { CAPACITES } from "@/config/microsoft365";

/**
 * Ce que l'écran DIT de la réception des messages d'une boîte Microsoft 365.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucun secret.
 *
 * ── Ce qui doit être dit AVANT, parce que c'est ce qui surprendrait après ───
 *
 *   • NØDE OS COPIE les messages reçus, il ne déplace rien : Outlook reste
 *     intact, et ce qu'on fait ici (lire, classer, jeter) ne s'y voit pas ;
 *   • seule la boîte de réception est relevée ;
 *   • la réponse d'un client à un document envoyé d'ici s'affiche aussi sur la
 *     fiche de ce document — donc à ceux qui ont accès à cette fiche ;
 *   • arrêter ne retire pas ce qui a déjà été copié.
 *
 * ⚠️  « Affichés à vous seul », jamais « vous seul les lisez » : les messages
 *     sont enregistrés sur le site de l'entreprise, dont le Dirigeant est
 *     administrateur. Nos écrans ne les montrent qu'au titulaire — c'est une
 *     règle d'affichage, pas un coffre (`lib/mail/visibilite.ts`), et le texte
 *     ne doit pas promettre davantage.
 */

const RECEPTION = CAPACITES.find((c) => c.id === "reception")!;

export const TEXTES_RECEPTION = {
  titre: "Recevoir vos messages ici",
  resume: RECEPTION.resume,
  /** Ce que NØDE OS lit dans le compte, et ce qu'il n'y fait pas. Montré AVANT de demander. */
  acces: RECEPTION.acces,
  enService: "Vos messages reçus sont copiés ici toutes les cinq minutes.",
  demander: "Recevoir mes messages ici",
  remettre: "Remettre la réception en service",
  maintenant: "Relever maintenant",
  arreter: "Ne plus recevoir ici",
  /** Dit au moment d'arrêter : ce qui reste, et où. */
  arret:
    "NØDE OS cesse de relever votre boîte. Les messages déjà copiés restent ici. L'autorisation, elle, reste notée chez Microsoft : pour la retirer aussi, retirez NØDE OS de vos applications (myapps.microsoft.com).",
} as const;

export interface PointDeReception {
  cle: "copie" | "boite" | "fiche" | "pieces";
  titre: string;
  texte: string;
}

/** Les quatre choses à savoir avant de demander — une ligne chacune. */
export const POINTS_DE_RECEPTION: readonly PointDeReception[] = [
  {
    cle: "copie",
    titre: "Une copie, rien de plus. ",
    texte: "Outlook reste intact : un message lu, classé ou jeté ici ne l'est pas là-bas, et l'inverse.",
  },
  {
    cle: "boite",
    titre: "Votre boîte de réception. ",
    texte: "Vos cent derniers messages, puis les nouveaux. Pas vos autres dossiers — règles Outlook comprises —, ni ce que vous envoyez depuis Outlook.",
  },
  {
    cle: "fiche",
    titre: "Affichés à vous seul. ",
    texte:
      "Sauf la réponse à un devis ou à une facture envoyés d'ici, visible aussi sur la fiche du document. Ils sont enregistrés sur l'espace de votre entreprise.",
  },
  {
    cle: "pieces",
    titre: "Les pièces jointes suivent. ",
    texte: "Jusqu'à 10 Mo chacune. Au-delà, et pour les images du texte, le message dit de les ouvrir dans Outlook.",
  },
];

/**
 * Pourquoi la réception s'est arrêtée d'elle-même — ce que son titulaire lit.
 *
 * ⚠️  Écrits ici, enregistrés tels quels (`mail_releves_microsoft.arret_motif`) :
 *     jamais un texte de Microsoft, qui cite des identifiants.
 */
export const MOTIFS_D_ARRET = {
  accord:
    "Microsoft ne laisse plus NØDE OS lire votre boîte : l'autorisation a été retirée, ou n'a pas été donnée. Remettez la réception en service pour la redonner.",
  liaison: "Votre compte Microsoft n'est plus relié : vos messages ne sont plus copiés ici. Reliez votre boîte de nouveau.",
  sansBoite: "Ce compte Microsoft n'a plus de boîte Exchange Online : il n'y a plus rien à relever.",
  titulaire: "Le titulaire de cette boîte n'a plus de compte actif dans NØDE OS : elle n'est plus relevée.",
  compte: "Un autre compte Microsoft a été relié : la réception s'est arrêtée. Remettez-la en service pour la boîte de ce compte.",
  delie: "Votre compte Microsoft a été délié : vos messages ne sont plus copiés ici. Reliez votre boîte de nouveau.",
} as const;

/** Ce que la dernière passe a dit quand elle n'a pas abouti — sans rien promettre qui ne soit vrai. */
export const PASSES_MANQUEES = {
  microsoft: "Microsoft n'a pas répondu comme attendu : un nouvel essai aura lieu dans quelques minutes.",
  frappe: "La messagerie de NØDE OS n'était pas joignable : un nouvel essai aura lieu dans quelques minutes.",
  defaut: "Vos messages n'ont pas pu être copiés, par un défaut de notre côté. Un nouvel essai aura lieu dans quelques minutes.",
} as const;

export interface Retour {
  ton: "ok" | "erreur";
  texte: string;
}

/**
 * Ce que la personne lit en revenant de chez Microsoft, quand elle y est allée
 * POUR recevoir. Les autres issues (annulé, accord requis, sans boîte…) sont
 * celles de la boîte d'envoi (`RETOURS_BOITE_MICROSOFT`).
 */
export const RETOURS_RECEPTION: Record<string, Retour> = {
  recoit: {
    ton: "ok",
    texte: "Votre boîte est reliée, et la réception est en service : vos derniers messages arrivent ici.",
  },
  lecture_refusee: {
    ton: "erreur",
    texte:
      "Votre boîte est reliée pour l'envoi, mais Microsoft n'a pas accordé la lecture de vos messages. Si l'administrateur de votre Microsoft 365 doit l'approuver, transmettez-lui le lien ci-dessous, puis recommencez.",
  },
  reception_a_reprendre: {
    ton: "erreur",
    texte: "Votre boîte est reliée. La réception n'a pas pu démarrer pour l'instant : cliquez de nouveau sur « Recevoir mes messages ici » dans quelques minutes.",
  },
  reception_fermee: {
    ton: "erreur",
    texte: "La réception des messages Microsoft 365 n'est pas ouverte à votre espace.",
  },
};

/** Ce que répond un geste fait depuis l'écran (mettre en service, relever, arrêter). */
export const ISSUES_DE_GESTE = {
  enService: "La réception est en service : vos derniers messages arrivent ici.",
  arretee: "La réception est arrêtée. Les messages déjà copiés restent ici.",
  occupee: "Une relève est déjà en cours : regardez de nouveau dans une minute.",
  accordRequis:
    "Microsoft n'a pas encore accordé la lecture de vos messages : cliquez sur « Recevoir mes messages ici » pour la demander.",
  sansBoite: "Aucune boîte Microsoft 365 à votre nom n'est en place : reliez d'abord votre boîte.",
  autreBoite:
    "Le compte Microsoft relié n'est pas celui de cette boîte. Reliez de nouveau votre boîte, puis remettez la réception en service.",
  indisponible: "Microsoft n'a pas répondu pour l'instant. Réessayez dans quelques minutes.",
} as const;
