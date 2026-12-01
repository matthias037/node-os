import "server-only";

import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { raisonGoogle } from "@/lib/contacts/lecture";
import {
  FichierTropGros,
  SansContenu,
  nomPropre,
  transportBinaireReel,
  type Element,
  type Explorateur,
  type Liste,
  type TransportBinaire,
} from "@/lib/dossiers/explorateur";
import { adresseSure, litteral, natureDe, transportReel, type Transport } from "@/lib/google-drive/drive";

/**
 * Google Drive, pour la lecture des dossiers par l'assistant : lister, relire,
 * chercher, télécharger. Rien qui écrive.
 *
 * ── Chercher SOUS un dossier, chez Google ───────────────────────────────────
 *
 * Drive ne sait pas chercher « dans ce dossier et tout ce qu'il contient » :
 * `'<id>' in parents` ne désigne que les enfants DIRECTS. Chercher dans tout le
 * Drive puis jeter ce qui est ailleurs ferait venir chez nous le nom de
 * fichiers que la personne n'a pas ouverts. On fait donc l'inverse : on relève
 * d'abord les sous-dossiers des dossiers ouverts, niveau par niveau, puis on ne
 * cherche QUE parmi les enfants de ces dossiers-là. Aucune requête de recherche
 * ne sort de l'enclos — et quand l'arborescence est trop vaste pour être
 * relevée en entier, on le dit (`partiel`).
 *
 * ── Un document Google n'a pas d'octets ─────────────────────────────────────
 *
 * Docs, Sheets et Slides ne se téléchargent pas : ils s'EXPORTENT (relevé dans
 * la documentation de Drive le 10/10/2026 — un document en texte, un classeur
 * au format Excel, une présentation en texte ; dix mégaoctets au plus). Les
 * autres objets Google (formulaire, dessin, raccourci, site) n'ont rien que
 * nous sachions lire.
 *
 * ── Le jeton ne part QUE chez Google ────────────────────────────────────────
 *
 * Toute adresse est construite ici et revérifiée avant l'appel. Une
 * redirection n'est jamais suivie d'office : sa cible est jugée
 * (`cibleDeTelechargement`), et le jeton ne l'accompagne que si elle est chez
 * `www.googleapis.com`.
 *
 * ⚠️  Écrit contre la documentation de Google, éprouvé contre un double
 *     (`tests/donnees/faux-dossiers.ts`). Aucun vrai Drive n'a encore été lu
 *     par ce code : `ops/LECTURE-DOSSIERS.md` dit ce qu'un vrai compte doit
 *     trancher.
 */

const ORIGINE = "https://www.googleapis.com";
const FICHIERS = `${ORIGINE}/drive/v3/files`;
export const TYPE_DOSSIER = "application/vnd.google-apps.folder";
const NATIFS = "application/vnd.google-apps.";
/** Ce qu'on demande d'un fichier : de quoi le nommer, le situer, et savoir s'il se lit. Rien de son contenu. */
const CHAMPS = "id,name,mimeType,size,modifiedTime,parents,trashed";

/** En quoi un document Google s'exporte pour être lu, et sous quelle extension le lire ensuite. */
export const EXPORTS: Readonly<Record<string, { type: string; extension: string }>> = {
  "application/vnd.google-apps.document": { type: "text/plain", extension: ".txt" },
  "application/vnd.google-apps.spreadsheet": {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: ".xlsx",
  },
  "application/vnd.google-apps.presentation": { type: "text/plain", extension: ".txt" },
};

/** Lignes par page demandée à Drive (il en accepte mille). */
const PAGE = 200;
/** Pages suivies pour UNE liste : au-delà, elle est dite coupée. */
const PAGES_MAX = 5;
/** Sous-dossiers relevés avant une recherche. Au-delà, la recherche est dite partielle. */
export const DOSSIERS_EXPLORES_MAX = 150;
/** Dossiers nommés dans une même requête (`… in parents or … in parents`). */
const PARENTS_PAR_REQUETE = 25;
/** Appels consacrés à relever l'arborescence, pour une recherche. */
const RELEVES_MAX = 12;

function lots<T>(liste: readonly T[], taille: number): T[][] {
  const rendu: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) rendu.push(liste.slice(i, i + taille));
  return rendu;
}

