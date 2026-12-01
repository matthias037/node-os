import type { ReponseBinaire, TransportBinaire } from "@/lib/dossiers/explorateur";
import type { ReponseBrute as ReponseDrive, Transport as TransportDrive } from "@/lib/google-drive/drive";
import type { ReponseBrute as ReponseGraph, Transport as TransportGraph } from "@/lib/microsoft365/graph";

/**
 * Deux faux stockages À LIRE, en mémoire : le Google Drive d'une personne (API
 * de fichiers v3) et son OneDrive (Microsoft Graph), derrière les mêmes
 * adresses que les vrais.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LES VRAIS RÉPONDENT AINSI. Ils disent ce que
 *     nous avons compris des documentations (relevées le 10/10/2026), et
 *     servent à éprouver NOTRE logique : l'enclos, la recherche, les bornes, le
 *     chemin que prend le jeton. Ce que les vrais font se constate sur un vrai
 *     compte (`ops/LECTURE-DOSSIERS.md`).
 *
 * Chacun LIT ce qu'il reçoit comme le ferait le service, par un code qui ne
 * partage rien avec celui qu'il éprouve : une recherche de Drive mal écrite y
 * est refusée (400), une propriété qu'on a oublié de demander à Graph n'y est
 * pas rendue. Et chacun note où le jeton est parti.
 */

const octetsDe = (v: Uint8Array | string): Uint8Array => (typeof v === "string" ? new Uint8Array(Buffer.from(v, "utf8")) : v);
const RIEN: Omit<ReponseBinaire, "statut"> = { octets: null, type: null, suite: null, depasse: false, corps: null };

/** Les mots entiers d'un texte, en minuscules — ce sur quoi une recherche « plein texte » compare. */
const mots = (texte: string): string[] => texte.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// ═══════════════════════════════ Google Drive ═══════════════════════════════

export const TYPE_DOSSIER_DRIVE = "application/vnd.google-apps.folder";
export const RACINE_DRIVE = "racine-du-drive";

export interface NoeudDrive {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed?: boolean;
  /** Comme Drive l'écrit : un entier dans une chaîne. */
  size?: string;
  modifiedTime?: string;
  isAppAuthorized?: boolean;
  /** Les octets d'un fichier ordinaire. */
  contenu?: Uint8Array | string;
  /** Pour un document Google : ce que rend chaque export, par type. */
  exports?: Record<string, Uint8Array | string>;
}

const refusDrive = (statut: number, raison: string, message = raison): ReponseDrive => ({
  statut,
  corps: { error: { errors: [{ domain: "global", reason: raison, message }], code: statut, message } },
  attendreS: null,
});

