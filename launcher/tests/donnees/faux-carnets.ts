import type { ReponseBrute as ReponseGoogle, TransportGoogle } from "@/lib/contacts/lecture";
import type { ReponseBrute as ReponseGraph, Transport as TransportGraph } from "@/lib/microsoft365/graph";

/**
 * Deux faux carnets d'adresses, en mémoire : celui de Google (People API) et
 * celui d'Outlook (Microsoft Graph), derrière les mêmes adresses que les vrais.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LES VRAIS RÉPONDENT AINSI. Ils disent ce que
 *     nous avons compris des documentations, et servent à éprouver NOTRE
 *     logique : les champs demandés, la pagination, le choix de l'entrée
 *     principale, le traitement des refus. Ce que les vrais rendent se constate
 *     sur un vrai carnet (`ops/IMPORT-CONTACTS.md`).
 *
 * Les formes des refus de Google, elles, sont les vraies pour les deux
 * premières : relevées sur le service le 07/10/2026, avec un jeton inventé puis
 * sans jeton. Celle de l'API non activée vient de la documentation — et de ce
 * que l'API de l'agenda a réellement répondu le même jour sur le projet.
 */

// ═══════════════════════════════ Google ═════════════════════════════════════

/** La réponse RÉELLE de People API à un jeton qu'elle ne reconnaît pas : ni `errors`, ni `details`. */
export const GOOGLE_JETON_REFUSE: ReponseGoogle = {
  statut: 401,
  corps: {
    error: {
      code: 401,
      message:
        "Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential. See https://developers.google.com/identity/sign-in/web/devconsole-project.",
      status: "UNAUTHENTICATED",
    },
  },
  attendreS: null,
};

/**
 * L'API n'est pas activée dans NOTRE projet.
 *
 * ⚠️  Le premier détail est une aide, pas la raison : qui ne lirait que
 *     `details[0]` prendrait ce refus pour une autorisation manquante, et dirait
 *     à la personne que son administrateur la bloque.
 */
