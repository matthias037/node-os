import "server-only";

import { adresseSure } from "@/lib/microsoft365/courrier";

/**
 * Lire la boîte de réception d'une boîte Microsoft 365 : ce qu'on demande à
 * Microsoft, et ce qu'on retient de ce qu'il répond.
 *
 * ── Le sens inverse de `courrier.ts` ────────────────────────────────────────
 *
 * `courrier.ts` compose un message et le remet à Microsoft. Ici, tout vient de
 * l'extérieur : l'objet, le texte, les adresses et les noms de fichiers d'un
 * message reçu sont écrits par un INCONNU. Rien de ce module ne les croit sur
 * parole :
 *
 *   • une adresse n'est gardée que si elle a la forme d'une adresse — Frappe
 *     refuse le message entier pour une seule copie mal formée (mesuré le
 *     08/10/2026 : `InvalidEmailAddressError`), et une adresse interne
 *     d'Exchange (« /O=EXCHANGELABS/… ») n'en est pas une ;
 *   • un objet tient sur UNE ligne, sans caractère de commande ;
 *   • un texte démesuré est coupé, et le dit.
 *
 * ── La boîte de réception, et elle seule ───────────────────────────────────
 *
 * Ni les brouillons, ni les éléments envoyés, ni les autres dossiers : ce que
 * NØDE OS relève d'une boîte par mot de passe, c'est sa boîte de réception
 * (`lib/mail/comptes.ts`). Une boîte Microsoft 365 est relevée pareil.
 *
 * ⚠️  Écrit contre la documentation de Microsoft Graph (`message`, `list
 *     messages`, `attachment`) et éprouvé contre un double. Jamais vu lire une
 *     vraie boîte : `ops/RECEPTION-MICROSOFT-365.md` dit comment l'éprouver.
 */

/** La seule autorisation que cette lecture demande. */
export const PORTEE_LECTURE = "Mail.Read";

/** Combien de messages par page. Chacun arrive avec son texte : une page reste légère. */
export const TAILLE_DE_PAGE = 10;

/** Les champs demandés — ni les catégories, ni les indicateurs, ni l'importance : ce qu'on copie, et rien d'autre. */
export const CHAMPS_MESSAGE =
  "id,internetMessageId,subject,from,sender,toRecipients,ccRecipients,receivedDateTime,hasAttachments,isDraft,body,internetMessageHeaders";

const DOSSIER = "/me/mailFolders/inbox/messages";

/** Microsoft écrit ses dates à la seconde, sans décimales : on les lui écrit de même. */
const dateGraph = (instant: number) => new Date(instant).toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * Les messages reçus à partir d'un instant, du plus ancien au plus récent.
 *
 * ⚠️  « À partir de », borne INCLUSE (`ge`) : deux messages reçus à la même
 *     seconde ne doivent pas se départager par chance. Le prix — le dernier
 *     message traité revient à chaque passe — est payé par la reconnaissance
 *     de ce qui est déjà copié (`lib/mail/releve.ts`).
 */
export function cheminDesMessages(depuis: number, taille: number = TAILLE_DE_PAGE): string {
  return (
    `${DOSSIER}?$filter=${encodeURIComponent(`receivedDateTime ge ${dateGraph(depuis)}`)}` +
    `&$orderby=${encodeURIComponent("receivedDateTime asc")}&$top=${taille}&$select=${CHAMPS_MESSAGE}`
  );
}

/**
 * De quoi savoir d'où partir : la date du N-ième message le plus récent.
 *
 * Une boîte par mot de passe remonte ses cent derniers messages à la première
 * relève (`initial_sync_count`, `lib/mail/comptes.ts`). Une boîte Microsoft 365
 * fait de même : ni une boîte vide le premier jour, ni dix ans de courrier.
 */
export const PREMIERS_MESSAGES = 100;
export const cheminDuPlusAncienACopier = (rang: number = PREMIERS_MESSAGES): string =>
  `${DOSSIER}?$orderby=${encodeURIComponent("receivedDateTime desc")}&$top=1&$skip=${Math.max(0, rang - 1)}&$select=receivedDateTime`;

