import type { ReponseBrute, Transport } from "@/lib/microsoft365/graph";

import { lireMime, type MessageLu } from "./lire-mime";

/**
 * Un faux Microsoft Graph, en mémoire : les calendriers et les événements d'UNE
 * boîte, derrière les mêmes adresses que le vrai.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LE VRAI RÉPOND AINSI. Il dit ce que nous avons
 *     compris de la documentation de Microsoft (relevée le 06/10/2026), et sert
 *     à éprouver NOTRE logique : la pagination, la marque, la reprise après une
 *     coupure, le traitement des refus. Ce que le vrai fait réellement se
 *     constate sur un vrai compte (`ops/essai-microsoft365.sh`).
 *
 * Les formes des refus, elles, sont les vraies : relevées sur le service le
 * même jour, sans jeton puis avec un jeton inventé.
 */

export interface EvenementFaux {
  id: string;
  calendrier: string;
  corps: Record<string, unknown>;
}

export interface FauxGraph {
  transport: Transport;
  calendriers: Map<string, { name: string; canEdit: boolean }>;
  evenements: Map<string, EvenementFaux>;
  /** Chaque appel reçu, dans l'ordre : « POST /me/calendars ». */
  journal: string[];
  /** La prochaine réponse est celle-ci, quoi qu'on demande. S'empile. */
  forcer: (reponse: ReponseBrute, si?: (appel: string) => boolean) => void;
  /** La marque d'un événement, telle que nous l'avons écrite. */
  marqueDe: (id: string) => string | null;
  /** Les messages que Microsoft a acceptés, relus par un lecteur MIME indépendant. */
  envoyes: MessageLu[];
  /** La boîte de réception du compte : on y pose ce que la relève doit trouver. */
  recus: MessageRecuFaux[];
}

/** Une pièce jointe, telle que Graph la décrit. `contentBytes` n'est rendu qu'à la lecture de la pièce elle-même. */
export interface PieceFausse {
  id: string;
  name: string;
  contentType?: string;
  size: number;
  isInline?: boolean;
  /** `#microsoft.graph.fileAttachment` par défaut. */
  "@odata.type"?: string;
  contentBytes?: string;
}

/** Un message de la boîte de réception, sous les noms de Graph. */
export interface MessageRecuFaux {
  id: string;
  internetMessageId?: string;
  subject?: unknown;
  from?: unknown;
  sender?: unknown;
  toRecipients?: unknown;
  ccRecipients?: unknown;
  receivedDateTime: unknown;
  hasAttachments?: boolean;
  isDraft?: boolean;
  body?: { contentType: string; content: string };
  internetMessageHeaders?: Array<{ name: string; value: string }>;
  /** Ses pièces jointes — lues par un autre appel, jamais avec le message. */
  pieces?: PieceFausse[];
}

const T0_RECUS = Date.parse("2026-10-06T07:00:00Z");

