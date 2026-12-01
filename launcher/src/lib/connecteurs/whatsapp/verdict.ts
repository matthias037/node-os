import type { Verdict } from "@/lib/connecteurs/verdict";

/**
 * Ce qu'une réponse de WhatsApp veut dire — et, surtout, DE QUI vient un refus.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI WHATSAPP NE SE JUGE PAS COMME UN SALON
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un salon Slack a son adresse : s'il ne répond plus, c'est CE salon qui est en
 * panne, et au bout de trois jours on le coupe. Sur WhatsApp, tous les canaux
 * de toutes les entreprises partent d'UN seul numéro, le nôtre. Un jeton expiré,
 * un modèle suspendu, un moyen de paiement refusé chez Meta : chaque envoi
 * échoue, pour tout le monde, sans qu'aucun téléphone n'y soit pour rien.
 *
 * ⚠️  Compter ces refus contre les canaux les couperait TOUS au bout de trois
 *     jours — et un canal WhatsApp coupé ne se rallume pas d'un bouton : la
 *     personne doit s'inscrire de nouveau. Une panne de notre côté aurait
 *     désinscrit toute une clientèle.
 *
 * D'où l'origine d'un refus, qui décide de ce qu'on en fait :
 *
 *   • `destinataire` — ce téléphone-là (numéro qui n'est plus sur WhatsApp…).
 *     Compté contre le canal, comme pour un salon ;
 *   • `service` — notre compte chez Meta, ou Meta lui-même. Rien n'est compté
 *     contre le canal ; l'envoi est retenté un moment, et la passe le signale
 *     comme une erreur de chez nous ;
 *   • `limite` — le plafond du mois, ou la fonction fermée à l'espace. Ni l'un
 *     ni l'autre : ce qui attendait est abandonné, et l'écran dit pourquoi.
 *
 * Les codes de la table sont ceux relevés dans la documentation de Meta
 * (« Error codes », le 08/10/2026) — pas tous ceux qui existent. Un code ABSENT
 * de la table est tenu pour un refus du service, et son numéro est écrit dans
 * la cause : on ne punit pas un canal pour une erreur qu'on ne sait pas lire.
 *
 * ⚠️  PUR : un statut et un corps en entrée, une décision en sortie.
 */

export type Origine = "destinataire" | "service" | "limite";

export interface VerdictWhatsApp extends Verdict {
  origine: Origine;
  /** Le code d'erreur de Meta, quand il y en a un. */
  code: number | null;
  /** L'identifiant du message accepté — ce qui reliera plus tard son état de remise. */
  wamid?: string;
  /** Pour NOUS : la cause, dans des mots d'exploitant. Jamais montrée à un client. */
  cause?: string;
}

interface Cas {
  origine: Origine;
  /** La phrase pour le Dirigeant (origine « destinataire »), ou la cause pour nous (origine « service »). */
  dit: string;
  definitif?: boolean;
  attendreS?: number;
}

const service = (dit: string, attendreS?: number): Cas => ({ origine: "service", dit, attendreS });

const PAR_CODE: Record<number, Cas> = {
  // ── Ce téléphone-là ───────────────────────────────────────────────────────
  //
  // ⚠️  AUCUN n'est « définitif ». Un canal WhatsApp coupé d'office ne se
  //     rallume que par une nouvelle inscription de la personne : on ne coupe
  //     donc pas sur UNE lecture d'un code, mais sur la règle commune — douze
  //     refus de suite et trois jours sans un seul message remis.
  131026: {
    origine: "destinataire",
    dit: "WhatsApp n'a pas pu remettre le message : ce numéro n'est plus sur WhatsApp, ou son application est trop ancienne.",
  },
  130403: {
    origine: "destinataire",
    dit: "WhatsApp n'a pas remis le message : la personne a bloqué ce numéro.",
  },
  131050: {
    origine: "destinataire",
    dit: "La personne a demandé à WhatsApp de ne plus recevoir ce genre de message.",
  },
  130497: {
    origine: "destinataire",
    dit: "WhatsApp ne nous laisse pas écrire aux numéros de ce pays.",
  },
  // Trop de messages vers CE numéro en peu de temps : cela ne dit rien des
  // autres téléphones, et se dénoue tout seul.
  131056: {
    origine: "destinataire",
    dit: "WhatsApp limite le nombre de messages vers ce téléphone en peu de temps : celui-ci repartira dans quelques minutes.",
    attendreS: 300,
  },

  // ── Notre compte chez Meta ────────────────────────────────────────────────
  10: service("permission refusée : l'application ou le jeton n'a pas l'accès voulu"),
  190: service("jeton d'accès expiré ou révoqué"),
  368: service("compte restreint par Meta pour infraction à ses règles"),
  131005: service("accès refusé : permission retirée au jeton"),
  131031: service("compte WhatsApp Business verrouillé par Meta"),
  131042: service("moyen de paiement du compte WhatsApp Business refusé ou absent"),
  131045: service("numéro expéditeur non enregistré auprès de WhatsApp"),
  133010: service("numéro expéditeur non enregistré auprès de WhatsApp"),
  // Celui-ci ne figure pas sur la page relue : c'est le refus connu d'une
  // application encore « en développement », qui n'écrit qu'aux numéros déclarés.
  131030: service("numéro d'essai : le destinataire n'est pas dans la liste autorisée (application encore en développement)"),
  131047: service("réponse libre envoyée plus de vingt-quatre heures après le message de la personne"),
  131048: service("Meta limite nos envois : trop de messages signalés comme indésirables", 600),
  131049: service("Meta a retenu le message pour ne pas trop solliciter la personne (la catégorie du modèle est à vérifier)"),
  130472: service("message non remis : le numéro fait partie d'une expérience de Meta"),
  132000: service("le modèle n'a pas le nombre d'emplacements attendu"),
  132001: service("modèle introuvable dans cette langue, ou pas encore approuvé par Meta"),
  132005: service("texte trop long une fois les emplacements remplis"),
  132012: service("emplacement du modèle mal formé"),
  132015: service("modèle suspendu par Meta pour mauvaise qualité"),
  132016: service("modèle désactivé par Meta"),

  // ── Trop d'envois à la fois ───────────────────────────────────────────────
  4: service("trop d'appels à l'API de Meta", 120),
  80007: service("trop d'appels pour ce compte WhatsApp Business", 120),
  130429: service("débit d'envoi dépassé", 60),
};

