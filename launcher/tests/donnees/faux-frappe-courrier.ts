import type { FrappeDuCourrier } from "@/lib/mail/envoi-microsoft";

/**
 * Un faux Frappe, en mémoire, pour l'envoi par Microsoft 365 : les documents
 * que l'envoi crée, lit, corrige et retire, et les fichiers qu'il va chercher.
 *
 * ⚠️  Il ne dit rien de ce que le vrai Frappe accepte : seulement de l'ORDRE et
 *     du CONTENU de ce que nous lui demandons. Qu'il laisse bien créer un
 *     message « envoyé » par l'API, et le compte de service le corriger, se
 *     constate sur un vrai site (`ops/AGENDAS-RELIES.md`, l'essai du courrier).
 */

export interface FauxFrappe extends FrappeDuCourrier {
  documents: Map<string, Record<string, unknown>>;
  fichiers: Map<string, Buffer>;
  pdfs: Map<string, Buffer>;
  /** Chaque demande reçue, dans l'ordre : « creer Communication ». */
  journal: string[];
  /** La prochaine demande qui commence ainsi échoue. */
  casser: (debut: string, erreur?: Error) => void;
  /** Les documents d'un type, dans l'ordre de création. */
  de: (doctype: string) => Array<Record<string, unknown> & { name: string }>;
}

export function fauxFrappe(): FauxFrappe {
  const documents = new Map<string, Record<string, unknown>>();
  const fichiers = new Map<string, Buffer>();
  const pdfs = new Map<string, Buffer>();
  const journal: string[] = [];
  const casses: Array<{ debut: string; erreur: Error }> = [];
  const compteurs = new Map<string, number>();
  const cle = (doctype: string, nom: string) => `${doctype}/${nom}`;

  const noter = (appel: string) => {
    journal.push(appel);
    const i = casses.findIndex((c) => appel.startsWith(c.debut));
    if (i >= 0) throw casses.splice(i, 1)[0].erreur;
  };

  return {
    documents,
    fichiers,
    pdfs,
    journal,
    casser: (debut, erreur = new Error("Frappe ne répond pas")) => void casses.push({ debut, erreur }),
    de: (doctype) =>
      [...documents.entries()]
        .filter(([k]) => k.startsWith(`${doctype}/`))
        .map(([k, v]) => ({ ...v, name: k.slice(doctype.length + 1) })),

    async creer(doctype, valeurs) {
      noter(`creer ${doctype}`);
      const n = (compteurs.get(doctype) ?? 0) + 1;
      compteurs.set(doctype, n);
      const nom = `${doctype === "Communication" ? "COMM" : "DOC"}-${String(n).padStart(4, "0")}`;
      documents.set(cle(doctype, nom), { ...valeurs });
      return nom;
    },
    async maj(doctype, nom, valeurs) {
      noter(`maj ${doctype} ${nom}`);
      const doc = documents.get(cle(doctype, nom));
      if (!doc) throw new Error("introuvable");
      Object.assign(doc, valeurs);
    },
    async supprimer(doctype, nom) {
      noter(`supprimer ${doctype} ${nom}`);
      documents.delete(cle(doctype, nom));
    },
    async lire<T>(doctype: string, nom: string, champs: string[]): Promise<T | null> {
      noter(`lire ${doctype} ${nom}`);
      const doc = documents.get(cle(doctype, nom));
      if (!doc) return null;
      // Comme le vrai : seuls les champs demandés reviennent.
      return Object.fromEntries(champs.map((c) => [c, c === "name" ? nom : (doc[c] ?? null)])) as T;
    },
    async fichier(url, nom) {
      noter(`fichier ${url} ${nom}`);
      const octets = fichiers.get(url);
      if (!octets) throw new Error("fichier introuvable");
      return octets;
    },
    async pdf(doctype, nom) {
      noter(`pdf ${doctype} ${nom}`);
      const octets = pdfs.get(cle(doctype, nom));
      if (!octets) throw new Error("PDF non rendu");
      return octets;
    },
  };
}