/** L'instant d'où part la première relève — 0 si la boîte compte moins de messages que ce qu'on remonte. */
export function instantDeDepart(corps: unknown): number {
  const lignes = (corps as { value?: unknown } | null)?.value;
  const premiere = Array.isArray(lignes) ? (lignes[0] as { receivedDateTime?: unknown } | undefined) : undefined;
  const instant = typeof premiere?.receivedDateTime === "string" ? Date.parse(premiere.receivedDateTime) : NaN;
  return Number.isFinite(instant) ? instant : 0;
}

/**
 * Ce que le SURVOL demande : de quoi reconnaître un message, et savoir de qui
 * il vient. Ni son texte, ni ses en-têtes — cinq cents lignes ainsi pèsent
 * moins qu'une page de messages entiers.
 */
export const CHAMPS_DU_SURVOL = "id,internetMessageId,receivedDateTime,isDraft,from,sender";
export const TAILLE_DU_SURVOL = 100;

/**
 * Les messages reçus à partir d'un instant, du plus RÉCENT au plus ancien, sans
 * leur texte : le rattrapage (`lib/mail/releve.ts`).
 *
 * Du plus récent d'abord : si la boîte en a reçu plus qu'il n'en survole, c'est
 * la partie la plus ancienne de la fenêtre qui lui échappe — pas le courrier
 * d'hier.
 */
export function cheminDuSurvol(depuis: number, taille: number = TAILLE_DU_SURVOL): string {
  return (
    `${DOSSIER}?$filter=${encodeURIComponent(`receivedDateTime ge ${dateGraph(depuis)}`)}` +
    `&$orderby=${encodeURIComponent("receivedDateTime desc")}&$top=${taille}&$select=${CHAMPS_DU_SURVOL}`
  );
}

/** Un identifiant de Microsoft dans un chemin : jamais tel quel, il porte des « / » et des « = ». */
const dansLeChemin = (id: string) => encodeURIComponent(id);

/** UN message, avec tout ce qu'on en copie. */
export const cheminDUnMessage = (message: string): string => `/me/messages/${dansLeChemin(message)}?$select=${CHAMPS_MESSAGE}`;

export const cheminDesPieces = (message: string): string =>
  `/me/messages/${dansLeChemin(message)}/attachments?$select=id,name,contentType,size,isInline&$top=50`;

export const cheminDUnePiece = (message: string, piece: string): string =>
  `/me/messages/${dansLeChemin(message)}/attachments/${dansLeChemin(piece)}`;

// ─────────────────────────────────────────────────────────────────────────────
// Ce qu'un message devient chez nous
// ─────────────────────────────────────────────────────────────────────────────

export interface MessageRecu {
  /** L'identifiant du message chez Microsoft — immuable (`IdType="ImmutableId"`). */
  id: string;
  /** Son `Message-ID`, sans chevrons — tel que Frappe le garde. C'est lui qui reconnaît un message déjà copié. */
  identifiant: string;
  /** L'instant de sa réception chez Microsoft. */
  recuLe: number;
  objet: string;
  /** L'adresse de l'expéditeur — vide si Microsoft n'en donne pas une qui en soit une. */
  expediteur: string;
  expediteurNom: string | null;
  destinataires: string[];
  copies: string[];
  /** Le texte mis en forme, s'il y en a un. */
  html: string | null;
  /** Le texte brut, pour un message qui n'a que lui. */
  texte: string | null;
  /** Le texte dépassait ce qu'on copie : il a été coupé. */
  tronque: boolean;
  /**
   * Les messages auxquels celui-ci répond, du plus sûr au moins sûr : celui que
   * nomme `In-Reply-To`, puis ceux de `References`, le plus récent d'abord.
   */
  enReponseA: string[];
  avecPieces: boolean;
}

/** Ce qu'on copie du texte d'un message. Au-delà, il est coupé — et le message le dit. */
export const TEXTE_MAX = 500_000;
const OBJET_MAX = 400;
/** Le champ de Frappe en admet 995 (mesuré) ; un identifiant plus long n'en est pas un. */
const IDENTIFIANT_MAX = 900;

