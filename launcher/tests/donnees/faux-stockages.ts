import type { ReponseBrute as ReponseDrive, Transport as TransportDrive } from "@/lib/google-drive/drive";
import type { ReponseBrute as ReponseGraph, Transport as TransportGraph } from "@/lib/microsoft365/graph";

/**
 * Deux faux stockages, en mémoire : Google Drive (API de fichiers v3) et
 * OneDrive (Microsoft Graph), derrière les mêmes adresses que les vrais.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LES VRAIS RÉPONDENT AINSI. Ils disent ce que
 *     nous avons compris des documentations (relevées le 07/10/2026), et servent
 *     à éprouver NOTRE logique : la recherche du dossier, la forme du dépôt, la
 *     reprise après une coupure, le traitement des refus. Ce que les vrais
 *     font se constate sur un vrai compte (`ops/RANGEMENT-DOCUMENTS.md`).
 *
 * Chacun LIT ce qu'il reçoit comme le ferait le service — le corps en plusieurs
 * parties de Google est découpé octet par octet, ici, par un lecteur qui ne
 * partage rien avec le code qui l'a écrit : un dépôt mal formé y est refusé.
 */

// ═══════════════════════════════ Google Drive ═══════════════════════════════

const TYPE_DOSSIER = "application/vnd.google-apps.folder";

export interface FichierDrive {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  appProperties: Record<string, string>;
  /** Les octets reçus, pour un fichier. */
  octets: Uint8Array | null;
}

const refusDrive = (statut: number, raison: string, message: string): ReponseDrive => ({
  statut,
  corps: { error: { errors: [{ domain: "global", reason: raison, message }], code: statut, message } },
  attendreS: null,
});

/** La réponse de Google à un jeton qu'il ne reconnaît pas : ni `errors`, ni `details` (relevée sur People API le 07/10/2026). */
export const DRIVE_JETON_REFUSE: ReponseDrive = {
  statut: 401,
  corps: { error: { code: 401, message: "Request had invalid authentication credentials.", status: "UNAUTHENTICATED" } },
  attendreS: null,
};
export const DRIVE_INTROUVABLE = refusDrive(404, "notFound", "File not found: .");
export const DRIVE_PLEIN = refusDrive(403, "storageQuotaExceeded", "The user's Drive storage quota has been exceeded.");
export const DRIVE_API_NON_ACTIVEE = refusDrive(403, "accessNotConfigured", "Google Drive API has not been used in project 123 before or it is disabled.");
export const DRIVE_TROP_VITE = refusDrive(403, "userRateLimitExceeded", "User Rate Limit Exceeded.");
export const DRIVE_DROIT_RETIRE = refusDrive(403, "insufficientPermissions", "Insufficient Permission: Request had insufficient authentication scopes.");

export interface FauxDrive {
  transport: TransportDrive;
  fichiers: Map<string, FichierDrive>;
  /** Chaque appel reçu, dans l'ordre : « POST /upload/drive/v3/files ». */
  journal: string[];
  /** La prochaine réponse (à l'appel qui satisfait `si`) est celle-ci. S'empile. */
  forcer: (reponse: ReponseDrive, si?: (appel: string) => boolean) => void;
  /** Les fichiers (pas les dossiers) d'un dossier, par nom. */
  dans: (parent: string) => FichierDrive[];
  /** Le chemin d'un fichier depuis la racine du Drive : « NØDE OS/Factures/2026/x.pdf ». */
  cheminDe: (id: string) => string;
}

