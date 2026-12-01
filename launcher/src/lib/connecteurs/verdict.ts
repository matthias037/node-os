import { genreDeCanal, type GenreCanal, type GenreParAdresse } from "@/config/connecteurs";

/**
 * Ce qu'une réponse veut dire — et ce qu'on en fait.
 *
 * ── Trois issues, pas deux ──────────────────────────────────────────────────
 *
 * « Ça a marché / ça n'a pas marché » ne suffit pas, parce que les échecs ne se
 * valent pas :
 *
 *   • PASSAGER — le service est lent, saturé, en panne. On réessaiera, et le
 *     canal reste en service ;
 *   • DÉFINITIF — l'adresse n'existe plus chez le fournisseur (webhook supprimé,
 *     salon archivé). Réessayer cent fois donnera cent refus : le canal est
 *     coupé, et l'écran dit pourquoi ;
 *   • le NÔTRE — le service a refusé la FORME du message. Ce n'est ni la faute
 *     du client ni une panne ; cela se lit dans nos journaux.
 *
 * ── Les mots rendus au Dirigeant ────────────────────────────────────────────
 *
 * Chaque issue porte une phrase qu'il peut lire sans nous écrire : qui a
 * répondu quoi, et ce qu'il peut faire. Jamais le contenu du message envoyé.
 *
 * ⚠️  PUR : un statut et un début de réponse en entrée, une décision en sortie.
 */

export interface Verdict {
  succes: boolean;
  /** La phrase à montrer. */
  detail: string;
  /** L'adresse ne répondra plus jamais : couper le canal. */
  definitif: boolean;
  /** Le service demande d'attendre avant de réessayer (secondes). */
  attendreS: number | null;
}

const court = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 120);

/**
 * Ce que le service a voulu dire, sorti de son emballage.
 *
 * Google et Discord répondent en JSON (`{"error": {"message": "…"}}`,
 * `{"message": "…"}`) : recopier l'accolade et les guillemets à l'écran ne dit
 * rien à un Dirigeant. On en tire la phrase ; à défaut, le début de la réponse.
 */
function motifRendu(corps: string): string {
  try {
    const lu = JSON.parse(corps) as { message?: unknown; error?: unknown };
    const interne = typeof lu.error === "object" && lu.error !== null ? (lu.error as { message?: unknown }).message : lu.error;
    const phrase = [lu.message, interne].find((v): v is string => typeof v === "string" && v.trim() !== "");
    if (phrase) return court(phrase);
  } catch {
    // Pas du JSON : la réponse est déjà une phrase, ou un code (« invalid_payload »).
  }
  return court(corps);
}

/** Ce que disent les codes d'erreur de Slack, en clair. */
const SLACK: Record<string, { detail: string; definitif: boolean }> = {
  no_service: { detail: "Slack ne connaît plus cette adresse : le webhook a été supprimé ou désactivé.", definitif: true },
  no_service_id: { detail: "Slack ne connaît plus cette adresse : le webhook a été supprimé ou désactivé.", definitif: true },
  no_team: { detail: "Slack ne trouve plus l'espace de travail de ce webhook.", definitif: true },
  team_disabled: { detail: "L'espace de travail Slack de ce webhook a été désactivé.", definitif: true },
  invalid_token: { detail: "Slack refuse cette adresse : elle a été révoquée.", definitif: true },
  channel_not_found: { detail: "Le salon Slack visé n'existe plus.", definitif: true },
  channel_is_archived: { detail: "Le salon Slack visé a été archivé.", definitif: true },
  action_prohibited: {
    detail: "Un réglage de votre espace Slack interdit à ce webhook d'écrire dans le salon.",
    definitif: false,
  },
  posting_to_general_channel_denied: {
    detail: "Votre espace Slack réserve le salon général à certaines personnes : choisissez un autre salon.",
    definitif: false,
  },
};

