import "server-only";

import {
  FichierTropGros,
  SansContenu,
  nomPropre,
  transportBinaireReel,
  type Element,
  type Explorateur,
  type TransportBinaire,
} from "@/lib/dossiers/explorateur";
import { ErreurDeFournisseur, litteral, natureDe, type Graph } from "@/lib/microsoft365/graph";
import { adressePublique } from "@/lib/web/adresses";

/**
 * OneDrive, pour la lecture des dossiers par l'assistant : lister, relire,
 * chercher, télécharger. Rien qui écrive.
 *
 * ── Le OneDrive de la personne, et lui seul ─────────────────────────────────
 *
 * Tout s'adresse à `/me/drive` : son espace à elle. Ni les bibliothèques
 * SharePoint de son entreprise, ni ce que d'autres ont partagé avec elle — un
 * élément qui vient d'ailleurs (`remoteItem`) est ignoré, comme un carnet
 * OneNote (`package`), qui n'est ni un dossier ni un fichier.
 *
 * ── Chercher SOUS un dossier, chez Microsoft ────────────────────────────────
 *
 * Graph annonce que la recherche peut porter « sur l'arborescence d'un
 * dossier » ; les adresses qu'il documente partent pourtant toutes de la
 * racine (relevé dans sa documentation le 10/10/2026). On adresse donc la
 * recherche au dossier ouvert — et on ne s'y fie PAS : chaque résultat est
 * resitué par ses parents avant d'être montré (`lib/dossiers/enclos.ts`). Si
 * Graph rendait un jour tout le OneDrive, ce qui n'est pas sous un dossier
 * coché serait jeté ici, sans avoir été ni montré ni gardé.
 *
 * ── Le téléchargement ne porte PAS le jeton ─────────────────────────────────
 *
 * Graph ne sert pas les octets lui-même : il remet une adresse déjà
 * autorisée, valable quelques minutes (`@microsoft.graph.downloadUrl`), et
 * précise qu'aucun en-tête d'autorisation n'y est nécessaire. Aucun n'y part
 * donc : cette adresse-là, que nous n'avons pas écrite, ne reçoit pas de quoi
 * lire tout un OneDrive.
 *
 * ⚠️  Écrit contre la documentation de Microsoft, éprouvé contre un double
 *     (`tests/donnees/faux-dossiers.ts`). Aucun vrai OneDrive n'a encore été lu
 *     par ce code : `ops/LECTURE-DOSSIERS.md`.
 */

/** Ce qu'on demande d'un élément : de quoi le nommer, le situer, et savoir ce qu'il est. Rien de son contenu. */
const SELECTION = "id,name,size,file,folder,package,remoteItem,deleted,lastModifiedDateTime,parentReference,root";
/** Éléments balayés pour trouver les sous-dossiers d'un dossier : Graph ne sait pas ne rendre qu'eux. */
const BALAYAGE_MAX = 1000;
/** Dossiers ouverts interrogés par une même recherche. Au-delà, elle est dite partielle. */
export const RACINES_MAX = 10;

const objet = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null);

/** Ce que Graph rend d'un élément, ramené à ce que nous en gardons. `null` : rien que nous sachions parcourir. */
export function enElement(brut: unknown): Element | null {
  const b = objet(brut);
  if (!b || typeof b.id !== "string" || !b.id) return null;
  // Supprimé, rangé ailleurs que dans son OneDrive, ou carnet de notes.
  if (b.deleted || b.remoteItem || b.package) return null;
  const dossier = objet(b.folder) !== null;
  const fichier = objet(b.file);
  if (!dossier && !fichier) return null;
  const parent = objet(b.parentReference)?.id;
  const taille = typeof b.size === "number" ? b.size : Number.NaN;
  const type = fichier?.mimeType;
  return {
    id: b.id,
    nom: nomPropre(b.name),
    genre: dossier ? "dossier" : "fichier",
    type: !dossier && typeof type === "string" && type ? type : null,
    taille: Number.isFinite(taille) && taille >= 0 ? taille : null,
    modifieLe: typeof b.lastModifiedDateTime === "string" && b.lastModifiedDateTime ? b.lastModifiedDateTime : null,
    // La racine du OneDrive n'a pas de parent : c'est là que s'arrête toute remontée.
    parent: objet(b.root) === null && typeof parent === "string" && parent ? parent : null,
  };
}

