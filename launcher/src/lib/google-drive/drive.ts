import "server-only";

import { randomBytes } from "node:crypto";

import { ErreurDeFournisseur, type NatureDErreur } from "@/lib/comptes-relies/erreurs";
import { raisonGoogle } from "@/lib/contacts/lecture";
import { NOM_DU_DOSSIER } from "@/lib/rangement/natures";
import { DossierAbsent, StockagePlein, type Stockage } from "@/lib/rangement/stockage";

/**
 * Google Drive, pour le rangement des documents : créer un dossier, y déposer
 * un fichier, retrouver ce qu'on y a déposé. Rien d'autre.
 *
 * ── Ce que Google laisse voir ───────────────────────────────────────────────
 *
 * Avec `drive.file`, toute lecture — une liste, une recherche — ne rend QUE ce
 * que NØDE OS a créé lui-même. Chercher « un dossier nommé NØDE OS » ne peut
 * donc pas tomber sur un dossier de la personne qui porterait ce nom : c'est ce
 * qui permet de retrouver le nôtre après une nouvelle liaison, sans jamais
 * toucher aux siens.
 *
 * ── Le jeton ne part QUE chez Google ────────────────────────────────────────
 *
 * Toute adresse est construite ici et revérifiée avant l'appel (`adresseSure`).
 * Aucune ne vient d'une réponse.
 *
 * ── Les refus ───────────────────────────────────────────────────────────────
 *
 * Comme pour l'agenda, c'est la RAISON qui dit de quoi il s'agit : un même 403
 * veut dire « trop de requêtes », « stockage plein », « l'API n'est pas activée
 * pour notre application » ou « autorisation retirée ».
 *
 * ⚠️  Écrit contre la documentation de Google (relevée le 07/10/2026), éprouvé
 *     contre un double (`tests/donnees/faux-drive.ts`). Ce que le vrai Drive
 *     répond se constate sur un vrai compte : `ops/RANGEMENT-DOCUMENTS.md`.
 */

const ORIGINE = "https://www.googleapis.com";
const FICHIERS = `${ORIGINE}/drive/v3/files`;
const DEPOT = `${ORIGINE}/upload/drive/v3/files`;
const TYPE_DOSSIER = "application/vnd.google-apps.folder";
/** La propriété, invisible pour la personne, qui porte la clé de dépôt d'un fichier. */
const PROPRIETE = "nodeos";

const TROP = new Set(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "sharingRateLimitExceeded", "RESOURCE_EXHAUSTED"]);
/** C'est chez NOUS : l'API Drive n'est pas activée pour notre application, dans la console de Google. */
const NOTRE_REGLAGE = new Set(["accessNotConfigured", "SERVICE_DISABLED", "keyInvalid"]);
const PLEIN = new Set(["storageQuotaExceeded", "teamDriveFileLimitExceeded"]);
/** Le fichier ou le dossier visé n'est pas (ou plus) de ceux que NØDE OS a créés. */
const HORS_DE_PORTEE = new Set(["appNotAuthorizedToFile", "notFound"]);

export function natureDe(statut: number, raison: string): NatureDErreur {
  // ⚠️  La raison AVANT le statut, pour les 403 — même règle que l'agenda.
  if (TROP.has(raison) || statut === 429) return "trop";
  if (NOTRE_REGLAGE.has(raison)) return "requete";
  if (HORS_DE_PORTEE.has(raison) || statut === 404 || statut === 410) return "absent";
  if (statut === 401) return "jeton";
  if (statut === 403) return "droit";
  if (statut === 409) return "conflit";
  if (statut >= 500) return "panne";
  return "requete";
}

export interface ReponseBrute {
  statut: number;
  corps: unknown;
  attendreS: number | null;
}

/** Le transport — injecté dans les tests, qui ne touchent jamais au réseau. */
export type Transport = (o: {
  methode: "GET" | "POST";
  adresse: string;
  enTetes: Record<string, string>;
  /** Du JSON en texte, ou le corps en plusieurs parties d'un dépôt. */
  corps?: string | Uint8Array;
}) => Promise<ReponseBrute>;

