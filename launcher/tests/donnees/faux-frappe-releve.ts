import { OBJET_DE_RENVOI, PREFIXE_EN_COURS, RefusDefinitif, type FrappeDeLaReleve, type MessageACopier, type Parent } from "@/lib/mail/releve";

/**
 * Un faux Frappe pour la relève, en mémoire : les messages d'un site, derrière
 * l'interface que la relève emploie (`FrappeDeLaReleve`).
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE FRAPPE RÉPOND AINSI. Ce qu'il fait d'un vrai
 *     message — ses droits, ses dates, ses refus — est éprouvé contre un vrai
 *     Frappe (`./ops/essai-reception-frappe.sh`). Celui-ci sert à éprouver NOTRE
 *     logique : l'ordre des écritures, la reprise après une panne, ce qu'un
 *     refus laisse derrière lui.
 */

export interface MessageChezFrappe {
  nom: string;
  /** Le compte de messagerie auquel il est rattaché — la boîte. */
  compte: string;
  identifiant: string;
  recuLe: number;
  objet: string;
  expediteur: string;
  html: string | null;
  texte: string | null;
  parent: Parent | null;
  pieces: string[];
  /** `finir` a été appelé : le message porte son identifiant définitif. */
  fini: boolean;
}

type Operation = "etat" | "connus" | "parent" | "creer" | "joindre" | "finir" | "retirer";

export interface FauxFrappeDeReleve {
  messages: MessageChezFrappe[];
  /** Chaque écriture ou lecture, dans l'ordre : « creer <identifiant> », « joindre <nom de pièce> »… */
  journal: string[];
  /** Les identifiants (sans préfixe provisoire) que ce Frappe refuse en entier, définitivement. */
  refuseLeMessage: Set<string>;
  /** Refuse-t-il jusqu'à la fiche de renvoi ? Alors ce n'est plus le message qui est en cause. */
  refuseLeRenvoi: boolean;
  /** Les noms de pièces qu'il refuse, définitivement (un PDF mal formé). */
  refuseLaPiece: Set<string>;
  /** La prochaine opération de ce nom lève cette erreur — une PANNE. S'empile. */
  panne: (operation: Operation, erreur: Error, si?: (detail: string) => boolean) => void;
  /** Un message déjà chez Frappe, hors relève : celui qu'on a ENVOYÉ depuis NØDE OS, rattaché à un document. */
  poser: (m: { identifiant: string; compte?: string; doctype?: string | null; document?: string | null }) => string;
  /** Ce que la relève emploie, pour UNE boîte. */
  pour: (compte: string) => FrappeDeLaReleve;
}

export function fauxFrappeDeReleve(): FauxFrappeDeReleve {
  const messages: MessageChezFrappe[] = [];
  const journal: string[] = [];
  const pannes: Array<{ operation: Operation; erreur: Error; si?: (detail: string) => boolean }> = [];
  let compteur = 0;
  const neuf = () => `COMM-${String(++compteur).padStart(4, "0")}`;

  const faux: FauxFrappeDeReleve = {
    messages,
    journal,
    refuseLeMessage: new Set(),
    refuseLeRenvoi: false,
    refuseLaPiece: new Set(),
    panne: (operation, erreur, si) => void pannes.push({ operation, erreur, si }),
    poser: (m) => {
      const nom = neuf();
      messages.push({
        nom,
        compte: m.compte ?? "autre-boite",
        identifiant: m.identifiant,
        recuLe: 0,
        objet: "(posé par l'essai)",
        expediteur: "",
        html: null,
        texte: null,
        parent: m.doctype && m.document ? { nom: "", doctype: m.doctype, document: m.document } : null,
        pieces: [],
        fini: true,
      });
      return nom;
    },
    pour: (compte) => {
      const tomber = (operation: Operation, detail: string) => {
        journal.push(`${operation} ${detail}`);
        const i = pannes.findIndex((p) => p.operation === operation && (!p.si || p.si(detail)));
        if (i >= 0) throw pannes.splice(i, 1)[0].erreur;
      };
      const trouver = (nom: string) => messages.find((m) => m.nom === nom);

      return {
        etat: async (identifiant) => {
          tomber("etat", identifiant);
          const siens = messages.filter((m) => m.compte === compte);
          return {
            copie: siens.some((m) => m.identifiant === identifiant),
            enCours: siens.filter((m) => m.identifiant === `${PREFIXE_EN_COURS}${identifiant}`).map((m) => m.nom),
          };
        },

        connus: async (identifiants) => {
          tomber("connus", String(identifiants.length));
          // Les seuls identifiants DÉFINITIFS de cette boîte : une copie restée en chemin est à refaire.
          const siens = new Set(messages.filter((m) => m.compte === compte).map((m) => m.identifiant));
          return new Set(identifiants.filter((id) => siens.has(id)));
        },

        parent: async (identifiants) => {
          tomber("parent", identifiants.join(","));
          // Dans l'ordre DONNÉ, et sur tout le site : la réponse arrive dans une
          // boîte, le message d'origine a pu partir d'une autre.
          for (const id of identifiants) {
            const m = messages.find((x) => x.identifiant === id);
            if (m) return { nom: m.nom, doctype: m.parent?.doctype ?? null, document: m.parent?.document ?? null };
          }
          return null;
        },

        creer: async (m: MessageACopier) => {
          tomber("creer", m.identifiant);
          const renvoi = m.objet === OBJET_DE_RENVOI;
          const sansPrefixe = m.identifiant.startsWith(PREFIXE_EN_COURS) ? m.identifiant.slice(PREFIXE_EN_COURS.length) : m.identifiant;
          if (renvoi ? faux.refuseLeRenvoi : faux.refuseLeMessage.has(sansPrefixe)) throw new RefusDefinitif();
          const nom = neuf();
          messages.push({
            nom,
            compte,
            identifiant: m.identifiant,
            recuLe: m.recuLe,
            objet: m.objet,
            expediteur: m.expediteur,
            html: m.html,
            texte: m.texte,
            parent: m.parent,
            pieces: [],
            fini: !m.identifiant.startsWith(PREFIXE_EN_COURS),
          });
          return nom;
        },

        joindre: async (message, piece) => {
          tomber("joindre", piece.nom);
          const m = trouver(message);
          if (!m) throw new Error(`joindre : message ${message} inconnu de l'essai`);
          if (faux.refuseLaPiece.has(piece.nom)) return "refusee";
          m.pieces.push(piece.nom);
          return "jointe";
        },

        finir: async (message, v) => {
          tomber("finir", v.identifiant);
          const m = trouver(message);
          if (!m) throw new Error(`finir : message ${message} inconnu de l'essai`);
          m.identifiant = v.identifiant;
          m.html = v.html;
          m.texte = v.texte;
          m.fini = true;
        },

        retirer: async (message) => {
          tomber("retirer", message);
          const i = messages.findIndex((m) => m.nom === message);
          if (i >= 0) messages.splice(i, 1);
        },
      };
    },
  };
  return faux;
}
