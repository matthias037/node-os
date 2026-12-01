import "server-only";

import { ErreurDeFournisseur, type NatureDErreur } from "@/lib/comptes-relies/erreurs";

/**
 * Les appels à l'API de Google Agenda, et ce que veulent dire ses refus.
 *
 * ── Le jeton ne part QUE chez Google ────────────────────────────────────────
 *
 * Toute adresse est construite ici, à partir de la base, et revérifiée avant
 * l'appel (`adresseSure`). Google pagine par un JETON de page, pas par une
 * adresse à suivre : aucune adresse ne vient jamais d'une réponse.
 *
 * ── Les refus ───────────────────────────────────────────────────────────────
 *
 * Google répond `{"error": {"code": 403, "errors": [{"reason": "…"}]}}`. C'est
 * la RAISON qui dit de quoi il s'agit : un même 403 veut dire « trop de
 * requêtes », « autorisation manquante », ou « l'API n'est pas activée pour
 * notre application » — trois refus qui n'obligent pas la même personne à agir.
 */

const ORIGINE = "https://www.googleapis.com";
export const BASE = `${ORIGINE}/calendar/v3`;

const TROP = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"]);
/** C'est chez NOUS : l'API n'est pas activée pour notre application, dans la console de Google. */
const NOTRE_REGLAGE = new Set(["accessNotConfigured", "SERVICE_DISABLED", "keyInvalid"]);

export function natureDe(statut: number, raison: string): NatureDErreur {
  // ⚠️  La raison AVANT le statut, pour les 403 : les prendre tous pour « accord
  //     retiré » arrêterait le miroir de chaque personne le jour où Google nous
  //     demande simplement de ralentir.
  if (TROP.has(raison) || statut === 429) return "trop";
  if (NOTRE_REGLAGE.has(raison)) return "requete";
  if (statut === 401) return "jeton";
  if (statut === 403) return "droit";
  if (statut === 404 || statut === 410) return "absent";
  if (statut === 409) return "conflit";
  if (statut >= 500) return "panne";
  return "requete";
}

export interface ReponseBrute {
  statut: number;
  /** Le corps décodé, ou `null` (204, ou réponse qui n'est pas du JSON). */
  corps: unknown;
  attendreS: number | null;
}

export type Methode = "GET" | "POST" | "PUT" | "DELETE";

/** Le transport — injecté dans les tests, qui ne touchent jamais au réseau. */
export type Transport = (o: {
  methode: Methode;
  adresse: string;
  enTetes: Record<string, string>;
  corps?: string;
}) => Promise<ReponseBrute>;

const transportReel: Transport = async ({ methode, adresse, enTetes, corps }) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: methode,
      headers: enTetes,
      body: corps,
      cache: "no-store",
      // Jamais de redirection suivie : le jeton partirait avec.
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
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

/** Vrai pour une adresse de l'API d'agenda de Google, et rien d'autre. */
export function adresseSure(adresse: string): boolean {
  try {
    const u = new URL(adresse);
    return u.origin === ORIGINE && !u.username && !u.password && u.pathname.startsWith("/calendar/v3/");
  } catch {
    return false;
  }
}

export interface ApiGoogle {
  /** Un appel. Rend le corps décodé ; lève `ErreurDeFournisseur` sur tout refus. */
  appeler: <T = unknown>(methode: Methode, chemin: string, corps?: unknown) => Promise<T>;
}

export function clientGoogle(jeton: string, transport: Transport = transportReel): ApiGoogle {
  const enTetes = { Authorization: `Bearer ${jeton}`, Accept: "application/json" };
  return {
    appeler: async <T>(methode: Methode, chemin: string, corps?: unknown): Promise<T> => {
      const adresse = `${BASE}${chemin}`;
      if (!adresseSure(adresse)) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
      const r = await transport({
        methode,
        adresse,
        enTetes: corps === undefined ? enTetes : { ...enTetes, "Content-Type": "application/json" },
        corps: corps === undefined ? undefined : JSON.stringify(corps),
      });
      if (r.statut >= 200 && r.statut < 300) return r.corps as T;
      if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
      const erreur = (r.corps as { error?: { errors?: Array<{ reason?: unknown }>; status?: unknown } } | null)?.error;
      const premiere = erreur?.errors?.[0]?.reason;
      const raison = typeof premiere === "string" ? premiere : typeof erreur?.status === "string" ? erreur.status : "";
      throw new ErreurDeFournisseur(natureDe(r.statut, raison), r.statut, raison, r.attendreS);
    },
  };
}
