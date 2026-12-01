import "server-only";

import { ErreurDeFournisseur, type Graph } from "@/lib/microsoft365/graph";
import { SansStockage, StockagePlein, type Stockage } from "@/lib/rangement/stockage";

/**
 * OneDrive, pour le rangement des documents : le dossier de l'application, un
 * sous-dossier, un fichier.
 *
 * ── Le dossier de l'application, et lui seul ────────────────────────────────
 *
 * `Files.ReadWrite.AppFolder` n'ouvre qu'UN dossier du OneDrive de la personne :
 * `Apps/<nom de l'application>`, que Microsoft crée à la première demande et
 * qu'il sait retrouver par un alias fixe (`special/approot`), même renommé ou
 * déplacé. Relevé dans la documentation de Graph le 07/10/2026 : « The service
 * automatically limits access to a single folder ». Tout ce qui suit s'adresse
 * donc à partir de ce dossier — jamais de la racine du OneDrive.
 *
 * ⚠️  S'il est supprimé, Microsoft le RECRÉE à la demande suivante : il n'y a
 *     pas ici de « dossier absent » comme chez Google. La personne qui ne veut
 *     plus du rangement l'arrête à l'écran.
 *
 * ── Déposer deux fois ne fait pas deux fichiers ─────────────────────────────
 *
 * Le dépôt se fait par le NOM (`conflictBehavior=replace`) : rejouer un dépôt
 * interrompu remplace le fichier par lui-même.
 *
 * ⚠️  Écrit contre la documentation, éprouvé contre un double
 *     (`tests/donnees/faux-graph.ts`). Aucun vrai OneDrive n'a encore reçu un
 *     fichier de NØDE OS : `ops/RANGEMENT-DOCUMENTS.md`.
 */

/** Graph dit « plus de place » par ce code, sous un 507 ou un 403. */
const PLEIN = new Set(["quotaLimitReached", "insufficientStorage"]);

/** Un nom dans une adresse « par chemin » : tout y est encodé, apostrophe comprise. */
const dansLeChemin = (nom: string) => encodeURIComponent(nom).replace(/'/g, "%27");

export function oneDrive(graph: Graph): Stockage {
  /** Traduit ce qui, pour un stockage, veut dire autre chose que pour un agenda. */
  const traduire = async <T>(appel: () => Promise<T>): Promise<T> => {
    try {
      return await appel();
    } catch (err) {
      if (err instanceof ErreurDeFournisseur && (PLEIN.has(err.code) || err.statut === 507)) throw new StockagePlein();
      throw err;
    }
  };

  const parNom = async (parent: string, nom: string): Promise<string | null> => {
    try {
      const lu = await graph.appeler<{ id?: unknown }>("GET", `/me/drive/items/${encodeURIComponent(parent)}:/${dansLeChemin(nom)}?$select=id`);
      return typeof lu?.id === "string" && lu.id ? lu.id : null;
    } catch (err) {
      if (err instanceof ErreurDeFournisseur && err.nature === "absent") return null;
      throw err;
    }
  };

  return {
    // `connue` ne sert pas : l'alias retrouve le dossier, et le recrée au besoin.
    racine: async () => {
      let lu: { id?: unknown; webUrl?: unknown };
      try {
        lu = await graph.appeler("GET", "/me/drive/special/approot?$select=id,webUrl");
      } catch (err) {
        // 404 sur l'alias lui-même : ce compte n'a pas de OneDrive (licence
        // sans stockage, ou OneDrive jamais ouvert). Rien à quoi réessayer.
        if (err instanceof ErreurDeFournisseur && (err.nature === "absent" || err.nature === "boite")) throw new SansStockage();
        throw err;
      }
      if (typeof lu?.id !== "string" || !lu.id) throw new ErreurDeFournisseur("panne", 200, "reponse_illisible");
      return { id: lu.id, lien: typeof lu.webUrl === "string" ? lu.webUrl : null };
    },

    dossier: async (parent, nom) => {
      const existant = await parNom(parent, nom);
      if (existant) return existant;
      try {
        const cree = await traduire(() =>
          graph.appeler<{ id?: unknown }>("POST", `/me/drive/items/${encodeURIComponent(parent)}/children`, {
            name: nom,
            folder: {},
            "@microsoft.graph.conflictBehavior": "fail",
          }),
        );
        if (typeof cree?.id !== "string" || !cree.id) throw new ErreurDeFournisseur("panne", 200, "reponse_illisible");
        return cree.id;
      } catch (err) {
        // Créé entre-temps par une autre passe : il existe, c'est ce qu'on voulait.
        if (err instanceof ErreurDeFournisseur && err.nature === "conflit") {
          const depuis = await parNom(parent, nom);
          if (depuis) return depuis;
        }
        throw err;
      }
    },

    deposer: async ({ parent, nom, octets, type }) => {
      const lu = await traduire(() =>
        graph.televerser<{ id?: unknown }>(
          `/me/drive/items/${encodeURIComponent(parent)}:/${dansLeChemin(nom)}:/content?@microsoft.graph.conflictBehavior=replace`,
          octets,
          type,
        ),
      );
      if (typeof lu?.id !== "string" || !lu.id) throw new ErreurDeFournisseur("panne", 200, "reponse_illisible");
      return lu.id;
    },

    retrouver: ({ parent, nom }) => parNom(parent, nom),
  };
}