const objet = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/**
 * Une ligne de texte venue d'un tiers : sans saut de ligne ni caractère de
 * commande, et bornée. Les sauts de ligne — ceux d'Unicode compris — sont des
 * « blancs » : c'est le second remplacement qui les ramène à une espace.
 */
export function ligneSure(valeur: unknown, max: number): string {
  if (typeof valeur !== "string") return "";
  const net = valeur
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...net].slice(0, max).join("");
}

/** Une adresse au format de Microsoft (`{ emailAddress: { name, address } }`), si elle en est une. */
function adresse(v: unknown): { adresse: string; nom: string | null } | null {
  const a = objet(objet(v).emailAddress);
  const lue = typeof a.address === "string" ? a.address.trim().toLowerCase() : "";
  if (!lue || !adresseSure(lue)) return null;
  return { adresse: lue, nom: ligneSure(a.name, 140) || null };
}

const adresses = (v: unknown): string[] => [
  ...new Set((Array.isArray(v) ? v : []).map((a) => adresse(a)?.adresse).filter((a): a is string => Boolean(a))),
];

/** Les identifiants de message cités dans un en-tête (`<a@b> <c@d>`), sans chevrons. */
function identifiantsCites(valeur: unknown): string[] {
  if (typeof valeur !== "string") return [];
  return [...valeur.matchAll(/<([^<>\s]{1,900})>/g)].map((m) => m[1]);
}

/**
 * Le `Message-ID` d'un message, sans chevrons — ou, s'il n'en a pas, un
 * identifiant tiré de celui de Microsoft, qui ne peut pas être pris pour un
 * vrai (aucun `Message-ID` ne commence par ce préfixe).
 */
export const PREFIXE_SANS_IDENTIFIANT = "releve-graph:";

function identifiantDe(e: Record<string, unknown>, id: string): string {
  const brut = typeof e.internetMessageId === "string" ? e.internetMessageId.trim().replace(/^<|>$/g, "") : "";
  return brut && brut.length <= IDENTIFIANT_MAX && !/[\s<>]/.test(brut) ? brut : `${PREFIXE_SANS_IDENTIFIANT}${id}`.slice(0, IDENTIFIANT_MAX);
}

export interface PageDeMessages {
  messages: MessageRecu[];
  /** Rendus par Microsoft, mais sans identifiant ou sans date lisibles : comptés, jamais devinés. */
  illisibles: number;
  /** Écartés parce que ce ne sont pas des messages reçus (un brouillon). */
  ignores: number;
}

/** Les lignes rendues par Microsoft, ramenées à ce qu'on copie. */
export function lireMessages(lignes: readonly unknown[]): PageDeMessages {
  const messages: MessageRecu[] = [];
  let illisibles = 0;
  let ignores = 0;

  for (const ligne of lignes) {
    const e = objet(ligne);
    const id = typeof e.id === "string" && e.id.length > 0 && e.id.length <= 600 ? e.id : null;
    const recuLe = typeof e.receivedDateTime === "string" ? Date.parse(e.receivedDateTime) : NaN;
    if (!id || !Number.isFinite(recuLe)) {
      illisibles++;
      continue;
    }
    if (e.isDraft === true) {
      ignores++;
      continue;
    }

    const de = adresse(e.from) ?? adresse(e.sender);
    // Le nom reste, même sans adresse : « Service interne » vaut mieux que rien.
    const nomSeul = de ? null : ligneSure(objet(objet(e.from).emailAddress).name, 140) || null;

    const corps = objet(e.body);
    const contenu = typeof corps.content === "string" ? corps.content : "";
    const estHtml = typeof corps.contentType === "string" && corps.contentType.toLowerCase() === "html";
    const tronque = contenu.length > TEXTE_MAX;
    const garde = tronque ? contenu.slice(0, TEXTE_MAX) : contenu;

    const enTetes = (Array.isArray(e.internetMessageHeaders) ? e.internetMessageHeaders : []).map(objet);
    const enTete = (nom: string) => enTetes.find((h) => typeof h.name === "string" && h.name.toLowerCase() === nom)?.value;
    const enReponseA = [...new Set([...identifiantsCites(enTete("in-reply-to")).slice(0, 1), ...identifiantsCites(enTete("references")).reverse()])].slice(0, 8);

    messages.push({
      id,
      identifiant: identifiantDe(e, id),
      recuLe,
      objet: ligneSure(e.subject, OBJET_MAX) || "(sans objet)",
      expediteur: de?.adresse ?? "",
      expediteurNom: de?.nom ?? nomSeul,
      destinataires: adresses(e.toRecipients),
      copies: adresses(e.ccRecipients),
      html: estHtml && garde.trim() ? garde : null,
      texte: !estHtml && garde.trim() ? garde : null,
      tronque,
      enReponseA,
      avecPieces: e.hasAttachments === true,
    });
  }

  return { messages, illisibles, ignores };
}