/** Les mots d'une recherche, tels qu'ils peuvent entrer dans l'adresse d'une recherche de Graph. */
function motsDeRecherche(mots: string): string {
  // Ni barre oblique ni antislash (ils ne survivent pas à un segment
  // d'adresse), ni caractère de contrôle. L'apostrophe, elle, se double.
  return mots
    .replace(/[\\/]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

const parNom = (a: Element, b: Element) =>
  a.genre === b.genre ? a.nom.localeCompare(b.nom, "fr", { numeric: true, sensitivity: "base" }) : a.genre === "dossier" ? -1 : 1;

export function explorateurMicrosoft(graph: Graph, binaire: TransportBinaire = transportBinaireReel): Explorateur {
  const enfants = (dossier: string | null) =>
    `${dossier === null ? "/me/drive/root" : `/me/drive/items/${encodeURIComponent(dossier)}`}/children?$select=${SELECTION}&$top=200`;

  const elementsDe = (lignes: readonly unknown[]): Element[] => lignes.map(enElement).filter((e): e is Element => e !== null);

  return {
    sousDossiers: async (parent, max) => {
      const lignes = await graph.lister<unknown>(enfants(parent), { max: BALAYAGE_MAX });
      const dossiers = elementsDe(lignes)
        .filter((e) => e.genre === "dossier")
        .sort(parNom);
      return { elements: dossiers.slice(0, max), tronque: lignes.length >= BALAYAGE_MAX || dossiers.length > max };
    },

    contenu: async (dossier, max) => {
      // Un de plus que ce qu'on gardera : c'est ce qui dit s'il en restait.
      const lignes = await graph.lister<unknown>(enfants(dossier), { max: max + 1 });
      return { elements: elementsDe(lignes.slice(0, max)).sort(parNom), tronque: lignes.length > max };
    },

    element: async (id) => {
      try {
        return enElement(await graph.appeler<unknown>("GET", `/me/drive/items/${encodeURIComponent(id)}?$select=${SELECTION}`));
      } catch (err) {
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return null;
        throw err;
      }
    },

    chercher: async (racines, mots, max) => {
      const recherche = motsDeRecherche(mots);
      if (!recherche || racines.length === 0) return { elements: [], tronque: false, partiel: false };
      const interrogees = racines.slice(0, RACINES_MAX);
      const trouves = new Map<string, Element>();
      let tronque = false;
      for (const racine of interrogees) {
        if (trouves.size >= max) {
          tronque = true;
          break;
        }
        const chemin =
          `/me/drive/items/${encodeURIComponent(racine)}/search(q=${encodeURIComponent(litteral(recherche))})` +
          `?$select=${SELECTION}&$top=${max}`;
        const lignes = await graph.lister<unknown>(chemin, { max: max + 1 });
        if (lignes.length > max) tronque = true;
        for (const e of elementsDe(lignes)) trouves.set(e.id, e);
      }
      return { elements: [...trouves.values()].slice(0, max), tronque: tronque || trouves.size > max, partiel: racines.length > interrogees.length };
    },

    telecharger: async (e, octetsMax) => {
      if (e.genre !== "fichier") throw new SansContenu();
      // L'adresse est demandée À L'INSTANT : elle ne vaut que quelques minutes.
      const lu = objet(
        await graph.appeler<unknown>("GET", `/me/drive/items/${encodeURIComponent(e.id)}?$select=id,@microsoft.graph.downloadUrl`),
      );
      const remise = lu?.["@microsoft.graph.downloadUrl"];
      if (typeof remise !== "string" || !remise) throw new SansContenu();

      let cible = remise;
      // Deux adresses au plus : celle que Graph a remise, et un renvoi.
      for (let saut = 0; saut < 2; saut++) {
        const u = adressePublique(cible);
        if (!u || u.protocol !== "https:") throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
        // ⚠️  SANS jeton, et c'est voulu — voir l'en-tête de ce fichier.
        const r = await binaire({ adresse: u.toString(), enTetes: {}, octetsMax });
        if (r.statut >= 300 && r.statut < 400 && r.suite) {
          try {
            cible = new URL(r.suite, u).toString();
          } catch {
            throw new ErreurDeFournisseur("requete", r.statut, "adresse_refusee");
          }
          continue;
        }
        if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
        if (r.depasse) throw new FichierTropGros();
        if (r.statut >= 200 && r.statut < 300 && r.octets) return { octets: r.octets, nom: e.nom, type: e.type ?? r.type };
        throw new ErreurDeFournisseur(natureDe(r.statut, ""), r.statut, "telechargement");
      }
      throw new ErreurDeFournisseur("requete", 0, "trop_de_renvois");
    },
  };
}