/** Une valeur entre apostrophes, déséchappée — indépendamment du code qui l'a écrite. */
const delitteral = (brut: string) => brut.replace(/\\(['\\])/g, "$1");

/** Découpe sur un mot-clé (« and », « or ») hors des apostrophes et des parenthèses. */
function decouper(q: string, cle: "and" | "or"): string[] {
  const morceaux: string[] = [];
  let profondeur = 0;
  let dansTexte = false;
  let debut = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    if (dansTexte) {
      if (c === "\\") i++;
      else if (c === "'") dansTexte = false;
      continue;
    }
    if (c === "'") dansTexte = true;
    else if (c === "(") profondeur++;
    else if (c === ")") profondeur--;
    else if (profondeur === 0 && q.startsWith(` ${cle} `, i)) {
      morceaux.push(q.slice(debut, i));
      debut = i + cle.length + 2;
      i = debut - 1;
    }
  }
  morceaux.push(q.slice(debut));
  return morceaux.map((m) => m.trim());
}

const LIT = "'((?:[^'\\\\]|\\\\.)*)'";

/** Ce que vaut un terme de recherche pour un fichier — ou « invalide » si Drive ne l'aurait pas compris. */
function terme(t: string, n: NoeudDrive, texte: (n: NoeudDrive) => string): boolean | "invalide" {
  let m: RegExpExecArray | null;
  if (t.startsWith("(") && t.endsWith(")")) {
    const dedans = decouper(t.slice(1, -1), "or").map((x) => terme(x, n, texte));
    return dedans.includes("invalide") ? "invalide" : dedans.some((v) => v === true);
  }
  if ((m = /^trashed = (true|false)$/.exec(t))) return Boolean(n.trashed) === (m[1] === "true");
  if ((m = new RegExp(`^mimeType (=|!=) ${LIT}$`).exec(t))) return (n.mimeType === delitteral(m[2])) === (m[1] === "=");
  if ((m = new RegExp(`^${LIT} in parents$`).exec(t))) {
    const parent = delitteral(m[1]);
    return n.parents.includes(parent === "root" ? RACINE_DRIVE : parent);
  }
  if ((m = new RegExp(`^fullText contains ${LIT}$`).exec(t))) {
    // « contains » ne compare que des mots ENTIERS, pour le plein texte.
    const dans = new Set(mots(`${n.name} ${texte(n)}`));
    return mots(delitteral(m[1])).every((mot) => dans.has(mot));
  }
  return "invalide";
}

export interface FauxDriveLu {
  json: TransportDrive;
  binaire: TransportBinaire;
  noeuds: Map<string, NoeudDrive>;
  /** Chaque recherche reçue (`q`), dans l'ordre. */
  requetes: string[];
  /** Chaque appel reçu : « GET /drive/v3/files/abc ». */
  journal: string[];
  /** Où un téléchargement est parti, et si le jeton l'accompagnait. */
  telechargements: Array<{ adresse: string; autorisation: string | null }>;
  dossier: (id: string, name: string, parent?: string) => NoeudDrive;
  fichier: (id: string, name: string, parent: string, o?: Partial<NoeudDrive>) => NoeudDrive;
  /** La prochaine réponse JSON (à l'appel qui satisfait `si`) est celle-ci. S'empile. */
  forcer: (reponse: ReponseDrive, si?: (appel: string) => boolean) => void;
  /** Un téléchargement à cette adresse répond par un renvoi vers celle-là. */
  renvoyer: (de: (adresse: string) => boolean, vers: (adresse: string) => string) => void;
}

export function fauxDriveLu(o: { jeton?: string } = {}): FauxDriveLu {
  const jeton = o.jeton ?? "jeton-google";
  const noeuds = new Map<string, NoeudDrive>();
  noeuds.set(RACINE_DRIVE, { id: RACINE_DRIVE, name: "Mon Drive", mimeType: TYPE_DOSSIER_DRIVE, parents: [] });
  const requetes: string[] = [];
  const journal: string[] = [];
  const telechargements: FauxDriveLu["telechargements"] = [];
  const forces: Array<{ reponse: ReponseDrive; si?: (appel: string) => boolean }> = [];
  const renvois: Array<{ de: (a: string) => boolean; vers: (a: string) => string }> = [];
  const ok = (corps: unknown): ReponseDrive => ({ statut: 200, corps, attendreS: null });

  const texte = (n: NoeudDrive) => (typeof n.contenu === "string" ? n.contenu : "");
  const rendu = (n: NoeudDrive) => ({
    id: n.id,
    name: n.name,
    mimeType: n.mimeType,
    parents: n.parents,
    trashed: Boolean(n.trashed),
    ...(n.size !== undefined ? { size: n.size } : {}),
    ...(n.modifiedTime ? { modifiedTime: n.modifiedTime } : {}),
    ...(n.isAppAuthorized !== undefined ? { isAppAuthorized: n.isAppAuthorized } : {}),
  });

  const json: TransportDrive = async ({ methode, adresse, enTetes }) => {
    const url = new URL(adresse);
    const appel = `${methode} ${url.pathname}`;
    journal.push(appel);
    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;
    if (enTetes.Authorization !== `Bearer ${jeton}`) return { statut: 401, corps: { error: { code: 401, status: "UNAUTHENTICATED" } }, attendreS: null };
    if (methode !== "GET") return refusDrive(403, "insufficientPermissions", "Ce jeton ne sait que lire.");

    if (url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") ?? "";
      requetes.push(q);
      if (!(url.searchParams.get("fields") ?? "").includes("files(")) return refusDrive(400, "invalidParameter", "fields");
      const termes = decouper(q, "and");
      const gardes: NoeudDrive[] = [];
      for (const n of noeuds.values()) {
        const valeurs = termes.map((t) => terme(t, n, texte));
        if (valeurs.includes("invalide")) return refusDrive(400, "invalid", `Invalid Value : ${q}`);
        if (valeurs.every((v) => v === true)) gardes.push(n);
      }
      const ordre = url.searchParams.get("orderBy");
      if (ordre && !["name", "folder,name"].includes(ordre)) return refusDrive(400, "invalid", "orderBy");
      if (ordre) {
        gardes.sort((a, b) => {
          const da = a.mimeType === TYPE_DOSSIER_DRIVE ? 0 : 1;
          const db = b.mimeType === TYPE_DOSSIER_DRIVE ? 0 : 1;
          return (ordre === "folder,name" ? da - db : 0) || a.name.localeCompare(b.name, "fr");
        });
      }
      const taille = Math.min(1000, Math.max(1, Number(url.searchParams.get("pageSize") ?? "100")));
      const depuis = Number(url.searchParams.get("pageToken") ?? "0");
      const page = gardes.slice(depuis, depuis + taille);
      return ok({ files: page.map(rendu), ...(depuis + taille < gardes.length ? { nextPageToken: String(depuis + taille) } : {}) });
    }

    const un = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (un) {
      const n = noeuds.get(decodeURIComponent(un[1]));
      return n ? ok(rendu(n)) : refusDrive(404, "notFound", "File not found.");
    }
    return refusDrive(404, "notFound", appel);
  };

  const servir = (octets: Uint8Array, type: string, max: number): ReponseBinaire =>
    octets.byteLength > max ? { statut: 200, ...RIEN, type, depasse: true } : { statut: 200, ...RIEN, octets, type };

  const binaire: TransportBinaire = async ({ adresse, enTetes, octetsMax }) => {
    telechargements.push({ adresse, autorisation: enTetes.Authorization ?? null });
    const renvoi = renvois.find((r) => r.de(adresse));
    if (renvoi) return { statut: 302, ...RIEN, suite: renvoi.vers(adresse) };
    const url = new URL(adresse);
    // Une adresse déjà signée, hors de l'API : elle sert le fichier sans rien demander.
    if (url.hostname.endsWith(".googleusercontent.com")) {
      const n = noeuds.get(url.searchParams.get("id") ?? "");
      return n?.contenu !== undefined ? servir(octetsDe(n.contenu), n.mimeType, octetsMax) : { statut: 404, ...RIEN };
    }
    if (enTetes.Authorization !== `Bearer ${jeton}`) return { statut: 401, ...RIEN, corps: { error: { code: 401, status: "UNAUTHENTICATED" } } };
    const refus = (statut: number, raison: string): ReponseBinaire => ({ statut, ...RIEN, corps: refusDrive(statut, raison).corps });

    const exporte = /^\/drive\/v3\/files\/([^/]+)\/export$/.exec(url.pathname);
    if (exporte) {
      const n = noeuds.get(decodeURIComponent(exporte[1]));
      if (!n) return refus(404, "notFound");
      const type = url.searchParams.get("mimeType") ?? "";
      const rendu = n.exports?.[type];
      return rendu === undefined ? refus(403, "fileNotExportable") : servir(octetsDe(rendu), type, octetsMax);
    }
    const media = /^\/(?:download\/)?drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (media && url.searchParams.get("alt") === "media") {
      const n = noeuds.get(decodeURIComponent(media[1]));
      if (!n) return refus(404, "notFound");
      if (n.contenu === undefined) return refus(403, "fileNotDownloadable");
      return servir(octetsDe(n.contenu), n.mimeType, octetsMax);
    }
    return refus(404, "notFound");
  };

  return {
    json,
    binaire,
    noeuds,
    requetes,
    journal,
    telechargements,
    dossier: (id, name, parent = RACINE_DRIVE) => {
      const n: NoeudDrive = { id, name, mimeType: TYPE_DOSSIER_DRIVE, parents: [parent] };
      noeuds.set(id, n);
      return n;
    },
    fichier: (id, name, parent, plus = {}) => {
      const n: NoeudDrive = { id, name, mimeType: "application/pdf", parents: [parent], ...plus };
      if (n.size === undefined && n.contenu !== undefined) n.size = String(octetsDe(n.contenu).byteLength);
      noeuds.set(id, n);
      return n;
    },
    forcer: (reponse, si) => {
      forces.push({ reponse, si });
    },
    renvoyer: (de, vers) => {
      renvois.push({ de, vers });
    },
  };
}

// ═════════════════════════════════ OneDrive ═════════════════════════════════

export const RACINE_ONEDRIVE = "RACINE";
export const HOTE_DE_TELECHARGEMENT = "telechargement.onedrive.example";

export interface NoeudOneDrive {
  id: string;
  name: string;
  /** `null` : la racine du OneDrive. */
  parent: string | null;
  dossier: boolean;
  mimeType?: string;
  size?: number;
  lastModifiedDateTime?: string;
  contenu?: Uint8Array | string;
  /** Un élément rangé ailleurs, partagé par quelqu'un d'autre. */
  remoteItem?: boolean;
  /** Un carnet OneNote : ni dossier, ni fichier. */
  package?: boolean;
  deleted?: boolean;
}

const refusGraph = (statut: number, code: string): ReponseGraph => ({ statut, corps: { error: { code, message: code } }, attendreS: null });

export interface FauxOneDriveLu {
  json: TransportGraph;
  binaire: TransportBinaire;
  noeuds: Map<string, NoeudOneDrive>;
  /** Chaque appel reçu, adresse décodée : « GET /v1.0/me/drive/items/A/children ». */
  journal: string[];
  telechargements: Array<{ adresse: string; autorisation: string | null }>;
  dossier: (id: string, name: string, parent?: string) => NoeudOneDrive;
  fichier: (id: string, name: string, parent: string, o?: Partial<NoeudOneDrive>) => NoeudOneDrive;
  forcer: (reponse: ReponseGraph, si?: (appel: string) => boolean) => void;
  /** La recherche « sous un dossier » rend tout le OneDrive — ce que certains comptes font peut-être. */
  rechercheLarge: boolean;
  /** Les résultats d'une recherche arrivent sans leur parent. */
  rechercheSansParent: boolean;
  /** L'adresse de téléchargement que Graph remet pour un fichier. */
  adresseDe: (id: string) => string;
  renvoyer: (de: (adresse: string) => boolean, vers: (adresse: string) => string) => void;
}

export function fauxOneDriveLu(o: { jeton?: string } = {}): FauxOneDriveLu {
  const jeton = o.jeton ?? "jeton-microsoft";
  const noeuds = new Map<string, NoeudOneDrive>();
  noeuds.set(RACINE_ONEDRIVE, { id: RACINE_ONEDRIVE, name: "root", parent: null, dossier: true });
  const journal: string[] = [];
  const telechargements: FauxOneDriveLu["telechargements"] = [];
  const forces: Array<{ reponse: ReponseGraph; si?: (appel: string) => boolean }> = [];
  const renvois: Array<{ de: (a: string) => boolean; vers: (a: string) => string }> = [];
  const ok = (corps: unknown): ReponseGraph => ({ statut: 200, corps, attendreS: null });
  const adresseDe = (id: string) => `https://${HOTE_DE_TELECHARGEMENT}/f/${encodeURIComponent(id)}?t=court`;

  const enfantsDe = (id: string) => [...noeuds.values()].filter((n) => n.parent === id);
  const sous = (id: string, n: NoeudOneDrive): boolean => {
    for (let p = n.parent, i = 0; p !== null && i < 100; p = noeuds.get(p)?.parent ?? null, i++) if (p === id) return true;
    return false;
  };

  const faux: FauxOneDriveLu = {
    json: async () => refusGraph(500, "pas_encore"),
    binaire: async () => ({ statut: 500, ...RIEN }),
    noeuds,
    journal,
    telechargements,
    rechercheLarge: false,
    rechercheSansParent: false,
    adresseDe,
    dossier: (id, name, parent = RACINE_ONEDRIVE) => {
      const n: NoeudOneDrive = { id, name, parent, dossier: true };
      noeuds.set(id, n);
      return n;
    },
    fichier: (id, name, parent, plus = {}) => {
      const n: NoeudOneDrive = { id, name, parent, dossier: false, mimeType: "application/pdf", ...plus };
      if (n.size === undefined && n.contenu !== undefined) n.size = octetsDe(n.contenu).byteLength;
      noeuds.set(id, n);
      return n;
    },
    forcer: (reponse, si) => {
      forces.push({ reponse, si });
    },
    renvoyer: (de, vers) => {
      renvois.push({ de, vers });
    },
  };

  /** Un élément, tel que Graph le rend — réduit à ce qui a été demandé (`$select`). */
  const rendu = (n: NoeudOneDrive, selection: string | null, o: { sansParent?: boolean } = {}): Record<string, unknown> => {
    const tout: Record<string, unknown> = {
      id: n.id,
      name: n.name,
      size: n.size ?? 0,
      lastModifiedDateTime: n.lastModifiedDateTime ?? "2026-10-01T08:00:00Z",
      ...(n.parent === null ? { root: {} } : o.sansParent ? {} : { parentReference: { id: n.parent, driveId: "lecteur-1" } }),
      ...(n.package ? { package: { type: "oneNote" } } : n.dossier ? { folder: { childCount: enfantsDe(n.id).length } } : { file: { mimeType: n.mimeType ?? "application/octet-stream" } }),
      ...(n.remoteItem ? { remoteItem: { id: "ailleurs" } } : {}),
      ...(n.deleted ? { deleted: { state: "deleted" } } : {}),
      ...(!n.dossier && !n.package ? { "@microsoft.graph.downloadUrl": adresseDe(n.id) } : {}),
    };
    if (selection === null) return tout;
    const voulues = new Set(selection.split(","));
    // L'identifiant vient toujours ; le reste, seulement s'il est demandé.
    return Object.fromEntries(Object.entries(tout).filter(([cle]) => cle === "id" || voulues.has(cle)));
  };

  faux.json = async ({ methode, adresse, enTetes }) => {
    const url = new URL(adresse);
    const chemin = decodeURIComponent(url.pathname);
    const appel = `${methode} ${chemin}`;
    journal.push(appel);
    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;
    if (enTetes.Authorization !== `Bearer ${jeton}`) return refusGraph(401, "InvalidAuthenticationToken");
    if (methode !== "GET") return refusGraph(403, "accessDenied");
    const selection = url.searchParams.get("$select");
    const haut = Math.min(200, Math.max(1, Number(url.searchParams.get("$top") ?? "200")));
    const depuis = Number(url.searchParams.get("$skiptoken") ?? "0");

    const page = (lignes: NoeudOneDrive[], sansParent = false) => {
      const tranche = lignes.slice(depuis, depuis + haut);
      const suite = new URL(adresse);
      suite.searchParams.set("$skiptoken", String(depuis + haut));
      return ok({
        value: tranche.map((n) => rendu(n, selection, { sansParent })),
        ...(depuis + haut < lignes.length ? { "@odata.nextLink": suite.toString() } : {}),
      });
    };

    const liste = /^\/v1\.0\/me\/drive\/(?:root|items\/([^/]+))\/children$/.exec(chemin);
    if (liste) {
      const id = liste[1] ?? RACINE_ONEDRIVE;
      const n = noeuds.get(id);
      if (!n || !n.dossier) return refusGraph(404, "itemNotFound");
      return page(enfantsDe(id));
    }

    const recherche = /^\/v1\.0\/me\/drive\/items\/([^/]+)\/search\(q='(.*)'\)$/.exec(chemin);
    if (recherche) {
      const racine = noeuds.get(recherche[1]);
      if (!racine) return refusGraph(404, "itemNotFound");
      const voulus = recherche[2].replace(/''/g, "'").toLowerCase().split(/\s+/).filter(Boolean);
      const trouves = [...noeuds.values()].filter((n) => {
        if (n.parent === null) return false;
        if (!faux.rechercheLarge && !sous(racine.id, n)) return false;
        const texte = `${n.name} ${typeof n.contenu === "string" ? n.contenu : ""}`.toLowerCase();
        return voulus.every((mot) => texte.includes(mot));
      });
      return page(trouves, faux.rechercheSansParent);
    }

    const un = /^\/v1\.0\/me\/drive\/items\/([^/]+)$/.exec(chemin);
    if (un) {
      const n = noeuds.get(un[1]);
      return n ? ok(rendu(n, selection)) : refusGraph(404, "itemNotFound");
    }
    return refusGraph(400, "BadRequest");
  };

  faux.binaire = async ({ adresse, enTetes, octetsMax }) => {
    telechargements.push({ adresse, autorisation: enTetes.Authorization ?? null });
    const renvoi = renvois.find((r) => r.de(adresse));
    if (renvoi) return { statut: 302, ...RIEN, suite: renvoi.vers(adresse) };
    const url = new URL(adresse);
    const id = /^\/f\/([^/]+)$/.exec(url.pathname)?.[1];
    const n = id ? noeuds.get(decodeURIComponent(id)) : undefined;
    if (url.hostname !== HOTE_DE_TELECHARGEMENT || !n || n.contenu === undefined) return { statut: 404, ...RIEN };
    const octets = octetsDe(n.contenu);
    return octets.byteLength > octetsMax ? { statut: 200, ...RIEN, depasse: true } : { statut: 200, ...RIEN, octets, type: n.mimeType ?? null };
  };

  return faux;
}