export function juger(
  // ⚠️  Pas WhatsApp : ses réponses ne se jugent pas sur un statut, et un refus
  //     n'y est pas toujours celui du destinataire (`whatsapp/verdict.ts`).
  genre: GenreParAdresse,
  reponse: { statut: number; corps: string; attendreS: number | null },
): Verdict {
  const nom = genre === "webhook" ? "Le service" : (genreDeCanal(genre)?.nom ?? "Le service");
  const { statut, corps, attendreS } = reponse;

  if (statut >= 200 && statut < 300) {
    // ⚠️  Pour Teams, « accepté » n'est PAS « publié » : Microsoft répond avant
    //     que le flux n'écrive dans le canal, et ne revient jamais dire s'il a
    //     réussi. La phrase le dit telle quelle, pour ne pas promettre plus.
    const detail =
      genre === "teams"
        ? "Microsoft a accepté l'envoi ; c'est ensuite le flux Teams qui publie le message dans le canal."
        : `${nom} a bien reçu le message.`;
    return { succes: true, detail, definitif: false, attendreS: null };
  }

  if (statut >= 300 && statut < 400) {
    return {
      succes: false,
      detail: "Cette adresse renvoie vers une autre (redirection) : collez l'adresse définitive.",
      definitif: false,
      attendreS: null,
    };
  }

  if (statut === 429) {
    return {
      succes: false,
      detail: `${nom} reçoit trop de messages à la fois et demande d'attendre.`,
      definitif: false,
      attendreS: Math.min(attendreS ?? 60, 900),
    };
  }

  if (genre === "slack") {
    const connu = SLACK[corps.trim()];
    if (connu) return { succes: false, ...connu, attendreS: null };
    if (statut === 404 || statut === 410) {
      return { succes: false, detail: "Slack ne connaît plus cette adresse.", definitif: true, attendreS: null };
    }
  }

  if (genre === "discord" && (statut === 401 || statut === 403 || statut === 404)) {
    return {
      succes: false,
      detail: "Discord ne connaît plus cette adresse : le webhook a été supprimé.",
      definitif: true,
      attendreS: null,
    };
  }

  if (genre === "google_chat" && (statut === 401 || statut === 403 || statut === 404)) {
    return {
      succes: false,
      detail:
        statut === 404
          ? "Google Chat ne connaît plus cette adresse : le webhook ou l'espace a été supprimé."
          : "Google Chat refuse ce webhook : il a été supprimé, ou votre administrateur Google a désactivé les webhooks.",
      definitif: statut === 404,
      attendreS: null,
    };
  }

  if (genre === "teams") {
    const code = codeDErreur(corps);
    // Relevé le 06/10/2026 en écrivant à un flux qui n'existe pas : 401 et
    // `WorkflowNotFound`. Le flux a été supprimé — l'adresse ne répondra plus.
    if (code === "WorkflowNotFound") {
      return {
        succes: false,
        detail: "Microsoft ne connaît pas ce flux Teams : il a été supprimé, ou son adresse n'a pas été recopiée en entier.",
        definitif: true,
        attendreS: null,
      };
    }
    // ── Les deux refus de signature, et ce qu'ils veulent VRAIMENT dire ─────
    //
    // ⚠️  `DirectApiAuthorizationRequired` ne veut PAS dire « flux réservé à
    //     certaines personnes » (première lecture, fausse, corrigée le
    //     06/10/2026) : Microsoft le rend quand la signature portée par
    //     l'adresse — le « &sig=… » — est absente ou ne vaut plus. L'adresse a
    //     été tronquée au copier-coller, ou le flux a été recréé depuis.
    if (code === "DirectApiAuthorizationRequired") {
      return {
        succes: false,
        detail:
          "Microsoft refuse la signature de cette adresse : elle a été tronquée, ou le flux a été recréé depuis. Recopiez l'adresse en entier depuis Teams.",
        definitif: false,
        attendreS: null,
      };
    }
    // Ici ce n'est plus l'adresse : c'est l'organisation qui a fermé la porte.
    if (code === "DirectApiInvalidAuthorizationScheme") {
      return {
        succes: false,
        detail:
          "Votre organisation Microsoft 365 n'accepte pas qu'un flux soit déclenché par une simple adresse. Demandez à son administrateur de l'autoriser (réglage de Power Platform) ; sans cela, Teams ne peut pas recevoir nos messages.",
        definitif: false,
        attendreS: null,
      };
    }
    // Tout autre refus d'accès : on rend les mots de Microsoft, et la cause la
    // plus fréquente — un flux créé pour « certaines personnes » seulement, qui
    // exige une connexion que l'adresse seule ne donne pas.
    if (statut === 401 || statut === 403) {
      return {
        succes: false,
        detail: `Microsoft a refusé l'envoi (réponse ${statut}${corps ? ` : ${motifRendu(corps)}` : ""}). Si le flux a été créé pour certaines personnes seulement, recréez-le avec le modèle « Send webhook alerts to a channel ».`,
        definitif: false,
        attendreS: null,
      };
    }
  }

  // ⚠️  Un 404 ou un 410 d'une automatisation n'est PAS définitif. n8n répond
  //     404 tant que le scénario n'est pas activé, Make tant qu'il n'écoute
  //     pas : c'est l'état normal d'un outil qu'on est en train de régler.
  if (genre === "webhook" && (statut === 404 || statut === 410)) {
    return {
      succes: false,
      detail: `Le service a répondu ${statut} : l'adresse n'écoute pas. Dans votre outil, vérifiez que le scénario est activé et que l'adresse est celle de production, pas celle d'essai.`,
      definitif: false,
      attendreS: null,
    };
  }

  if (statut >= 500) {
    return {
      succes: false,
      detail: `${nom} est momentanément indisponible (réponse ${statut}).`,
      definitif: false,
      attendreS: null,
    };
  }

  return {
    succes: false,
    detail: `${nom} a refusé le message (réponse ${statut}${corps ? ` : ${motifRendu(corps)}` : ""}).`,
    definitif: false,
    attendreS: null,
  };
}