/** Découpe un corps « multipart/related » : la description en JSON, puis les octets. Indépendant du code qui l'écrit. */
export function lireParties(corps: Uint8Array, type: string): { description: Record<string, unknown>; type: string; octets: Uint8Array } | null {
  const frontiere = /^multipart\/related; boundary=([A-Za-z0-9'()+_,\-./:=?]{1,70})$/.exec(type)?.[1];
  if (!frontiere) return null;
  const tampon = Buffer.from(corps.buffer, corps.byteOffset, corps.byteLength);
  const ouverture = Buffer.from(`--${frontiere}\r\n`);
  const fermeture = Buffer.from(`\r\n--${frontiere}--`);
  if (tampon.indexOf(ouverture) !== 0) return null;
  const secondDebut = tampon.indexOf(Buffer.from(`\r\n--${frontiere}\r\n`), ouverture.length);
  const fin = tampon.lastIndexOf(fermeture);
  if (secondDebut < 0 || fin < 0 || fin + fermeture.length !== tampon.length) return null;

  const partie = (bloc: Buffer): { enTetes: string; contenu: Buffer } | null => {
    const coupe = bloc.indexOf(Buffer.from("\r\n\r\n"));
    return coupe < 0 ? null : { enTetes: bloc.subarray(0, coupe).toString("utf8"), contenu: bloc.subarray(coupe + 4) };
  };
  const premiere = partie(tampon.subarray(ouverture.length, secondDebut));
  const seconde = partie(tampon.subarray(secondDebut + ouverture.length + 2, fin));
  if (!premiere || !seconde) return null;
  if (!/^Content-Type: application\/json; charset=UTF-8$/i.test(premiere.enTetes)) return null;
  const typeDuFichier = /^Content-Type: (.+)$/i.exec(seconde.enTetes)?.[1];
  if (!typeDuFichier) return null;
  try {
    return { description: JSON.parse(premiere.contenu.toString("utf8")) as Record<string, unknown>, type: typeDuFichier, octets: new Uint8Array(seconde.contenu) };
  } catch {
    return null;
  }
}

/** Une valeur entre apostrophes dans une recherche de Drive, déséchappée. */
const delitteral = (brut: string) => brut.replace(/\\(['\\])/g, "$1");
const LITTERAL = "'((?:[^'\\\\]|\\\\.)*)'";

export function fauxDrive(o: { jeton?: string } = {}): FauxDrive {
  const jeton = o.jeton ?? "jeton-google";
  const fichiers = new Map<string, FichierDrive>();
  const journal: string[] = [];
  const forces: Array<{ reponse: ReponseDrive; si?: (appel: string) => boolean }> = [];
  let compteur = 0;
  const neuf = () => `drive-${++compteur}`;
  const ok = (corps: unknown): ReponseDrive => ({ statut: 200, corps, attendreS: null });
  const lien = (id: string) => `https://drive.google.com/drive/folders/${id}`;

  const transport: TransportDrive = async ({ methode, adresse, enTetes, corps }) => {
    const url = new URL(adresse);
    const appel = `${methode} ${url.pathname}`;
    journal.push(appel);

    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;
    if (enTetes.Authorization !== `Bearer ${jeton}`) return DRIVE_JETON_REFUSE;

    // ── Le dépôt d'un fichier ────────────────────────────────────────────
    if (url.pathname === "/upload/drive/v3/files" && methode === "POST") {
      if (url.searchParams.get("uploadType") !== "multipart") return refusDrive(400, "badRequest", "Cet essai n'attend que le dépôt en plusieurs parties.");
      if (!(corps instanceof Uint8Array)) return refusDrive(400, "badRequest", "Le corps d'un dépôt est en octets.");
      const lu = lireParties(corps, enTetes["Content-Type"] ?? "");
      if (!lu) return refusDrive(400, "badContent", "Malformed multipart body.");
      const parents = Array.isArray(lu.description.parents) ? (lu.description.parents as unknown[]).map(String) : ["root"];
      const parent = fichiers.get(parents[0]);
      // Un dossier qui n'est pas des nôtres, ou qui n'existe plus : Google répond « introuvable ».
      if (parents[0] !== "root" && (!parent || parent.mimeType !== TYPE_DOSSIER)) return DRIVE_INTROUVABLE;
      const id = neuf();
      fichiers.set(id, {
        id,
        name: String(lu.description.name ?? "Untitled"),
        mimeType: lu.type,
        parents,
        trashed: false,
        appProperties: (lu.description.appProperties as Record<string, string> | undefined) ?? {},
        octets: lu.octets,
      });
      return ok({ id });
    }

    if (url.pathname === "/drive/v3/files") {
      // ── Créer un dossier ───────────────────────────────────────────────
      if (methode === "POST") {
        const lu = typeof corps === "string" ? (JSON.parse(corps) as Record<string, unknown>) : {};
        const parents = Array.isArray(lu.parents) ? (lu.parents as unknown[]).map(String) : ["root"];
        if (parents[0] !== "root" && !fichiers.has(parents[0])) return DRIVE_INTROUVABLE;
        const id = neuf();
        fichiers.set(id, { id, name: String(lu.name ?? ""), mimeType: String(lu.mimeType ?? ""), parents, trashed: false, appProperties: {}, octets: null });
        return ok({ id, webViewLink: lien(id) });
      }
      // ── Chercher : les deux seules formes que nous écrivons ───────────
      const q = url.searchParams.get("q") ?? "";
      const parNom = new RegExp(`^name = ${LITTERAL} and mimeType = '${TYPE_DOSSIER}' and ${LITTERAL} in parents and trashed = false$`).exec(q);
      const parCle = new RegExp(`^appProperties has \\{ key = 'nodeos' and value = ${LITTERAL} \\} and trashed = false$`).exec(q);
      if (!parNom && !parCle) return refusDrive(400, "invalid", "Invalid Value");
      const trouves = [...fichiers.values()].filter((f) =>
        f.trashed
          ? false
          : parNom
            ? f.mimeType === TYPE_DOSSIER && f.name === delitteral(parNom[1]) && f.parents.includes(delitteral(parNom[2]))
            : f.appProperties.nodeos === delitteral(parCle![1]),
      );
      return ok({ files: trouves.slice(0, Number(url.searchParams.get("pageSize") ?? "100")).map((f) => ({ id: f.id })) });
    }

    // ── Lire un fichier par son identifiant ──────────────────────────────
    const un = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (un && methode === "GET") {
      const f = fichiers.get(decodeURIComponent(un[1]));
      return f ? ok({ id: f.id, trashed: f.trashed, webViewLink: lien(f.id) }) : DRIVE_INTROUVABLE;
    }
    return refusDrive(404, "notFound", "Not Found");
  };

  const cheminDe = (id: string): string => {
    const f = fichiers.get(id);
    if (!f) return "?";
    return f.parents[0] === "root" ? f.name : `${cheminDe(f.parents[0])}/${f.name}`;
  };

  return {
    transport,
    fichiers,
    journal,
    forcer: (reponse, si) => void forces.push({ reponse, si }),
    dans: (parent) => [...fichiers.values()].filter((f) => f.parents.includes(parent) && f.mimeType !== TYPE_DOSSIER && !f.trashed),
    cheminDe,
  };
}

// ════════════════════════════════ OneDrive ══════════════════════════════════

export interface ElementOneDrive {
  id: string;
  name: string;
  parent: string | null;
  dossier: boolean;
  octets: Uint8Array | null;
  type: string | null;
}

const refusGraph = (statut: number, code: string, message: string): ReponseGraph => ({
  statut,
  corps: { error: { code, message, innerError: { date: "2026-10-07T18:01:11", "request-id": "0152da1e" } } },
  attendreS: null,
});

export const ONEDRIVE_INTROUVABLE = refusGraph(404, "itemNotFound", "The resource could not be found.");
export const ONEDRIVE_PLEIN = refusGraph(507, "quotaLimitReached", "Insufficient Space Available");
export const ONEDRIVE_ACCES_REFUSE = refusGraph(403, "accessDenied", "Access denied");
export const ONEDRIVE_EXISTE = refusGraph(409, "nameAlreadyExists", "Name already exists");

export interface FauxOneDrive {
  transport: TransportGraph;
  elements: Map<string, ElementOneDrive>;
  journal: string[];
  forcer: (reponse: ReponseGraph, si?: (appel: string) => boolean) => void;
  /** Le chemin d'un élément depuis le dossier de l'application : « Factures/2026/x.pdf ». */
  cheminDe: (id: string) => string;
  /** Les fichiers (pas les dossiers), où qu'ils soient. */
  fichiers: () => ElementOneDrive[];
}

/** `sansOneDrive` : le compte n'a pas de stockage — l'alias du dossier de l'application répond 404. */
export function fauxOneDrive(o: { jeton?: string; sansOneDrive?: boolean } = {}): FauxOneDrive {
  const jeton = o.jeton ?? "jeton-microsoft";
  const elements = new Map<string, ElementOneDrive>();
  const journal: string[] = [];
  const forces: Array<{ reponse: ReponseGraph; si?: (appel: string) => boolean }> = [];
  let compteur = 0;
  const neuf = () => `od-${++compteur}`;
  const ok = (statut: number, corps: unknown): ReponseGraph => ({ statut, corps, attendreS: null });
  let approot: string | null = null;
  const enfant = (parent: string, nom: string) => [...elements.values()].find((e) => e.parent === parent && e.name === nom);

  const transport: TransportGraph = async ({ methode, adresse, enTetes, corps }) => {
    const url = new URL(adresse);
    const chemin = decodeURIComponent(url.pathname.replace(/^\/v1\.0/, ""));
    const appel = `${methode} ${chemin}`;
    journal.push(appel);

    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;
    if (enTetes.Authorization !== `Bearer ${jeton}`) return refusGraph(401, "InvalidAuthenticationToken", "The token could not be read.");

    // ── Le dossier de l'application : créé à la première demande ─────────
    if (chemin === "/me/drive/special/approot" && methode === "GET") {
      if (o.sansOneDrive) return ONEDRIVE_INTROUVABLE;
      if (!approot || !elements.has(approot)) {
        approot = neuf();
        elements.set(approot, { id: approot, name: "NØDE OS", parent: null, dossier: true, octets: null, type: null });
      }
      return ok(200, { id: approot, webUrl: "https://atelier-my.sharepoint.com/personal/camille_atelier_fr/Documents/Apps/N%C3%98DE%20OS" });
    }

    // ── Déposer un fichier, par son nom dans un dossier ──────────────────
    const depot = /^\/me\/drive\/items\/([^/:]+):\/([^/]+):\/content$/.exec(chemin);
    if (depot && methode === "PUT") {
      if (!(corps instanceof Uint8Array)) return refusGraph(400, "invalidRequest", "Le corps d'un dépôt est en octets.");
      if (url.searchParams.get("@microsoft.graph.conflictBehavior") !== "replace") return refusGraph(400, "invalidRequest", "Cet essai attend conflictBehavior=replace.");
      const parent = elements.get(depot[1]);
      if (!parent?.dossier) return ONEDRIVE_INTROUVABLE;
      const deja = enfant(parent.id, depot[2]);
      if (deja) {
        deja.octets = corps;
        deja.type = enTetes["Content-Type"] ?? null;
        return ok(200, { id: deja.id, name: deja.name });
      }
      const id = neuf();
      elements.set(id, { id, name: depot[2], parent: parent.id, dossier: false, octets: corps, type: enTetes["Content-Type"] ?? null });
      return ok(201, { id, name: depot[2] });
    }

    // ── Un élément par son nom dans un dossier ───────────────────────────
    const parNom = /^\/me\/drive\/items\/([^/:]+):\/([^/]+)$/.exec(chemin);
    if (parNom && methode === "GET") {
      const e = elements.has(parNom[1]) ? enfant(parNom[1], parNom[2]) : undefined;
      return e ? ok(200, { id: e.id }) : ONEDRIVE_INTROUVABLE;
    }

    // ── Créer un sous-dossier ────────────────────────────────────────────
    const enfants = /^\/me\/drive\/items\/([^/:]+)\/children$/.exec(chemin);
    if (enfants && methode === "POST") {
      const parent = elements.get(enfants[1]);
      if (!parent?.dossier) return ONEDRIVE_INTROUVABLE;
      const lu = typeof corps === "string" ? (JSON.parse(corps) as Record<string, unknown>) : {};
      const nom = String(lu.name ?? "");
      if (!lu.folder || lu["@microsoft.graph.conflictBehavior"] !== "fail") return refusGraph(400, "invalidRequest", "Cet essai attend un dossier, et conflictBehavior=fail.");
      if (enfant(parent.id, nom)) return ONEDRIVE_EXISTE;
      const id = neuf();
      elements.set(id, { id, name: nom, parent: parent.id, dossier: true, octets: null, type: null });
      return ok(201, { id, name: nom });
    }

    return refusGraph(400, "BadRequest", "Resource not found for the segment.");
  };

  const cheminDe = (id: string): string => {
    const e = elements.get(id);
    if (!e || e.parent === null) return "";
    const parent = cheminDe(e.parent);
    return parent ? `${parent}/${e.name}` : e.name;
  };

  return {
    transport,
    elements,
    journal,
    forcer: (reponse, si) => void forces.push({ reponse, si }),
    cheminDe,
    fichiers: () => [...elements.values()].filter((e) => !e.dossier),
  };
}