// ─────────────────────────────────────────────────────────────────────────────
// Les pièces jointes
// ─────────────────────────────────────────────────────────────────────────────

export interface PieceRecue {
  id: string;
  nom: string;
  type: string | null;
  /** La taille annoncée par Microsoft, en octets. */
  taille: number;
  /** Une image posée DANS le texte (un logo de signature) : elle n'est pas copiée. */
  integree: boolean;
  /** Un fichier — et non un message joint ou un lien vers un stockage, qu'on ne sait pas copier. */
  fichier: boolean;
}

/** Ce que Frappe accepte d'un fichier, par défaut (mesuré : `max_file_size` absent = 10 Mo). */
export const PIECE_MAX_OCTETS = 10_000_000;
/** Au-delà, les suivantes ne sont pas copiées : un message à cent pièces n'est pas du courrier. */
export const PIECES_MAX_PAR_MESSAGE = 20;

/** Un nom de fichier venu d'un tiers : sans chemin, sans caractère de commande. Frappe le nettoie aussi ; deux fois valent mieux qu'une. */
export function nomDePieceRecue(valeur: unknown): string {
  const propre = ligneSure(valeur, 160)
    .replace(/[\\/]/g, "_")
    .replace(/["<>|:*?]/g, "")
    .replace(/^\.+/, "");
  return propre || "piece-jointe";
}

/** Un message joint, ou un lien vers un stockage : rien que l'on sache copier comme un fichier. */
const PAS_DES_FICHIERS = new Set(["#microsoft.graph.itemAttachment", "#microsoft.graph.referenceAttachment"]);

export function lirePieces(corps: unknown): PieceRecue[] {
  const lignes = objet(corps).value;
  return (Array.isArray(lignes) ? lignes : []).map(objet).flatMap((p): PieceRecue[] => {
    if (typeof p.id !== "string" || !p.id || p.id.length > 800) return [];
    const taille = Number(p.size);
    return [
      {
        id: p.id,
        nom: nomDePieceRecue(p.name),
        type: ligneSure(p.contentType, 120) || null,
        taille: Number.isFinite(taille) && taille >= 0 ? taille : 0,
        integree: p.isInline === true,
        // ⚠️  « Sauf si Microsoft dit autre chose », et non « si Microsoft dit
        //     fichier » : une pièce dont le type ne serait pas rendu passerait
        //     pour non copiable, et toutes les pièces de tous les messages
        //     seraient dites « à ouvrir dans Outlook ». Une pièce qui n'est pas
        //     un fichier n'a de toute façon pas de contenu à copier
        //     (`contenuDePiece`), et le message le dit.
        fichier: !PAS_DES_FICHIERS.has(String(p["@odata.type"] ?? "")),
      },
    ];
  });
}

/**
 * Le contenu d'une pièce, tel que Microsoft le rend : en base64. Il est remis à
 * Frappe sous cette forme, sans être décodé ici — un PDF qui traverserait une
 * chaîne de caractères en ressortirait illisible.
 *
 * `null` : ce n'est pas un fichier, ou il est vide, ou ce n'est pas du base64.
 */
export function contenuDePiece(corps: unknown): string | null {
  const brut = objet(corps).contentBytes;
  if (typeof brut !== "string" || brut.length === 0) return null;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(brut) ? brut : null;
}

/** La taille réelle d'un contenu en base64, en octets. */
export const octetsDe = (base64: string): number => Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
