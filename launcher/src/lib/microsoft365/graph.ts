import "server-only";

/**
 * Les appels à Microsoft Graph, et ce que veulent dire ses refus.
 *
 * ── Le jeton ne part QUE chez Microsoft ─────────────────────────────────────
 *
 * ⚠️  Graph pagine en rendant l'adresse de la page suivante (`@odata.nextLink`),
 *     et il faut la suivre telle quelle. Cette adresse vient donc d'une
 *     RÉPONSE : la suivre les yeux fermés, c'est envoyer le jeton de la
 *     personne là où cette réponse le demande. Toute adresse est donc
 *     revérifiée avant chaque appel (`adresseSure`) — même celle qu'on a
 *     construite soi-même, parce qu'une seule porte est plus sûre que deux.
 *
 * ── Les refus ───────────────────────────────────────────────────────────────
 *
 * Graph répond `{"error": {"code": "…", "message": "…"}}`. Le CODE est stable,
 * le message ne l'est pas : rien ici ne se décide sur un message.
 */

import { ErreurDeFournisseur, type NatureDErreur } from "@/lib/comptes-relies/erreurs";

export { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
export type { NatureDErreur } from "@/lib/comptes-relies/erreurs";

const ORIGINE = "https://graph.microsoft.com";
export const BASE = `${ORIGINE}/v1.0`;

/** Les codes qui disent « pas de boîte », quel que soit le statut qui les porte (404 le plus souvent). */
const SANS_BOITE = new Set(["MailboxNotEnabledForRESTAPI", "ErrorMailboxNotEnabled", "MailboxNotSupportedForRESTAPI", "ErrorNonExistentMailbox"]);

export function natureDe(statut: number, code: string): NatureDErreur {
  // ⚠️  Le code AVANT le statut : « pas de boîte » arrive en 404, et le prendre
  //     pour « l'événement n'existe plus » ferait recréer chaque échéance à
  //     chaque passe, pour toujours, sans que rien ne le dise.
  if (SANS_BOITE.has(code)) return "boite";
  if (statut === 401) return "jeton";
  if (statut === 403) return "droit";
  if (statut === 404 || statut === 410) return "absent";
  if (statut === 409) return "conflit";
  if (statut === 429) return "trop";
  if (statut >= 500) return "panne";
  return "requete";
}

export interface ReponseBrute {
  statut: number;
  /** Le corps décodé, ou `null` (204, ou réponse qui n'est pas du JSON). */
  corps: unknown;
  /** L'en-tête `Retry-After`, en secondes. */
  attendreS: number | null;
}

/** Le transport — injecté dans les tests, qui ne touchent jamais au réseau. */
export type Transport = (o: {
  methode: "GET" | "POST" | "PATCH" | "DELETE" | "PUT";
  adresse: string;
  enTetes: Record<string, string>;
  /** Du texte (JSON, MIME en base64) — ou les OCTETS d'un fichier déposé dans OneDrive. */
  corps?: string | Uint8Array;
}) => Promise<ReponseBrute>;

/** Le transport réel, pour un délai donné. Rien d'autre ne change de l'un à l'autre. */
const transportDe = (delaiMs: number): Transport => async ({ methode, adresse, enTetes, corps }) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: methode,
      headers: enTetes,
      body: corps as BodyInit | undefined,
      cache: "no-store",
      // Jamais de redirection suivie : le jeton partirait avec.
      redirect: "manual",
      signal: AbortSignal.timeout(delaiMs),
    });
  } catch {
    return { statut: 0, corps: null, attendreS: null };
  }
  const attente = Number(reponse.headers.get("retry-after"));
  const texte = await reponse.text().catch(() => "");
  let lu: unknown = null;
  try {
    lu = texte ? JSON.parse(texte) : null;
  } catch {
    lu = null;
  }
  return { statut: reponse.status, corps: lu, attendreS: Number.isFinite(attente) && attente > 0 ? Math.min(attente, 3600) : null };
};

const transportReel: Transport = transportDe(20_000);

/**
 * Le même, qui attend quatre-vingt-dix secondes : pour le CONTENU d'une pièce
 * jointe (`lib/mail/releve-service.ts`) — dix mégaoctets, rendus en base64 dans
 * une seule réponse. Vingt secondes y suffisent presque toujours ; « presque »,
 * pour une relève qui retenterait la même pièce toutes les cinq minutes, veut
 * dire une boîte arrêtée derrière un seul message.
 */