export const GOOGLE_API_NON_ACTIVEE: ReponseGoogle = {
  statut: 403,
  corps: {
    error: {
      code: 403,
      message: "People API has not been used in project 123 before or it is disabled.",
      status: "PERMISSION_DENIED",
      details: [
        { "@type": "type.googleapis.com/google.rpc.Help", links: [{ description: "Google developers console API activation", url: "https://console.developers.google.com/" }] },
        { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED", domain: "googleapis.com", metadata: { service: "people.googleapis.com" } },
      ],
    },
  },
  attendreS: null,
};

export const GOOGLE_PORTEE_INSUFFISANTE: ReponseGoogle = {
  statut: 403,
  corps: {
    error: {
      code: 403,
      message: "Request had insufficient authentication scopes.",
      status: "PERMISSION_DENIED",
      details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT", domain: "googleapis.com" }],
    },
  },
  attendreS: null,
};

export const GOOGLE_TROP_VITE: ReponseGoogle = {
  statut: 429,
  corps: { error: { code: 429, message: "Quota exceeded for quota metric 'Read requests'.", status: "RESOURCE_EXHAUSTED" } },
  attendreS: 30,
};

export interface FauxCarnetGoogle {
  transport: TransportGoogle;
  /** Chaque adresse demandée, dans l'ordre. */
  appels: string[];
  /** Les en-têtes de chaque appel. */
  enTetes: Record<string, string>[];
  /** La prochaine réponse est celle-ci, quoi qu'on demande. S'empile. */
  forcer: (reponse: ReponseGoogle) => void;
}

/** `tournerEnRond` : chaque page désigne une page suivante, sans fin. */
export function fauxCarnetGoogle(personnes: readonly unknown[], o: { jeton?: string; parPage?: number; tournerEnRond?: boolean } = {}): FauxCarnetGoogle {
  const jeton = o.jeton ?? "jeton-google";
  const parPage = o.parPage ?? 1000;
  const appels: string[] = [];
  const enTetes: Record<string, string>[] = [];
  const forcees: ReponseGoogle[] = [];

  return {
    appels,
    enTetes,
    forcer: (reponse) => void forcees.push(reponse),
    transport: async ({ adresse, enTetes: recus }) => {
      appels.push(adresse);
      enTetes.push(recus);
      const forcee = forcees.shift();
      if (forcee) return forcee;
      if (recus.Authorization !== `Bearer ${jeton}`) return GOOGLE_JETON_REFUSE;
      const u = new URL(adresse);
      const debut = Number(u.searchParams.get("pageToken") ?? "0");
      const page = personnes.slice(debut, debut + parPage);
      const suite = debut + parPage;
      return {
        statut: 200,
        corps: {
          connections: page,
          ...(o.tournerEnRond ? { nextPageToken: "0" } : suite < personnes.length ? { nextPageToken: String(suite) } : {}),
          totalPeople: personnes.length,
        },
        attendreS: null,
      };
    },
  };
}

/** Une personne telle que People API la rend, avec les seuls champs que nous demandons. */
export function personneGoogle(o: {
  prenom?: string;
  nom?: string;
  affiche?: string;
  emails?: Array<{ valeur: string; principal?: boolean }>;
  telephones?: Array<{ valeur: string; canonique?: string; principal?: boolean }>;
  organisations?: Array<{ nom?: string; titre?: string; principal?: boolean }>;
}): unknown {
  const meta = (principal?: boolean) => (principal ? { metadata: { primary: true } } : { metadata: {} });
  return {
    resourceName: `people/c${Math.abs(JSON.stringify(o).length * 7919)}`,
    etag: "%EgUBAi43PT0=",
    ...(o.prenom || o.nom || o.affiche
      ? { names: [{ ...meta(true), displayName: o.affiche ?? [o.prenom, o.nom].filter(Boolean).join(" "), ...(o.prenom ? { givenName: o.prenom } : {}), ...(o.nom ? { familyName: o.nom } : {}) }] }
      : {}),
    ...(o.emails ? { emailAddresses: o.emails.map((e) => ({ ...meta(e.principal), value: e.valeur })) } : {}),
    ...(o.telephones ? { phoneNumbers: o.telephones.map((t) => ({ ...meta(t.principal), value: t.valeur, ...(t.canonique ? { canonicalForm: t.canonique } : {}) })) } : {}),
    ...(o.organisations ? { organizations: o.organisations.map((g) => ({ ...meta(g.principal), ...(g.nom ? { name: g.nom } : {}), ...(g.titre ? { title: g.titre } : {}) })) } : {}),
  };
}

// ═══════════════════════════════ Outlook ════════════════════════════════════

const refusGraph = (statut: number, code: string, message: string): ReponseGraph => ({
  statut,
  corps: { error: { code, message } },
  attendreS: null,
});

export const OUTLOOK_SANS_BOITE = refusGraph(404, "MailboxNotEnabledForRESTAPI", "The mailbox is either inactive, soft-deleted, or is hosted on-premise.");
export const OUTLOOK_ACCES_REFUSE = refusGraph(403, "ErrorAccessDenied", "Access is denied. Check credentials and try again.");

export interface FauxCarnetOutlook {
  transport: TransportGraph;
  appels: string[];
  forcer: (reponse: ReponseGraph) => void;
}

export function fauxCarnetOutlook(contacts: readonly unknown[], o: { jeton?: string } = {}): FauxCarnetOutlook {
  const jeton = o.jeton ?? "jeton-microsoft";
  const appels: string[] = [];
  const forcees: ReponseGraph[] = [];
  return {
    appels,
    forcer: (reponse) => void forcees.push(reponse),
    transport: async ({ methode, adresse, enTetes }) => {
      appels.push(`${methode} ${adresse}`);
      const forcee = forcees.shift();
      if (forcee) return forcee;
      if (enTetes.Authorization !== `Bearer ${jeton}`) return refusGraph(401, "InvalidAuthenticationToken", "The token could not be read.");
      const u = new URL(adresse);
      if (methode !== "GET" || u.pathname !== "/v1.0/me/contacts") return refusGraph(400, "BadRequest", "Resource not found for the segment.");
      const parPage = Number(u.searchParams.get("$top") ?? "10");
      const debut = Number(u.searchParams.get("$skip") ?? "0");
      const suite = debut + parPage;
      const suivante = new URL(adresse);
      suivante.searchParams.set("$skip", String(suite));
      return {
        statut: 200,
        corps: { value: contacts.slice(debut, suite), ...(suite < contacts.length ? { "@odata.nextLink": suivante.toString() } : {}) },
        attendreS: null,
      };
    },
  };
}
