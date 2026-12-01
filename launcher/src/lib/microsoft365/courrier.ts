import "server-only";

import { randomUUID } from "node:crypto";
// Le chemin complet : Node, qui exécute les tests, n'importe pas un dossier.
import MailComposer from "nodemailer/lib/mail-composer/index.js";

import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import type { Graph } from "@/lib/microsoft365/graph";

/**
 * Envoyer un e-mail depuis la boîte Microsoft 365 d'une personne.
 *
 * ── Pourquoi ce module existe ──────────────────────────────────────────────
 *
 * Microsoft a retiré l'authentification par mot de passe de ses boîtes :
 * l'IMAP et le SMTP de la messagerie n'y entrent plus. Une entreprise sous
 * Microsoft 365 ne pouvait donc envoyer NI devis, NI facture, NI relance depuis
 * NØDE OS. Ici, le message part par l'API de Microsoft, avec le jeton que la
 * personne a donné en reliant son compte (`lib/comptes-relies`).
 *
 * ── Quatre choix, et ce qui les impose ─────────────────────────────────────
 *
 *   1. LE MESSAGE EST COMPOSÉ PAR NOUS, au format MIME. La forme JSON de
 *      Microsoft n'admet pas les en-têtes `In-Reply-To` et `References` (elle
 *      ne prend que des en-têtes `x-…`) : une réponse partirait sans chaînage,
 *      et s'afficherait hors de son fil chez le client.
 *
 *   2. UN SEUL ENVOI POUR TOUS LES DESTINATAIRES. Microsoft distribue d'après
 *      les en-têtes du message, pas d'après une enveloppe : rejouer l'envoi
 *      « un par destinataire », comme le fait un serveur SMTP, livrerait
 *      autant de copies à chacun.
 *
 *   3. L'EXPÉDITEUR EST L'ADRESSE DE LA BOÎTE, ET ELLE SEULE. Microsoft
 *      refuse tout autre expéditeur (`ErrorSendAsDenied`) ; on ne le laisse
 *      pas découvrir.
 *
 *   4. UNE TAILLE PLAFONNÉE. Au-delà de quelques mégaoctets, Microsoft exige
 *      un dépôt en plusieurs fois, qui demande le droit de LIRE ET MODIFIER la
 *      boîte. Nous ne demandons que celui d'ENVOYER : un message trop lourd
 *      est donc refusé ici, avec sa taille, plutôt que là-bas, sans.
 *
 * ⚠️  Écrit contre la documentation de Microsoft Graph (`user: sendMail`,
 *     format MIME) et éprouvé contre un double. Jamais vu partir d'une vraie
 *     boîte : l'essai à l'écran existe pour cela.
 */

/** La seule autorisation que cet envoi demande. */
export const PORTEE_ENVOI = "Mail.Send";

/**
 * Le plafond du CORPS de la requête, en caractères (le MIME y est en base64).
 *
 * Microsoft annonce quatre mégaoctets par requête. On s'arrête avant : la
 * limite exacte n'est pas la même partout dans sa documentation, et un refus
 * de sa part arrive après que tout a été téléversé.
 */
export const CORPS_MAX = 3_500_000;

/**
 * Ce que ce plafond laisse aux pièces jointes, à dire à la personne.
 *
 * Une pièce est encodée deux fois en base64 — dans le message, puis le message
 * dans la requête : 1 octet en coûte 1,8.
 */
export const PIECES_MAX_OCTETS = 1_800_000;

/** Un message refusé AVANT d'être proposé à Microsoft : la phrase est pour la personne. */
export class MessageRefuse extends Error {
  code: "adresse" | "taille" | "vide";

  constructor(code: "adresse" | "taille" | "vide", message: string) {
    super(message);
    this.name = "MessageRefuse";
    this.code = code;
  }
}

export interface PieceAEnvoyer {
  nom: string;
  type: string;
  contenu: Buffer;
}

export interface MessageAEnvoyer {
  /** L'adresse de la boîte. */
  de: string;
  a: readonly string[];
  cc?: readonly string[];
  objet: string;
  html: string;
  /** La version sans mise en forme, pour les lecteurs qui n'affichent pas le HTML. */
  texte: string;
  pieces?: readonly PieceAEnvoyer[];
  /** L'identifiant du message, SANS chevrons — tel que Frappe le garde. */
  identifiant: string;
  /** Celui du message auquel on répond, sans chevrons. */
  enReponseA?: string | null;
}

// Rien qui puisse fermer un en-tête, en ouvrir un autre, ou porter un second
// destinataire : ni blanc, ni chevron, ni virgule, ni guillemet.
const ADRESSE_SURE = /^[^\s<>()[\]\\,;:"@]{1,64}@[^\s<>()[\]\\,;:"@]{1,190}\.[^\s<>()[\]\\,;:"@.]{2,}$/;

export const adresseSure = (a: string) => a.length <= 254 && ADRESSE_SURE.test(a);

const sansSautDeLigne = (t: string) => t.replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, " ").trim();