export const transportReel: Transport = async ({ methode, adresse, enTetes, corps }) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: methode,
      headers: enTetes,
      body: corps as BodyInit | undefined,
      cache: "no-store",
      // Jamais de redirection suivie : le jeton partirait avec.
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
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

/** Vrai pour une adresse de l'API de fichiers de Google Drive, et rien d'autre. */
export function adresseSure(adresse: string): boolean {
  try {
    const u = new URL(adresse);
    return (
      u.origin === ORIGINE &&
      !u.username &&
      !u.password &&
      (u.pathname === "/drive/v3/files" || u.pathname.startsWith("/drive/v3/files/") || u.pathname === "/upload/drive/v3/files")
    );
  } catch {
    return false;
  }
}

/** Une valeur dans une recherche de Drive : l'antislash et l'apostrophe s'échappent, rien d'autre n'a de sens entre apostrophes. */
export const litteral = (valeur: string) => `'${valeur.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/**
 * Le corps d'un dépôt « en plusieurs parties » : la description du fichier en
 * JSON, puis ses octets.
 *
 * ⚠️  En OCTETS de bout en bout. Passer le PDF par une chaîne de caractères le
 *     réencoderait en UTF-8 : le fichier arriverait plus gros, et illisible.
 */
export function corpsEnParties(description: unknown, octets: Uint8Array, type: string, frontiere: string): Uint8Array {
  const tete = Buffer.from(
    `--${frontiere}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(description)}\r\n` +
      `--${frontiere}\r\nContent-Type: ${type}\r\n\r\n`,
    "utf8",
  );
  const queue = Buffer.from(`\r\n--${frontiere}--`, "utf8");
  return Buffer.concat([tete, Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength), queue]);
}

export function driveGoogle(jeton: string, transport: Transport = transportReel): Stockage {
  const enTetes = { Authorization: `Bearer ${jeton}`, Accept: "application/json" };

  const appeler = async <T>(methode: "GET" | "POST", adresse: string, corps?: string | Uint8Array, type?: string): Promise<T> => {
    if (!adresseSure(adresse)) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
    const r = await transport({ methode, adresse, enTetes: corps === undefined ? enTetes : { ...enTetes, "Content-Type": type ?? "application/json" }, corps });
    if (r.statut >= 200 && r.statut < 300) return r.corps as T;
    if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
    const raison = raisonGoogle(r.corps);
    if (PLEIN.has(raison)) throw new StockagePlein();
    throw new ErreurDeFournisseur(natureDe(r.statut, raison), r.statut, raison, r.attendreS);
  };

  /**
   * Le premier résultat qui est BIEN À NOUS.
   *
   * ⚠️  « Toute lecture ne rend que ce que NØDE OS a créé » n'est vrai que d'un
   *     jeton qui ne porte que `drive.file`. Depuis le 10/10/2026, le même
   *     compte peut aussi porter la lecture des dossiers de la personne
   *     (`drive.readonly`, `lib/dossiers`) — et la même recherche rend alors
   *     aussi SES dossiers : un « Factures » qu'elle aurait créé à la main dans
   *     notre dossier, un « NØDE OS » à la racine de son Drive. Y déposer serait
   *     ranger chez elle, là où Google nous le refuserait à chaque passe.
   *
   *     `isAppAuthorized` est la réponse de Google à cette question — « le
   *     fichier a-t-il été créé ou ouvert par l'application qui demande ? »
   *     (relevé dans sa documentation le 10/10/2026). Seul un « non » explicite
   *     écarte : un champ absent ne doit pas faire créer un second dossier à
   *     qui n'a relié que le rangement.
   */
  const chercher = async (requete: string): Promise<string | null> => {
    const q = new URLSearchParams({ q: requete, fields: "files(id,isAppAuthorized)", pageSize: "10", spaces: "drive" });
    const lu = await appeler<{ files?: Array<{ id?: unknown; isAppAuthorized?: unknown }> }>("GET", `${FICHIERS}?${q.toString()}`);
    const id = (Array.isArray(lu?.files) ? lu.files : []).find((f) => f?.isAppAuthorized !== false)?.id;
    return typeof id === "string" && id ? id : null;
  };

  const creerDossier = async (nom: string, parent: string | null): Promise<{ id: string; lien: string | null }> => {
    const lu = await appeler<{ id?: unknown; webViewLink?: unknown }>(
      "POST",
      `${FICHIERS}?${new URLSearchParams({ fields: "id,webViewLink" }).toString()}`,
      JSON.stringify({ name: nom, mimeType: TYPE_DOSSIER, ...(parent ? { parents: [parent] } : {}) }),
    );
    if (typeof lu?.id !== "string" || !lu.id) throw new ErreurDeFournisseur("panne", 200, "reponse_illisible");
    return { id: lu.id, lien: typeof lu.webViewLink === "string" ? lu.webViewLink : null };
  };

  return {
    racine: async (connue) => {
      if (connue) {
        let lu: { id?: unknown; trashed?: unknown; webViewLink?: unknown };
        try {
          lu = await appeler("GET", `${FICHIERS}/${encodeURIComponent(connue)}?${new URLSearchParams({ fields: "id,trashed,webViewLink" }).toString()}`);
        } catch (err) {
          if (err instanceof ErreurDeFournisseur && err.nature === "absent") throw new DossierAbsent();
          throw err;
        }
        // À la corbeille : il existe encore trente jours, et y déposer rangerait
        // les factures de l'entreprise là où personne ne les verra.
        if (lu?.trashed === true) throw new DossierAbsent();
        return { id: connue, lien: typeof lu?.webViewLink === "string" ? lu.webViewLink : null };
      }
      // La première fois — ou après une nouvelle liaison : le dossier qu'une
      // liaison précédente a créé est retrouvé, plutôt que d'en faire un second.
      const existant = await chercher(`name = ${litteral(NOM_DU_DOSSIER)} and mimeType = '${TYPE_DOSSIER}' and 'root' in parents and trashed = false`);
      if (existant) {
        const lu = await appeler<{ webViewLink?: unknown }>("GET", `${FICHIERS}/${encodeURIComponent(existant)}?${new URLSearchParams({ fields: "id,webViewLink" }).toString()}`);
        return { id: existant, lien: typeof lu?.webViewLink === "string" ? lu.webViewLink : null };
      }
      return creerDossier(NOM_DU_DOSSIER, null);
    },

    dossier: async (parent, nom) =>
      (await chercher(`name = ${litteral(nom)} and mimeType = '${TYPE_DOSSIER}' and ${litteral(parent)} in parents and trashed = false`)) ??
      (await creerDossier(nom, parent)).id,

    deposer: async ({ parent, nom, octets, type, cle }) => {
      const frontiere = `nodeos-${randomBytes(18).toString("hex")}`;
      const lu = await appeler<{ id?: unknown }>(
        "POST",
        `${DEPOT}?${new URLSearchParams({ uploadType: "multipart", fields: "id" }).toString()}`,
        corpsEnParties({ name: nom, parents: [parent], appProperties: { [PROPRIETE]: cle } }, octets, type, frontiere),
        `multipart/related; boundary=${frontiere}`,
      );
      if (typeof lu?.id !== "string" || !lu.id) throw new ErreurDeFournisseur("panne", 200, "reponse_illisible");
      return lu.id;
    },

    // Par la CLÉ, pas par le nom : Drive accepte deux fichiers du même nom dans
    // un dossier, et le nom d'un fichier se change d'un clic.
    retrouver: ({ cle }) => chercher(`appProperties has { key = '${PROPRIETE}' and value = ${litteral(cle)} } and trashed = false`),
  };
}