/** Ce que Drive rend d'un fichier, ramené à ce que nous en gardons. `null` : à la corbeille, ou illisible. */
export function enElement(brut: unknown): Element | null {
  const b = (typeof brut === "object" && brut !== null ? brut : {}) as Record<string, unknown>;
  if (typeof b.id !== "string" || !b.id || b.trashed === true) return null;
  const type = typeof b.mimeType === "string" && b.mimeType ? b.mimeType : null;
  const dossier = type === TYPE_DOSSIER;
  // Drive écrit la taille comme un entier dans une chaîne.
  const taille = typeof b.size === "string" || typeof b.size === "number" ? Number(b.size) : Number.NaN;
  return {
    id: b.id,
    nom: nomPropre(b.name),
    genre: dossier ? "dossier" : "fichier",
    type: dossier ? null : type,
    taille: Number.isFinite(taille) && taille >= 0 ? taille : null,
    modifieLe: typeof b.modifiedTime === "string" && b.modifiedTime ? b.modifiedTime : null,
    parent: Array.isArray(b.parents) && typeof b.parents[0] === "string" && b.parents[0] ? b.parents[0] : null,
  };
}

/**
 * Où un téléchargement a le droit d'aller, et si le jeton l'y accompagne.
 *
 * Drive peut répondre à un téléchargement par une redirection (ses propres
 * exemples la suivent). Deux cibles sont acceptées, et aucune autre :
 *
 *   • `www.googleapis.com`, sous les chemins des fichiers — avec le jeton ;
 *   • un hôte de `googleusercontent.com` — SANS le jeton : une adresse qui
 *     porte déjà de quoi servir le fichier n'a pas à recevoir de quoi lire
 *     tout le Drive.
 */