/** Un nom de fichier qui ne porte ni chemin, ni caractère de commande. */
export function nomDePiece(nom: string): string {
  const propre = sansSautDeLigne(nom)
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return propre || "piece-jointe";
}

/** Un identifiant de message neuf, au domaine de la boîte. Sans chevrons. */
export function identifiantDeMessage(adresse: string): string {
  const domaine = adresse.split("@")[1]?.toLowerCase();
  return `${randomUUID()}@${domaine && /^[a-z0-9.-]+$/.test(domaine) ? domaine : "node-os.invalid"}`;
}

const entreChevrons = (id: string) => `<${id.replace(/[<>\s]/g, "")}>`;

/** Le message, au format MIME. Refuse ce que Microsoft refuserait, mais en le disant. */
export async function composer(m: MessageAEnvoyer): Promise<Buffer> {
  if (!adresseSure(m.de)) throw new MessageRefuse("adresse", "L'adresse de la boîte d'envoi n'est pas valide.");
  const a = [...new Set(m.a.map((x) => x.trim().toLowerCase()))];
  const cc = [...new Set((m.cc ?? []).map((x) => x.trim().toLowerCase()))].filter((x) => !a.includes(x));
  if (a.length === 0) throw new MessageRefuse("vide", "Aucun destinataire valide.");
  for (const adresse of [...a, ...cc]) {
    if (!adresseSure(adresse)) throw new MessageRefuse("adresse", `L'adresse « ${adresse.slice(0, 80)} » n'est pas valide.`);
  }

  const message = new MailComposer({
    from: { name: "", address: m.de },
    to: a.map((address) => ({ name: "", address })),
    cc: cc.map((address) => ({ name: "", address })),
    subject: sansSautDeLigne(m.objet).slice(0, 250),
    html: m.html,
    text: m.texte,
    messageId: entreChevrons(m.identifiant),
    ...(m.enReponseA ? { inReplyTo: entreChevrons(m.enReponseA), references: entreChevrons(m.enReponseA) } : {}),
    attachments: (m.pieces ?? []).map((p) => ({
      filename: nomDePiece(p.nom),
      content: p.contenu,
      contentType: /^[\w.+-]+\/[\w.+-]+$/.test(p.type) ? p.type : "application/octet-stream",
      contentDisposition: "attachment" as const,
    })),
    // ⚠️  Le compositeur sait aller chercher un fichier ou une adresse quand on
    //     lui tend un chemin. Rien ici n'en tend, et il lui est interdit d'y
    //     aller : un contenu saisi ne doit jamais faire lire le disque du serveur.
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return new Promise<Buffer>((resoudre, rejeter) => {
    message.compile().build((err, mime) => (err ? rejeter(err) : resoudre(mime)));
  });
}

/** Le corps de la requête : le MIME en base64. Refuse ce qui dépasse le plafond. */
export function corpsDeRequete(mime: Buffer): string {
  const corps = mime.toString("base64");
  if (corps.length > CORPS_MAX) {
    const mo = (n: number) => (n / 1_000_000).toFixed(1).replace(".", ",");
    throw new MessageRefuse(
      "taille",
      `Ce message est trop volumineux pour partir par Microsoft 365 (${mo(mime.length)} Mo une fois composé). ` +
        `Les pièces jointes ne peuvent pas dépasser ${mo(PIECES_MAX_OCTETS)} Mo au total pour l'instant : ` +
        "allégez-les, ou envoyez un lien de partage.",
    );
  }
  return corps;
}

/**
 * Remet le message à Microsoft. Rend sans rien dire quand il l'a accepté.
 *
 * ⚠️  « Accepté » (202) veut dire PRIS EN CHARGE, pas DISTRIBUÉ : un refus du
 *     serveur du destinataire revient plus tard, sous la forme d'un message de
 *     non-remise dans la boîte de la personne — que NØDE OS ne lit pas.
 */
export async function envoyer(graph: Graph, mime: Buffer): Promise<void> {
  await graph.deposer("/me/sendMail", corpsDeRequete(mime), "text/plain");
}

/** Ce qu'un refus veut dire pour la personne, et si le message a pu partir malgré tout. */
export interface IssueDEnvoi {
  /**
   * `refuse` : rien n'est parti. `inconnue` : Microsoft n'a pas répondu, le
   * message est PEUT-ÊTRE parti — le renvoyer sans regarder ferait un doublon.
   */
  issue: "refuse" | "inconnue";
  /** Ce que la liaison a à voir là-dedans : `droit` et `jeton` se réparent en reliant de nouveau. */
  cause: "liaison" | "boite" | "message" | "attente" | "microsoft" | "nous";
  message: string;
}

const DESTINATAIRE_REFUSE = new Set(["ErrorInvalidRecipients", "ErrorInvalidRecipient", "ErrorRecipientNotFound"]);
const TROP_LOURD = new Set(["ErrorMessageSizeExceeded", "RequestEntityTooLarge", "ErrorRequestEntityTooLarge", "ErrorAttachmentSizeLimitExceeded"]);
const QUOTA_D_ENVOI = new Set(["ErrorExceededMessageLimit", "ErrorSendQuotaExceeded", "ErrorMessageSubmissionBlocked", "ErrorQuotaExceeded"]);

/**
 * La phrase à montrer, d'après la réponse de Microsoft.
 *
 * ⚠️  Jamais le texte de Microsoft lui-même : il cite des identifiants de
 *     locataire et de requête. Le CODE, lui, est sans danger, et c'est ce qui
 *     permet de retrouver la cause.
 */
export function issueDuRefus(err: unknown, adresse: string): IssueDEnvoi {
  if (err instanceof MessageRefuse) return { issue: "refuse", cause: "message", message: err.message };
  if (!(err instanceof ErreurDeFournisseur)) {
    return { issue: "refuse", cause: "nous", message: "L'envoi par Microsoft 365 a échoué de notre côté. Réessayez ; si cela se reproduit, écrivez-nous depuis le support." };
  }

  // Le code AVANT la nature : un quota d'envoi et un expéditeur refusé arrivent
  // tous deux en 403, comme une autorisation manquante — et ne se réparent pas pareil.
  if (err.code === "ErrorSendAsDenied") {
    return {
      issue: "refuse",
      cause: "boite",
      message: `Microsoft refuse d'envoyer depuis ${adresse} avec le compte relié : cette adresse n'est pas celle de sa boîte. Reliez le compte Microsoft qui possède cette adresse.`,
    };
  }
  if (QUOTA_D_ENVOI.has(err.code)) {
    return {
      issue: "refuse",
      cause: "attente",
      message: "Microsoft bloque les envois de cette boîte pour l'instant : sa limite d'envoi est atteinte. Elle se lève d'elle-même, en général le lendemain.",
    };
  }
  if (DESTINATAIRE_REFUSE.has(err.code)) {
    return { issue: "refuse", cause: "message", message: "Microsoft refuse l'une des adresses de destinataire. Vérifiez-les, puis renvoyez." };
  }
  if (TROP_LOURD.has(err.code) || err.statut === 413) {
    return { issue: "refuse", cause: "message", message: "Microsoft juge ce message trop volumineux. Allégez les pièces jointes, ou envoyez un lien de partage." };
  }

  switch (err.nature) {
    case "boite":
      return { issue: "refuse", cause: "boite", message: "Ce compte Microsoft n'a pas de boîte Exchange Online (licence sans messagerie, ou boîte hébergée ailleurs) : il ne peut pas envoyer d'e-mail." };
    case "droit":
      return {
        issue: "refuse",
        cause: "liaison",
        message:
          "Microsoft refuse l'envoi : l'autorisation d'envoyer des e-mails n'a pas été donnée à NØDE OS, ou a été retirée. Reliez de nouveau votre boîte ; si Microsoft demande une approbation, c'est à l'administrateur de votre Microsoft 365 de la donner.",
      };
    case "jeton":
      return { issue: "refuse", cause: "liaison", message: "Microsoft n'a pas reconnu la connexion de cette boîte. Réessayez ; si cela se reproduit, reliez-la de nouveau." };
    case "trop": {
      const minutes = err.attendreS ? Math.max(1, Math.ceil(err.attendreS / 60)) : null;
      return {
        issue: "refuse",
        cause: "attente",
        message: `Microsoft demande de ralentir : trop d'envois en peu de temps. Réessayez dans ${minutes ? `${minutes} minute${minutes > 1 ? "s" : ""}` : "quelques minutes"}.`,
      };
    }
    case "panne":
      // Sans réponse, ou avec une réponse d'erreur de SON côté : rien ne dit
      // que le message n'a pas été pris. Le dire, c'est éviter le doublon.
      return {
        issue: "inconnue",
        cause: "microsoft",
        message: "Microsoft n'a pas répondu comme attendu : le message est peut-être parti. Regardez vos « Éléments envoyés » dans Outlook avant de l'envoyer de nouveau.",
      };
    default:
      return {
        issue: "refuse",
        cause: "nous",
        message: `Microsoft a refusé ce message${err.code ? ` (${err.code.slice(0, 60)})` : ""}. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.`,
      };
  }
}