export const transportPatient: Transport = transportDe(90_000);

/**
 * Vrai pour une adresse de Graph, et rien d'autre : `https`, l'hôte exact, le
 * port par défaut, aucun identifiant.
 */
export function adresseSure(adresse: string): boolean {
  try {
    const u = new URL(adresse);
    return u.origin === ORIGINE && !u.username && !u.password && u.pathname.startsWith("/v1.0/");
  } catch {
    return false;
  }
}

export interface Graph {
  /** Un appel. Rend le corps décodé ; lève `ErreurDeFournisseur` sur tout refus. */
  appeler: <T = unknown>(methode: "GET" | "POST" | "PATCH" | "DELETE", chemin: string, corps?: unknown) => Promise<T>;
  /** Toutes les lignes d'une liste, page après page, dans la limite donnée. */
  lister: <T = unknown>(chemin: string, o?: { max?: number }) => Promise<T[]>;
  /**
   * Dépose un corps qui n'est PAS du JSON — un message au format MIME, que
   * Graph attend en base64 sous `text/plain`. Mêmes gardes que `appeler`.
   */
  deposer: (chemin: string, corps: string, type: string) => Promise<void>;
  /**
   * Dépose les octets d'un FICHIER (`PUT …/content`). En octets de bout en
   * bout : passer un PDF par une chaîne le réencoderait, et il arriverait
   * illisible. Mêmes gardes que `appeler`.
   */
  televerser: <T = unknown>(chemin: string, octets: Uint8Array, type: string) => Promise<T>;
}

/**
 * Un client Graph pour UN jeton.
 *
 * `IdType="ImmutableId"` : sans lui, l'identifiant d'un événement CHANGE quand
 * la personne le déplace d'un calendrier à un autre, et l'on perdrait la trace
 * de ce qu'on a écrit.
 */
export function clientGraph(jeton: string, transport: Transport = transportReel): Graph {
  const enTetes = {
    Authorization: `Bearer ${jeton}`,
    Accept: "application/json",
    Prefer: 'IdType="ImmutableId"',
  };

  /** `brut` : le corps part tel quel, sous le type dit — sinon il est mis en JSON. */
  const appelerAdresse = async <T>(
    methode: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
    adresse: string,
    corps?: unknown,
    brut?: { type: string },
  ): Promise<T> => {
    if (!adresseSure(adresse)) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
    const r = await transport({
      methode,
      adresse,
      enTetes: corps === undefined ? enTetes : { ...enTetes, "Content-Type": brut ? brut.type : "application/json" },
      corps: corps === undefined ? undefined : corps instanceof Uint8Array ? corps : brut ? String(corps) : JSON.stringify(corps),
    });
    if (r.statut >= 200 && r.statut < 300) return r.corps as T;
    if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
    const erreur = (r.corps as { error?: { code?: unknown } } | null)?.error;
    const code = typeof erreur?.code === "string" ? erreur.code : "";
    throw new ErreurDeFournisseur(natureDe(r.statut, code), r.statut, code, r.attendreS);
  };

  return {
    appeler: (methode, chemin, corps) => appelerAdresse(methode, `${BASE}${chemin}`, corps),
    deposer: async (chemin, corps, type) => {
      await appelerAdresse("POST", `${BASE}${chemin}`, corps, { type });
    },
    televerser: (chemin, octets, type) => appelerAdresse("PUT", `${BASE}${chemin}`, octets, { type }),
    lister: async <T>(chemin: string, o: { max?: number } = {}): Promise<T[]> => {
      const max = o.max ?? 2000;
      const lignes: T[] = [];
      let adresse: string | null = `${BASE}${chemin}`;
      // Une borne sur les pages aussi : une liste qui se rendrait elle-même
      // comme « page suivante » tournerait sans fin.
      for (let page = 0; adresse && lignes.length < max && page < 200; page++) {
        const lu: { value?: unknown; "@odata.nextLink"?: unknown } = await appelerAdresse("GET", adresse);
        if (Array.isArray(lu?.value)) lignes.push(...(lu.value as T[]));
        const suite = lu?.["@odata.nextLink"];
        adresse = typeof suite === "string" && suite ? suite : null;
      }
      return lignes.slice(0, max);
    },
  };
}

/** Une valeur dans un filtre OData : l'apostrophe se double, et rien d'autre n'a de sens particulier entre apostrophes. */
export const litteral = (valeur: string) => `'${valeur.replace(/'/g, "''")}'`;