/** Le code d'erreur d'une réponse de Microsoft (`{"error": {"code": "…"}}`), ou une chaîne vide. */
function codeDErreur(corps: string): string {
  try {
    const lu = JSON.parse(corps) as { error?: { code?: unknown } };
    return typeof lu.error?.code === "string" ? lu.error.code : "";
  } catch {
    return "";
  }
}

/** L'envoi n'a pas pu partir : la phrase qui le dit. */
export function jugerImpossible(motif: string): Verdict {
  const details: Record<string, string> = {
    adresse_interne: "Cette adresse désigne une machine de réseau interne : NØDE OS ne peut joindre qu'un service accessible depuis Internet.",
    certificat: "Le certificat de sécurité de ce service n'est pas valide : la connexion a été refusée.",
    delai: "Le service n'a pas répondu à temps.",
    injoignable: "Le service n'a pas pu être joint : l'adresse n'existe pas, ou il est arrêté.",
    adresse: "L'adresse enregistrée n'est plus lisible.",
  };
  return {
    succes: false,
    detail: details[motif] ?? details.injoignable,
    definitif: false,
    attendreS: null,
  };
}

/**
 * Quand réessayer, et quand renoncer.
 *
 * ── Un salon et une automatisation n'attendent pas la même chose ────────────
 *
 * « Affaire gagnée », annoncé six heures après, n'est plus une nouvelle : pour
 * un salon, on renonce au bout d'une demi-heure. Une automatisation, elle,
 * alimente une comptabilité ou un tableur — une ligne en retard vaut mieux
 * qu'une ligne manquante : on insiste une journée.
 *
 * Un téléphone prévenu par WhatsApp suit le rythme d'un salon : c'est une
 * nouvelle, pas une ligne de comptabilité.
 *
 * @param tentatives Le nombre d'envois DÉJÀ tentés, celui-ci compris.
 * @returns Le délai avant le prochain essai en secondes, ou `null` pour renoncer.
 */
export function prochainEssai(genre: GenreCanal, tentatives: number, attendreS: number | null): number | null {
  const paliers = genre === "webhook" ? [120, 600, 1800, 7200, 21600, 43200] : [120, 600, 1200];
  if (tentatives > paliers.length) return null;
  return Math.max(paliers[tentatives - 1] ?? 120, attendreS ?? 0);
}

/** Un canal qui ne répond plus à rien depuis trois jours est coupé — et l'écran le dit. */
export function aCouper(o: { echecsDeSuite: number; dernierSuccesLe: Date | null; creeLe: Date; maintenant: Date }): boolean {
  const reference = o.dernierSuccesLe ?? o.creeLe;
  return o.echecsDeSuite >= 12 && o.maintenant.getTime() - reference.getTime() > 72 * 3600 * 1000;
}
