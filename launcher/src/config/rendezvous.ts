import type { AgendaLu, RefusDeLecture } from "@/lib/agenda/rendezvous";
import { RACCORDS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * Ce que NØDE OS DIT de la lecture des rendez-vous : sur l'écran des
 * connecteurs, sur l'accueil, et dans les réponses de ses routes.
 *
 * ── Une seule source pour les trois ─────────────────────────────────────────
 *
 * La phrase que la personne lit après avoir cliqué (réponse de la route), celle
 * qu'elle relit en rechargeant la page (état rendu par le serveur) et celle de
 * son accueil viennent d'ici : elles ne peuvent pas se contredire.
 *
 * ── Ce qu'on promet, et qui doit rester vrai ────────────────────────────────
 *
 * ⚠️  Chaque garantie ci-dessous est tenue par du code, et un test la relit
 *     (`tests/rendezvous.test.mts`). En changer une, c'est changer le code
 *     d'abord :
 *       • « rien n'est enregistré »  → aucune table ne porte un rendez-vous ;
 *       • « à votre demande »        → `rendezvous_lectures`, relue à chaque lecture ;
 *       • « aucun assistant »        → seule la route `/api/rendezvous` les lit ;
 *       • « privé = sans intitulé »  → `lireGoogle` / `lireGraph`.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucun secret.
 */

export const TEXTES_RENDEZVOUS = {
  titre: "Vos rendez-vous dans NØDE OS",
  resume: "Ceux d'aujourd'hui et de demain, lus dans votre agenda et affichés sur votre accueil.",
  /** Sur l'accueil. */
  bloc: "Vos rendez-vous",
  aucun: "Rien de prévu.",
  prive: "Rendez-vous privé",
  sansTitre: "Sans intitulé",
  journee: "Toute la journée",
} as const;

export interface GarantieDeLecture {
  cle: "demande" | "garde" | "prive" | "assistant";
  titre: string;
  texte: string;
}

/** Ce que la personne doit savoir AVANT de demander la lecture — quatre lignes, pas une de plus. */
export const GARANTIES_DE_LECTURE: readonly GarantieDeLecture[] = [
  {
    cle: "demande",
    titre: "À votre demande seulement.",
    texte: " Vous l'allumez ici, vous l'éteignez ici. Vous seul les voyez — pas votre Dirigeant.",
  },
  {
    cle: "garde",
    titre: "Rien n'est enregistré.",
    texte: " Lus quand vous ouvrez votre accueil, affichés, puis oubliés.",
  },
  {
    cle: "prive",
    titre: "Le privé reste privé.",
    texte: " Un rendez-vous marqué « privé » s'affiche sans intitulé ni lieu.",
  },
  {
    cle: "assistant",
    titre: "En lecture seule, sans assistant.",
    texte: " L'intitulé, l'heure et le lieu — rien d'autre. Aucun assistant n'y a accès.",
  },
];

export interface TextesDeLAgendaLu {
  /** « Google Agenda », « Outlook ». */
  agenda: string;
  /** « votre Google Agenda », « votre agenda Outlook ». */
  votreAgenda: string;
  /** « Google », « Microsoft 365 » — le compte. */
  compte: string;
  /** Le bouton qui envoie chez le fournisseur. */
  demander: string;
  /** Ce que l'écran du fournisseur va demander, dit AVANT le clic. */
  avantDePartir: string;
  /** Ce qu'il faut savoir de cet écran tant que la lecture est à l'essai. */
  pendantLEssai?: string;
  /** Le fournisseur refuse-t-il les fenêtres d'application ? (Google.) */
  navigateurSeulement: boolean;
  /** L'organisation doit-elle approuver d'abord ? (Microsoft.) */
  avecApprobation: boolean;
}

export const TEXTES_DE_LAGENDA_LU: Record<Fournisseur, TextesDeLAgendaLu> = {
  google: {
    agenda: RACCORDS.google.agenda,
    votreAgenda: RACCORDS.google.votreAgenda,
    compte: "Google",
    demander: "Afficher mes rendez-vous Google",
    avantDePartir: "Google vous demandera de laisser NØDE OS « afficher les événements de vos agendas ». Rien d'autre.",
    pendantLEssai:
      "Tant que Google n'a pas validé NØDE OS pour cette autorisation, il peut afficher « Google n'a pas validé cette application » : c'est attendu pendant l'essai. Cliquez sur « Paramètres avancés », puis « Accéder à NØDE OS », et laissez cochée la ligne qui parle de vos agendas.",
    navigateurSeulement: true,
    avecApprobation: false,
  },
  microsoft: {
    agenda: RACCORDS.microsoft.agenda,
    votreAgenda: RACCORDS.microsoft.votreAgenda,
    compte: "Microsoft 365",
    demander: "Afficher mes rendez-vous Outlook",
    avantDePartir:
      "Microsoft vous demandera de laisser NØDE OS lire vos calendriers, sans le texte des rendez-vous ni leurs pièces jointes. Comptes professionnels uniquement.",
    navigateurSeulement: false,
    avecApprobation: true,
  },
};

const majuscule = (texte: string) => `${texte.charAt(0).toUpperCase()}${texte.slice(1)}`;

/**
 * Pourquoi un agenda n'a pas pu être lu, dit à la personne.
 *
 * ⚠️  « reglage » ne promet rien : aucune alerte ne nous prévient de ce cas, et
 *     écrire « nous sommes prévenus » serait faux. La phrase dit ce qui est
 *     vrai — cela ne vient pas d'elle — et où écrire si cela dure.
 */
export function phraseDuRefus(fournisseur: Fournisseur, refus: RefusDeLecture): string {
  const t = TEXTES_DE_LAGENDA_LU[fournisseur];
  switch (refus) {
    case "a_relier":
      return `${t.compte} ne reconnaît plus la liaison de votre compte : demandez de nouveau l'affichage de vos rendez-vous.`;
    case "autorisation":
      return t.avecApprobation
        ? `Votre compte ${t.compte} n'a pas — ou plus — l'autorisation de lire votre agenda. Demandez-la de nouveau ; si Microsoft affiche « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS.`
        : `Votre compte ${t.compte} n'a pas — ou plus — l'autorisation de lire votre agenda. Demandez-la de nouveau, en laissant cochée la ligne qui parle de vos agendas.`;
    case "sans_agenda":
      return fournisseur === "microsoft"
        ? "Ce compte Microsoft n'a pas de boîte Exchange Online (licence sans messagerie, ou boîte hébergée ailleurs) : il n'a donc pas d'agenda à lire."
        : "Ce compte Google n'a pas d'agenda à lire.";
    case "indisponible":
      return `${majuscule(t.votreAgenda)} n'a pas répondu. Rien à faire de votre côté : la lecture reprend à la prochaine ouverture de votre accueil.`;
    case "reglage":
      return `La lecture de ${t.votreAgenda} n'a pas abouti, et cela ne vient pas de vous. Si cela dure, écrivez-nous depuis le support.`;
  }
}

/** « 3 rendez-vous », « 1 rendez-vous », « aucun rendez-vous » — le mot est invariable. */
export function compteDeRendezVous(n: number): string {
  return n === 0 ? "aucun rendez-vous" : `${n} rendez-vous`;
}

/** Ce que la personne lit juste après avoir demandé la lecture : la PREUVE, ou ce qui l'a empêchée. */
export function phraseDeMiseEnPlace(fournisseur: Fournisseur, lu: AgendaLu | undefined): { ton: "ok" | "erreur"; texte: string } {
  const t = TEXTES_DE_LAGENDA_LU[fournisseur];
  if (!lu) return { ton: "erreur", texte: `La lecture est demandée, mais ${t.votreAgenda} n'a pas pu être lu pour l'instant. Rouvrez votre accueil dans une minute.` };
  if (lu.refus) return { ton: "erreur", texte: `La lecture est demandée, mais elle n'a pas abouti. ${phraseDuRefus(fournisseur, lu.refus)}` };
  return {
    ton: "ok",
    texte:
      lu.nombre === 0
        ? `C'est en place : ${t.votreAgenda} a répondu, et vous n'avez aucun rendez-vous aujourd'hui ni demain. Les prochains s'afficheront sur votre accueil.`
        : `C'est en place : ${compteDeRendezVous(lu.nombre)} lu${lu.nombre > 1 ? "s" : ""} dans ${t.votreAgenda} pour aujourd'hui et demain. Vous les retrouvez sur votre accueil.`,
  };
}

/** Ce que la personne lit après avoir cessé la lecture. `delie` : le compte ne servait qu'à cela, il n'est plus relié. */
export function phraseDArret(fournisseur: Fournisseur, delie: boolean): string {
  const t = TEXTES_DE_LAGENDA_LU[fournisseur];
  return delie
    ? `NØDE OS ne lit plus vos rendez-vous, et votre compte ${t.compte} n'est plus relié : il ne servait qu'à cela.`
    : `NØDE OS ne lit plus vos rendez-vous dans ${t.votreAgenda}. Votre compte ${t.compte} reste relié pour le reste.`;
}

/**
 * Ce que la personne lit en revenant de chez le fournisseur, quand elle en
 * revient POUR ses rendez-vous. « relie » n'y est pas : au retour, c'est la
 * preuve de la première lecture que l'écran montre, pas une phrase.
 */
export const RETOURS_RENDEZVOUS: Record<string, { ton: "ok" | "erreur"; texte: (f: Fournisseur) => string }> = {
  annule: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Vous êtes revenu sans donner l'autorisation : rien n'a changé. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS."
        : "Vous êtes revenu sans donner l'autorisation : rien n'a changé.",
  },
  rendezvous_refuses: {
    ton: "erreur",
    texte: () => "L'autorisation de lire vos rendez-vous n'a pas été donnée : sur l'écran de Google, laissez cochée la ligne qui parle de vos agendas, puis recommencez.",
  },
  accord_requis: {
    ton: "erreur",
    texte: (f) =>
      f === "microsoft"
        ? "Microsoft demande l'accord de l'administrateur de votre organisation avant de laisser NØDE OS lire votre agenda. Transmettez-lui le lien ci-dessous, puis recommencez."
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
    texte: (f) => `${TEXTES_DE_LAGENDA_LU[f].compte} n'a pas pu terminer la demande pour l'instant. Réessayez dans quelques minutes.`,
  },
  refuse: {
    ton: "erreur",
    texte: (f) => `${TEXTES_DE_LAGENDA_LU[f].compte} a refusé la demande. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.`,
  },
  ferme: {
    ton: "erreur",
    texte: () => "L'affichage de vos rendez-vous n'est pas ouvert à votre espace.",
  },
};