/** Ce que voit le Dirigeant quand le refus vient de chez nous : le fait, sans promesse. */
const suspendu = (code: number | null) =>
  `L'envoi par WhatsApp est suspendu de notre côté${code === null ? "" : ` (code ${code})`} : ce n'est ni votre réglage, ni ce téléphone. Vos autres salons ne sont pas touchés.`;

/**
 * Le verdict d'une erreur de Meta — celle d'une réponse à un envoi, ou celle
 * qu'un état de remise rapporte plus tard.
 */
export function jugerErreur(code: number | null, o: { statut?: number; attendreS?: number | null } = {}): VerdictWhatsApp {
  // Les permissions (200 à 299) forment une plage : aucune n'est la faute d'un téléphone.
  const cas =
    code !== null && code >= 200 && code <= 299
      ? service("permission refusée par Meta")
      : code !== null
        ? PAR_CODE[code]
        : undefined;

  if (cas?.origine === "destinataire") {
    return { succes: false, detail: cas.dit, definitif: cas.definitif === true, attendreS: cas.attendreS ?? null, origine: "destinataire", code };
  }

  const cause =
    cas?.dit ??
    (code !== null
      ? `code d'erreur ${code}, absent de notre table`
      : o.statut === 429
        ? "trop d'appels (réponse 429)"
        : o.statut !== undefined && o.statut >= 500
          ? `Meta indisponible (réponse ${o.statut})`
          : o.statut !== undefined
            ? `réponse ${o.statut} sans code d'erreur lisible`
            : "aucune réponse de Meta");

  return {
    succes: false,
    detail: suspendu(code),
    definitif: false,
    attendreS: cas?.attendreS ?? (o.statut === 429 ? Math.min(o.attendreS ?? 120, 900) : null),
    origine: "service",
    code,
    cause,
  };
}

/** Ce que Meta rend d'un envoi : `{"messages":[{"id":"wamid…"}]}`, ou `{"error":{"code":…}}`. */
interface CorpsGraph {
  messages?: Array<{ id?: unknown; message_status?: unknown }>;
  error?: { code?: unknown };
}

/** Le verdict d'une réponse de l'API à un envoi. */
export function jugerEnvoi(reponse: { statut: number; corps: string; attendreS?: number | null }): VerdictWhatsApp {
  let lu: CorpsGraph = {};
  try {
    const brut = JSON.parse(reponse.corps) as unknown;
    if (typeof brut === "object" && brut !== null) lu = brut as CorpsGraph;
  } catch {
    // Pas du JSON : une page d'erreur d'un intermédiaire. Jugé sur le statut seul.
  }

  if (reponse.statut >= 200 && reponse.statut < 300) {
    const message = Array.isArray(lu.messages) ? lu.messages[0] : undefined;
    const wamid = typeof message?.id === "string" && message.id.length > 0 && message.id.length <= 200 ? message.id : null;
    if (wamid) {
      // ⚠️  « Accepté » n'est PAS « remis » : WhatsApp répond dès qu'il a pris le
      //     message, et dit PLUS TARD — par une notification — s'il est arrivé.
      //     La phrase ne promet donc que ce qui est su ; c'est l'état de remise
      //     qui la remplacera par « remis sur le téléphone ».
      const etat = typeof message?.message_status === "string" && message.message_status !== "accepted" ? message.message_status : null;
      return {
        succes: true,
        detail: etat ? `WhatsApp a pris le message (état : ${etat.slice(0, 40)}).` : "WhatsApp a accepté le message.",
        definitif: false,
        attendreS: null,
        origine: "destinataire",
        code: null,
        wamid,
      };
    }
    // Un succès sans identifiant de message : on ne saurait jamais s'il est
    // arrivé. Ce n'est pas la réponse que la documentation décrit.
    return { ...jugerErreur(null, { statut: reponse.statut }), cause: "réponse de Meta sans identifiant de message" };
  }

  const code = typeof lu.error?.code === "number" && Number.isInteger(lu.error.code) ? lu.error.code : null;
  return jugerErreur(code, { statut: reponse.statut, attendreS: reponse.attendreS });
}

/** L'envoi n'a pas pu partir du tout (réseau, délai) : jamais la faute d'un téléphone. */
export function jugerInjoignable(motif: string): VerdictWhatsApp {
  return { ...jugerErreur(null), cause: `Meta injoignable (${motif})`, attendreS: 120 };
}

/** Le plafond du mois est atteint, ou la fonction est fermée à l'espace : rien n'est tenté. */
export function jugerLimite(detail: string): VerdictWhatsApp {
  return { succes: false, detail, definitif: false, attendreS: null, origine: "limite", code: null };
}