export function cibleDeTelechargement(adresse: string): { avecJeton: boolean } | null {
  let u: URL;
  try {
    u = new URL(adresse);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (u.origin === ORIGINE) {
    return u.pathname.startsWith("/drive/v3/files/") || u.pathname.startsWith("/download/drive/v3/files/") ? { avecJeton: true } : null;
  }
  return u.hostname.endsWith(".googleusercontent.com") ? { avecJeton: false } : null;
}

/** Les mots d'une recherche, tels qu'ils peuvent entrer dans une requête de Drive. */
function motsDeRecherche(mots: string): string {
  // Ni guillemet (une phrase mal fermée ferait refuser toute la requête), ni
  // antislash, ni caractère de contrôle.
  return mots
    .replace(/["\\]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function explorateurGoogle(
  jeton: string,
  o: { json?: Transport; binaire?: TransportBinaire } = {},
): Explorateur {
  const json = o.json ?? transportReel;
  const binaire = o.binaire ?? transportBinaireReel;
  const enTetes = { Authorization: `Bearer ${jeton}`, Accept: "application/json" };

  const appeler = async <T>(adresse: string): Promise<T> => {
    if (!adresseSure(adresse)) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
    const r = await json({ methode: "GET", adresse, enTetes });
    if (r.statut >= 200 && r.statut < 300) return r.corps as T;
    if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
    const raison = raisonGoogle(r.corps);
    throw new ErreurDeFournisseur(natureDe(r.statut, raison), r.statut, raison, r.attendreS);
  };

  /** Une liste, page après page, dans la limite donnée. */
  const lister = async (requete: string, max: number, ordre?: string): Promise<Liste> => {
    const elements: Element[] = [];
    let suite: string | null = null;
    for (let page = 0; page < PAGES_MAX; page++) {
      // Pas plus que ce qu'on gardera : s'il y en a davantage, Drive le dit par son jeton de page.
      const q = new URLSearchParams({
        q: requete,
        fields: `nextPageToken,files(${CHAMPS})`,
        pageSize: String(Math.min(PAGE, Math.max(1, max))),
        spaces: "drive",
      });
      if (ordre) q.set("orderBy", ordre);
      if (suite) q.set("pageToken", suite);
      const lu = await appeler<{ files?: unknown; nextPageToken?: unknown }>(`${FICHIERS}?${q.toString()}`);
      for (const brut of Array.isArray(lu?.files) ? lu.files : []) {
        const e = enElement(brut);
        if (e) elements.push(e);
      }
      suite = typeof lu?.nextPageToken === "string" && lu.nextPageToken ? lu.nextPageToken : null;
      if (!suite || elements.length >= max) break;
    }
    return { elements: elements.slice(0, max), tronque: suite !== null || elements.length > max };
  };

  const enfantsDe = (parents: readonly string[]) => `(${parents.map((p) => `${litteral(p)} in parents`).join(" or ")})`;

  /** Les dossiers ouverts et tout ce qu'ils contiennent de dossiers, niveau par niveau, dans la limite. */
  const arborescence = async (racines: readonly string[]): Promise<{ dossiers: string[]; partiel: boolean }> => {
    const vus = new Set<string>(racines);
    let frontiere = [...vus];
    let partiel = false;
    let releves = 0;
    while (frontiere.length > 0 && !partiel) {
      const suivants: string[] = [];
      for (const lot of lots(frontiere, PARENTS_PAR_REQUETE)) {
        if (releves >= RELEVES_MAX || vus.size >= DOSSIERS_EXPLORES_MAX) {
          partiel = true;
          break;
        }
        releves++;
        const { elements, tronque } = await lister(`mimeType = '${TYPE_DOSSIER}' and trashed = false and ${enfantsDe(lot)}`, DOSSIERS_EXPLORES_MAX);
        if (tronque) partiel = true;
        for (const e of elements) {
          if (vus.has(e.id)) continue;
          if (vus.size >= DOSSIERS_EXPLORES_MAX) {
            partiel = true;
            break;
          }
          vus.add(e.id);
          suivants.push(e.id);
        }
      }
      frontiere = suivants;
    }
    return { dossiers: [...vus], partiel };
  };

  const obtenir = async (adresse: string, octetsMax: number) => {
    let cible = adresse;
    // Trois adresses au plus : celle qu'on demande, et deux renvois.
    for (let saut = 0; saut < 3; saut++) {
      const regle = cibleDeTelechargement(cible);
      if (!regle) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
      const r = await binaire({ adresse: cible, enTetes: regle.avecJeton ? { Authorization: `Bearer ${jeton}` } : {}, octetsMax });
      if (r.statut >= 300 && r.statut < 400 && r.suite) {
        try {
          cible = new URL(r.suite, cible).toString();
        } catch {
          throw new ErreurDeFournisseur("requete", r.statut, "adresse_refusee");
        }
        continue;
      }
      if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
      if (r.depasse) throw new FichierTropGros();
      if (r.statut >= 200 && r.statut < 300 && r.octets) return r;
      const raison = raisonGoogle(r.corps);
      // Un document Google que Drive ne sait ni télécharger ni exporter.
      if (raison === "fileNotDownloadable" || raison === "fileNotExportable") throw new SansContenu();
      throw new ErreurDeFournisseur(natureDe(r.statut, raison), r.statut, raison);
    }
    throw new ErreurDeFournisseur("requete", 0, "trop_de_renvois");
  };

  return {
    sousDossiers: (parent, max) =>
      lister(`mimeType = '${TYPE_DOSSIER}' and ${litteral(parent ?? "root")} in parents and trashed = false`, max, "name"),

    contenu: (dossier, max) => lister(`${litteral(dossier)} in parents and trashed = false`, max, "folder,name"),

    element: async (id) => {
      try {
        const lu = await appeler<unknown>(`${FICHIERS}/${encodeURIComponent(id)}?${new URLSearchParams({ fields: CHAMPS }).toString()}`);
        return enElement(lu);
      } catch (err) {
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return null;
        throw err;
      }
    },

    chercher: async (racines, mots, max) => {
      const recherche = motsDeRecherche(mots);
      if (!recherche || racines.length === 0) return { elements: [], tronque: false, partiel: false };
      const { dossiers, partiel } = await arborescence(racines);
      const trouves = new Map<string, Element>();
      let tronque = false;
      for (const lot of lots(dossiers, PARENTS_PAR_REQUETE)) {
        if (trouves.size >= max) {
          tronque = true;
          break;
        }
        const lu = await lister(`fullText contains ${litteral(recherche)} and trashed = false and ${enfantsDe(lot)}`, max - trouves.size);
        if (lu.tronque) tronque = true;
        for (const e of lu.elements) trouves.set(e.id, e);
      }
      return { elements: [...trouves.values()].slice(0, max), tronque, partiel };
    },

    telecharger: async (e, octetsMax) => {
      if (e.genre !== "fichier") throw new SansContenu();
      const natif = e.type?.startsWith(NATIFS) ?? false;
      const exporte = natif && e.type ? EXPORTS[e.type] : undefined;
      if (natif && !exporte) throw new SansContenu();
      const adresse = exporte
        ? `${FICHIERS}/${encodeURIComponent(e.id)}/export?${new URLSearchParams({ mimeType: exporte.type }).toString()}`
        : `${FICHIERS}/${encodeURIComponent(e.id)}?${new URLSearchParams({ alt: "media" }).toString()}`;
      const r = await obtenir(adresse, octetsMax);
      return {
        octets: r.octets as Uint8Array,
        nom: exporte ? `${e.nom}${exporte.extension}` : e.nom,
        type: exporte ? exporte.type : (e.type ?? r.type),
      };
    },
  };
}