/** Le n-ième message d'une boîte d'essai : reçu `n` minutes après 9 h, heure de Paris, le 6 octobre 2026. */
export function messageRecu(n: number, plus: Partial<MessageRecuFaux> = {}): MessageRecuFaux {
  return {
    id: `AAMk-${String(n).padStart(4, "0")}`,
    internetMessageId: `<message-${n}@menuiserie-martin.fr>`,
    subject: `Message ${n}`,
    from: { emailAddress: { name: "Claire Martin", address: "claire@menuiserie-martin.fr" } },
    toRecipients: [{ emailAddress: { name: "Paul Durand", address: "paul.durand@atelier-essai.fr" } }],
    ccRecipients: [],
    receivedDateTime: new Date(T0_RECUS + n * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    hasAttachments: false,
    isDraft: false,
    body: { contentType: "html", content: `<p>Bonjour, message ${n}.</p>` },
    internetMessageHeaders: [{ name: "Received", value: "from mail.example by mx.example" }],
    ...plus,
  };
}

const refus = (statut: number, code: string, message: string): ReponseBrute => ({
  statut,
  corps: { error: { code, message, innerError: { date: "2026-10-06T12:01:11", "request-id": "0152da1e" } } },
  attendreS: null,
});

/** La réponse RÉELLE de Graph à un jeton qu'il ne peut pas lire (relevée le 06/10/2026). */
export const JETON_REFUSE = refus(
  401,
  "InvalidAuthenticationToken",
  "Protocol 'Bearer' failed to validate because The token could not be read.",
);
export const INTROUVABLE = refus(404, "ErrorItemNotFound", "The specified object was not found in the store.");
export const SANS_BOITE = refus(
  404,
  "MailboxNotEnabledForRESTAPI",
  "The mailbox is either inactive, soft-deleted, or is hosted on-premise.",
);
export const ACCES_REFUSE = refus(403, "ErrorAccessDenied", "Access is denied. Check credentials and try again.");

// ── Les refus de l'envoi d'e-mails ─────────────────────────────────────────
//
// ⚠️  Ceux-ci viennent de la DOCUMENTATION de Microsoft (`user: sendMail`), pas
//     d'un relevé : sans boîte Microsoft 365 à nous, aucun n'a pu être provoqué.
export const EXPEDITEUR_REFUSE = refus(
  403,
  "ErrorSendAsDenied",
  "The user account which was used to submit this request does not have the right to send mail on behalf of the specified sending account.",
);
export const MIME_ILLISIBLE = refus(400, "ErrorMimeContentInvalidBase64String", "Invalid base64 string for MIME content.");
export const SANS_DESTINATAIRE = refus(400, "ErrorInvalidRecipients", "At least one recipient isn't valid.");
export const TROP_LOURD = refus(413, "RequestEntityTooLarge", "The request is larger than the maximum allowed size.");
export const QUOTA_D_ENVOI = refus(403, "ErrorExceededMessageLimit", "Cannot send mail. The message limit has been exceeded.");

/** Ce que Graph accepte dans une requête qui n'ouvre pas de dépôt en plusieurs fois. */
const REQUETE_MAX = 4 * 1024 * 1024;

export function fauxGraph(
  o: {
    jeton?: string;
    pageDe?: number;
    /** L'adresse de la boîte du compte. `null` : un compte SANS boîte Exchange Online. */
    boite?: string | null;
    /** L'identifiant de connexion, quand il n'est pas l'adresse de la boîte. */
    identifiant?: string;
    /**
     * Un compte PERSONNEL (outlook.com) : Graph rend `mail` vide, et l'adresse
     * dans `userPrincipalName` — d'après la documentation et les réponses
     * publiées, jamais relevé sur un vrai compte.
     */
    personnel?: boolean;
    peutEnvoyer?: boolean;
    /** `false` : l'autorisation de LIRE la boîte n'a pas été donnée (`Mail.Read`). */
    peutLire?: boolean;
  } = {},
): FauxGraph {
  const jeton = o.jeton ?? "jeton-valide";
  /** L'adresse de LA boîte de ce compte : Microsoft n'envoie que depuis elle. */
  const boite = o.boite === null ? null : (o.boite ?? "paul.durand@atelier-essai.fr").toLowerCase();
  const envoyes: MessageLu[] = [];
  const recus: MessageRecuFaux[] = [];
  const pageDe = o.pageDe ?? 100;
  const calendriers = new Map<string, { name: string; canEdit: boolean }>();
  const evenements = new Map<string, EvenementFaux>();
  const transactions = new Map<string, string>();
  const journal: string[] = [];
  const forces: Array<{ reponse: ReponseBrute; si?: (appel: string) => boolean }> = [];
  let compteur = 0;
  const neuf = (prefixe: string) => `${prefixe}-${String(++compteur).padStart(4, "0")}`;

  const marqueDe = (id: string): string | null => {
    const props = evenements.get(id)?.corps.singleValueExtendedProperties as Array<{ id: string; value: string }> | undefined;
    return props?.[0]?.value ?? null;
  };

  const transport: Transport = async ({ methode, adresse, enTetes, corps: recuBrut }) => {
    // Ce faux Graph ne connaît que l'agenda et le courrier : leurs corps sont du
    // texte. Les octets d'un fichier vont au faux OneDrive (`faux-stockages.ts`).
    const corps = typeof recuBrut === "string" ? recuBrut : undefined;
    const url = new URL(adresse);
    const chemin = decodeURIComponent(url.pathname.replace(/^\/v1\.0/, ""));
    const appel = `${methode} ${chemin}`;
    journal.push(appel);

    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;

    if (enTetes.Authorization !== `Bearer ${jeton}`) return JETON_REFUSE;
    // L'identifiant doit rester stable quand un événement change de calendrier.
    if (enTetes.Prefer !== 'IdType="ImmutableId"') return refus(400, "BadRequest", "ImmutableId attendu par cet essai.");

    // ── Qui suis-je : l'adresse de la boîte, et l'identifiant de connexion ──
    // Deux valeurs distinctes chez Microsoft, et seule la première envoie.
    if (chemin === "/me" && methode === "GET") {
      return {
        statut: 200,
        corps: { mail: o.personnel ? null : boite, userPrincipalName: o.identifiant ?? boite ?? "sans.boite@atelier-essai.onmicrosoft.com" },
        attendreS: null,
      };
    }

    // ── L'envoi d'un message au format MIME ──────────────────────────────
    // Le corps est du base64 sous `text/plain` — pas du JSON, d'où sa place
    // AVANT la lecture JSON ci-dessous.
    if (chemin === "/me/sendMail" && methode === "POST") {
      if (boite === null) return SANS_BOITE;
      if (o.peutEnvoyer === false) return ACCES_REFUSE;
      if (enTetes["Content-Type"] !== "text/plain") return refus(400, "BadRequest", "Cet essai n'attend que le format MIME.");
      const recu = corps ?? "";
      if (recu.length > REQUETE_MAX) return TROP_LOURD;
      if (!recu || !/^[A-Za-z0-9+/]+={0,2}$/.test(recu)) return MIME_ILLISIBLE;
      const message = lireMime(Buffer.from(recu, "base64"));
      // Un seul expéditeur, et c'est la boîte du compte.
      if (message.de.length !== 1 || message.de[0] !== boite) return EXPEDITEUR_REFUSE;
      if (message.a.length + message.cc.length + message.cci.length === 0) return SANS_DESTINATAIRE;
      envoyes.push(message);
      return { statut: 202, corps: null, attendreS: null };
    }

    const lu = corps ? (JSON.parse(corps) as Record<string, unknown>) : {};
    const ok = (statut: number, c: unknown): ReponseBrute => ({ statut, corps: c, attendreS: null });

    if (chemin === "/me/calendars") {
      if (methode === "GET") {
        return ok(200, { value: [...calendriers].map(([id, c]) => ({ id, name: c.name, canEdit: c.canEdit })) });
      }
      if (methode === "POST") {
        const name = String(lu.name ?? "");
        if ([...calendriers.values()].some((c) => c.name === name)) {
          return refus(409, "ErrorFolderExists", "A folder with the specified name already exists.");
        }
        const id = neuf("cal");
        calendriers.set(id, { name, canEdit: true });
        return ok(201, { id, name, canEdit: true });
      }
    }

    const unCalendrier = /^\/me\/calendars\/([^/]+)$/.exec(chemin);
    if (unCalendrier && methode === "GET") {
      const c = calendriers.get(unCalendrier[1]);
      return c ? ok(200, { id: unCalendrier[1] }) : INTROUVABLE;
    }
    if (unCalendrier && methode === "DELETE") {
      if (!calendriers.delete(unCalendrier[1])) return INTROUVABLE;
      for (const [id, e] of evenements) if (e.calendrier === unCalendrier[1]) evenements.delete(id);
      return ok(204, null);
    }

    const deCalendrier = /^\/me\/calendars\/([^/]+)\/events$/.exec(chemin);
    if (deCalendrier) {
      const calendrier = deCalendrier[1];
      if (!calendriers.has(calendrier)) return INTROUVABLE;

      if (methode === "POST") {
        const transaction = typeof lu.transactionId === "string" ? lu.transactionId : null;
        // Rejouée avec le même numéro, la création rend l'événement déjà créé.
        const deja = transaction ? transactions.get(transaction) : undefined;
        if (deja && evenements.has(deja)) return ok(201, { id: deja, ...evenements.get(deja)!.corps });
        const id = neuf("evt");
        evenements.set(id, { id, calendrier, corps: lu });
        if (transaction) transactions.set(transaction, id);
        return ok(201, { id, ...lu, changeKey: `ck-${id}` });
      }

      if (methode === "GET") {
        let tous = [...evenements.values()].filter((e) => e.calendrier === calendrier);
        const filtre = url.searchParams.get("$filter");
        if (filtre) {
          const m = /^singleValueExtendedProperties\/Any\(ep: ep\/id eq '(.+?)' and ep\/value eq '((?:[^']|'')*)'\)$/.exec(filtre);
          if (!m) return refus(400, "BadRequest", `Filtre non compris par cet essai : ${filtre}`);
          const [, propriete, valeur] = m;
          tous = tous.filter((e) =>
            (e.corps.singleValueExtendedProperties as Array<{ id: string; value: string }> | undefined)?.some(
              (p) => p.id === propriete && p.value === valeur.replace(/''/g, "'"),
            ),
          );
        }
        const expand = url.searchParams.get("$expand");
        const voulue = expand ? /^singleValueExtendedProperties\(\$filter=id eq '(.+)'\)$/.exec(expand)?.[1] : null;
        if (expand && !voulue) return refus(400, "BadRequest", `Développement non compris par cet essai : ${expand}`);

        const saut = Number(url.searchParams.get("$skip") ?? 0);
        const haut = Math.min(Number(url.searchParams.get("$top") ?? pageDe), pageDe);
        const page = tous.slice(saut, saut + haut).map((e) => {
          const props = (e.corps.singleValueExtendedProperties as Array<{ id: string; value: string }> | undefined)?.filter(
            (p) => p.id === voulue,
          );
          // Comme le vrai : la propriété n'apparaît que sur les événements qui la portent.
          return props && props.length > 0 ? { id: e.id, singleValueExtendedProperties: props } : { id: e.id };
        });
        const suite = new URL(adresse);
        suite.searchParams.set("$skip", String(saut + haut));
        return ok(200, saut + haut < tous.length ? { value: page, "@odata.nextLink": suite.toString() } : { value: page });
      }
    }

    // ── La boîte de réception, en LECTURE ────────────────────────────────
    //
    // ⚠️  Écrit d'après la documentation de Graph (`list messages`,
    //     `attachment`), pas d'après un relevé : aucune vraie boîte n'a été lue.
    //     Trois règles de Graph y sont tenues, parce que ce sont elles qui font
    //     échouer une requête écrite de mémoire :
    //       • une date dans un filtre s'écrit SANS guillemets, à la seconde ;
    //       • ce qui est filtré doit être trié, sur le même champ d'abord
    //         (sinon « InefficientFilter ») ;
    //       • un champ non demandé n'est pas rendu — les en-têtes en particulier.
    if (chemin === "/me/mailFolders/inbox/messages" && methode === "GET") {
      if (boite === null) return SANS_BOITE;
      if (o.peutLire === false) return ACCES_REFUSE;
      const filtre = url.searchParams.get("$filter");
      const tri = url.searchParams.get("$orderby");
      if (tri !== "receivedDateTime asc" && tri !== "receivedDateTime desc") {
        return refus(400, filtre ? "InefficientFilter" : "BadRequest", `Tri non compris par cet essai : ${tri}`);
      }
      // Seuls les messages DATÉS se trient : un message sans date lisible reste en tête, comme une valeur nulle.
      const instant = (m: MessageRecuFaux) => (typeof m.receivedDateTime === "string" ? Date.parse(m.receivedDateTime) : NaN);
      let tous = [...recus];
      if (filtre) {
        const m = /^receivedDateTime ge (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/.exec(filtre);
        if (!m) return refus(400, "BadRequest", `Filtre non compris par cet essai : ${filtre}`);
        const borne = Date.parse(m[1]);
        tous = tous.filter((x) => !(instant(x) < borne));
      }
      const sens = tri.endsWith("asc") ? 1 : -1;
      tous.sort((a, b2) => sens * ((Number.isFinite(instant(a)) ? instant(a) : -Infinity) - (Number.isFinite(instant(b2)) ? instant(b2) : -Infinity)));

      const voulus = (url.searchParams.get("$select") ?? "").split(",").filter(Boolean);
      const saut = Number(url.searchParams.get("$skip") ?? 0);
      const haut = Math.min(Number(url.searchParams.get("$top") ?? 10), pageDe);
      const page = tous.slice(saut, saut + haut).map((m) => {
        const rendu: Record<string, unknown> = { "@odata.etag": `W/"${m.id}"`, id: m.id };
        // Comme le vrai : sans `$select`, tout sauf les en-têtes ; avec, ce qui est demandé et rien d'autre.
        const champs = voulus.length > 0 ? voulus : Object.keys(m).filter((c) => c !== "internetMessageHeaders");
        for (const c of champs) if (c !== "pieces" && c in m) rendu[c] = (m as unknown as Record<string, unknown>)[c];
        return rendu;
      });
      const suite = new URL(adresse);
      suite.searchParams.set("$skip", String(saut + haut));
      return { statut: 200, corps: saut + haut < tous.length ? { value: page, "@odata.nextLink": suite.toString() } : { value: page }, attendreS: null };
    }

    // Un message seul, où qu'il soit dans la boîte — avec ce qui est demandé, et rien d'autre.
    const unMessage = /^\/me\/messages\/([^/]+)$/.exec(chemin);
    if (unMessage && methode === "GET") {
      if (o.peutLire === false) return ACCES_REFUSE;
      const m = recus.find((x) => x.id === unMessage[1]);
      if (!m) return INTROUVABLE;
      const voulus = (url.searchParams.get("$select") ?? "").split(",").filter(Boolean);
      const champs = voulus.length > 0 ? voulus : Object.keys(m).filter((c) => c !== "internetMessageHeaders");
      const rendu: Record<string, unknown> = { "@odata.etag": `W/"${m.id}"`, id: m.id };
      for (const c of champs) if (c !== "pieces" && c in m) rendu[c] = (m as unknown as Record<string, unknown>)[c];
      return { statut: 200, corps: rendu, attendreS: null };
    }

    const lesPieces = /^\/me\/messages\/([^/]+)\/attachments(?:\/([^/]+))?$/.exec(chemin);
    if (lesPieces && methode === "GET") {
      if (o.peutLire === false) return ACCES_REFUSE;
      const m = recus.find((x) => x.id === lesPieces[1]);
      if (!m) return INTROUVABLE;
      const type = (p: PieceFausse) => p["@odata.type"] ?? "#microsoft.graph.fileAttachment";
      if (lesPieces[2] === undefined) {
        const voulus = (url.searchParams.get("$select") ?? "id,name,contentType,size,isInline").split(",");
        return {
          statut: 200,
          corps: {
            value: (m.pieces ?? []).map((p) => ({
              "@odata.type": type(p),
              ...Object.fromEntries(voulus.filter((c) => c in p && c !== "contentBytes").map((c) => [c, (p as unknown as Record<string, unknown>)[c]])),
            })),
          },
          attendreS: null,
        };
      }
      const p = (m.pieces ?? []).find((x) => x.id === lesPieces[2]);
      if (!p) return INTROUVABLE;
      // Le contenu n'existe que pour un FICHIER : un message joint ou un lien n'en ont pas.
      const { contentBytes, ...reste } = p;
      return {
        statut: 200,
        corps: { "@odata.type": type(p), ...reste, ...(type(p) === "#microsoft.graph.fileAttachment" && contentBytes !== undefined ? { contentBytes } : {}) },
        attendreS: null,
      };
    }

    const unEvenement = /^\/me\/events\/([^/]+)$/.exec(chemin);
    if (unEvenement) {
      const e = evenements.get(unEvenement[1]);
      if (!e) return INTROUVABLE;
      if (methode === "PATCH") {
        // La modification complète ce qui existe ; elle ne remplace pas tout.
        e.corps = { ...e.corps, ...lu };
        return ok(200, { id: e.id, ...e.corps });
      }
      if (methode === "DELETE") {
        evenements.delete(e.id);
        return ok(204, null);
      }
    }

    return refus(400, "BadRequest", `Appel non prévu par cet essai : ${appel}`);
  };

  return {
    transport,
    calendriers,
    evenements,
    journal,
    envoyes,
    recus,
    forcer: (reponse, si) => void forces.push({ reponse, si }),
    marqueDe,
  };
}
