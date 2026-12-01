import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { TAILLE_MAX_OCTETS, natureParId, type Nature, type NatureId } from "@/lib/rangement/natures";
import { cheminDeRangement, nomDeFichier } from "@/lib/rangement/nommage";
import { DossierAbsent, type Stockage } from "@/lib/rangement/stockage";

/**
 * La passe du rangement : ce qui a été validé depuis la dernière fois est
 * déposé, en PDF, dans le dossier de NØDE OS chez la personne.
 *
 * Ce module ne connaît ni la base, ni Frappe, ni Google, ni Microsoft : tout
 * lui est donné (`MoyensDeRangement`). C'est ce qui permet de l'éprouver en
 * entier, coupures comprises, sans rien joindre.
 *
 * ── Un document n'est jamais déposé deux fois ───────────────────────────────
 *
 * Avant de déposer, une ligne est écrite en base avec une CLÉ. Si la passe est
 * coupée après le dépôt et avant de l'avoir noté, la suivante retrouve le
 * fichier chez le fournisseur par cette clé, et note seulement. C'est le même
 * dessin que le miroir d'agenda.
 *
 * ── Une fois préparé, un document est SUIVI ─────────────────────────────────
 *
 * Le curseur (« où en est-on dans les documents de Frappe ») avance dès que la
 * ligne d'un document existe, que son dépôt ait réussi ou non : c'est la ligne
 * qui porte la suite, pas le curseur. Un document dont le PDF ne sort pas ne
 * bloque donc pas ceux qui le suivent — et il est réessayé : trois passes de
 * suite, puis une fois par jour, dix fois en tout.
 *
 * ── Ce qui arrête la passe, et ce qui n'arrête qu'un document ───────────────
 *
 * Un refus du STOCKAGE (jeton, droit, quota, panne) remonte tel quel : il vaut
 * pour tous les documents, et c'est à l'appelant de dire à qui d'agir. Un refus
 * sur UN document (son PDF ne sort pas, il est trop lourd) est noté sur sa
 * ligne, et la passe continue.
 */

/** Essais d'affilée, d'une passe à la suivante. Au-delà : un par jour. */
export const ESSAIS_DE_SUITE = 3;
/** Au-delà, le document n'est plus réessayé : l'écran le nomme. */
export const ESSAIS_MAX = 10;
export const TAILLE_DE_PAGE = 50;
/** Au plus dix pages par nature et par passe : au-delà, la suite attend la passe suivante. */
export const PAGES_MAX = 10;

/** Un document validé, tel que Frappe le liste. */
export interface DocumentARanger {
  /** Son numéro (« ACC-SINV-2026-00012 »). */
  nom: string;
  tiers: string | null;
  /** Sa date, AAAA-MM-JJ. */
  date: string | null;
  /** Sa dernière modification, telle que Frappe l'écrit. */
  modifie: string;
}

/** Pourquoi UN document n'a pas été rangé, sans que le rangement soit en cause. */
export type MotifDeRefus =
  /** Frappe refuse d'en produire le PDF (droit, modèle d'impression en erreur). */
  | "pdf_refuse"
  /** Frappe a répondu, mais pas par un PDF. */
  | "pdf_illisible"
  /** Le document n'existe plus sous ce numéro. */
  | "introuvable"
  | "trop_lourd";

export class DocumentRefuse extends Error {
  readonly motif: MotifDeRefus;
  constructor(motif: MotifDeRefus) {
    super(`Le document n'a pas pu être préparé (${motif}).`);
    this.name = "DocumentRefuse";
    this.motif = motif;
  }
}

/** Frappe ne répond pas : la passe s'arrête là, et rien n'est compté contre aucun document. */
export class LectureIndisponible extends Error {
  constructor() {
    super("Les documents de l'entreprise ne sont pas joignables pour l'instant.");
    this.name = "LectureIndisponible";
  }
}

/** Frappe refuse au compte de service la lecture de CE type de document : il est écarté, les autres continuent. */
export class LectureRefusee extends Error {
  constructor() {
    super("La lecture de ce type de document est refusée.");
    this.name = "LectureRefusee";
  }
}

export interface LigneDeFichier {
  nature: NatureId;
  document: string;
  /** « Factures/2026 ». */
  chemin: string;
  /** Le nom du fichier. */
  nom: string;
  cle: string;
}

/** La mémoire d'UN rangement, telle que la passe la manipule. */
export interface MemoireDeRangement {
  /** Parmi ces documents, ceux qui ont déjà une ligne — rangés ou en cours. */
  connus(nature: NatureId, documents: readonly string[]): Promise<Set<string>>;
  /** Les dépôts à reprendre, les plus anciens d'abord. */
  aReprendre(max: number): Promise<LigneDeFichier[]>;
  /** Avant tout dépôt : la ligne, et sa clé. */
  preparer(l: LigneDeFichier): Promise<void>;
  /** Un essai commence : c'est de cet instant que se compte le délai avant le suivant. */
  tenter(nature: NatureId, document: string): Promise<void>;
  confirmer(nature: NatureId, document: string, fichier: string): Promise<void>;
  /** `definitif` : inutile de réessayer (un document trop lourd le sera encore demain). */
  echouer(nature: NatureId, document: string, motif: MotifDeRefus, definitif: boolean): Promise<void>;
  poserRacine(id: string, lien: string | null): Promise<void>;
  /** `null` : cet identifiant ne vaut plus, on l'oublie. */
  poserDossier(chemin: string, id: string | null): Promise<void>;
  poserCurseur(nature: NatureId, horodatage: string): Promise<void>;
}

export interface MoyensDeRangement {
  stockage: Stockage;
  memoire: MemoireDeRangement;
  /**
   * Les documents validés de cette nature, modifiés à partir de `depuis`
   * (compris), du plus ancien au plus récent, page par page.
   */
  lister: (nature: Nature, depuis: string, page: number) => Promise<DocumentARanger[]>;
  /** Le PDF d'un document. Lève `DocumentRefuse` quand c'est LUI qui pose problème. */
  pdf: (nature: Nature, document: string) => Promise<Uint8Array>;
  /** Une clé de dépôt neuve. */
  cle: () => string;
}

export interface EtatDeRangement {
  natures: readonly NatureId[];
  /** D'où part le rangement, pour une nature qui n'a pas encore de curseur. */
  depuis: string;
  curseurs: Readonly<Record<string, string>>;
  racine: string | null;
  lien: string | null;
  dossiers: Readonly<Record<string, string>>;
}

export interface BilanDeRangement {
  /** Déposés à cette passe. */
  ranges: number;
  /** Déjà chez le fournisseur : un dépôt coupé avant d'avoir été noté. */
  retrouves: number;
  /** Documents dont l'essai de cette passe n'a pas abouti. */
  refuses: number;
  /** Il en reste : la suite à la passe suivante. */
  reste: boolean;
  /** Les natures que Frappe a refusé de laisser lire. */
  ecartees: NatureId[];
}

type Issue = "range" | "retrouve" | "refuse";

export async function executerRangement(
  moyens: MoyensDeRangement,
  etat: EtatDeRangement,
  /** Le nombre de documents que cette passe s'autorise à traiter. */
  budget: number,
): Promise<BilanDeRangement> {
  const { stockage, memoire } = moyens;
  const bilan: BilanDeRangement = { ranges: 0, retrouves: 0, refuses: 0, reste: false, ecartees: [] };
  const compter = (issue: Issue) => {
    if (issue === "range") bilan.ranges++;
    else if (issue === "retrouve") bilan.retrouves++;
    else bilan.refuses++;
  };
  let reste = Math.max(0, budget);

  // ── Le dossier de NØDE OS ─────────────────────────────────────────────────
  // Vérifié à CHAQUE passe, avant tout dépôt : y déposer alors que la personne
  // l'a mis à la corbeille rangerait ses factures là où elle ne les verra pas.
  const racine = await stockage.racine(etat.racine);
  if (racine.id !== etat.racine || racine.lien !== etat.lien) await memoire.poserRacine(racine.id, racine.lien);

  const dossiers = new Map(Object.entries(etat.dossiers));
  const dossierDe = async (chemin: string): Promise<string> => {
    const connu = dossiers.get(chemin);
    if (connu) return connu;
    const [haut, bas] = chemin.split("/");
    let parent = dossiers.get(haut);
    if (!parent) {
      parent = await stockage.dossier(racine.id, haut);
      dossiers.set(haut, parent);
      await memoire.poserDossier(haut, parent);
    }
    const id = await stockage.dossier(parent, bas);
    dossiers.set(chemin, id);
    await memoire.poserDossier(chemin, id);
    return id;
  };
  const oublier = async (chemin: string) => {
    for (const c of [chemin, chemin.split("/")[0]]) {
      if (!dossiers.delete(c)) continue;
      await memoire.poserDossier(c, null);
    }
  };

  const deposer = async (l: LigneDeFichier, dejaTente: boolean): Promise<Issue> => {
    const nature = natureParId(l.nature);
    if (!nature) return "refuse";
    await memoire.tenter(l.nature, l.document);
    for (let tour = 0; ; tour++) {
      try {
        const parent = await dossierDe(l.chemin);
        if (dejaTente) {
          const deja = await stockage.retrouver({ parent, nom: l.nom, cle: l.cle });
          if (deja) {
            await memoire.confirmer(l.nature, l.document, deja);
            return "retrouve";
          }
        }
        let octets: Uint8Array;
        try {
          octets = await moyens.pdf(nature, l.document);
        } catch (err) {
          if (!(err instanceof DocumentRefuse)) throw err;
          await memoire.echouer(l.nature, l.document, err.motif, false);
          return "refuse";
        }
        if (octets.byteLength > TAILLE_MAX_OCTETS) {
          await memoire.echouer(l.nature, l.document, "trop_lourd", true);
          return "refuse";
        }
        const fichier = await stockage.deposer({ parent, nom: l.nom, octets, type: "application/pdf", cle: l.cle });
        await memoire.confirmer(l.nature, l.document, fichier);
        return "range";
      } catch (err) {
        if (!(err instanceof ErreurDeFournisseur) || err.nature !== "absent") throw err;
        // Un sous-dossier gardé en mémoire que la personne a supprimé : on
        // l'oublie et on recommence UNE fois, en le recréant. Absent une
        // seconde fois, c'est le dossier de NØDE OS lui-même qui a disparu
        // pendant la passe.
        if (tour > 0) throw new DossierAbsent();
        await oublier(l.chemin);
      }
    }
  };

  // ── 1. Les dépôts à reprendre ─────────────────────────────────────────────
  // D'abord : ce sont les plus anciens. Mais pas plus de la moitié du budget —
  // dix documents qui ne sortent pas ne doivent pas priver les nouveaux de leur
  // passe.
  for (const l of await memoire.aReprendre(Math.ceil(reste / 2))) {
    if (reste <= 0) break;
    reste--;
    compter(await deposer(l, true));
  }

  // ── 2. Ce qui a été validé depuis ─────────────────────────────────────────
  for (const id of etat.natures) {
    const nature = natureParId(id);
    if (!nature) continue;
    const curseur = etat.curseurs[id] || etat.depuis;
    let avance = curseur;
    try {
      pages: for (let page = 0; page < PAGES_MAX; page++) {
        const documents = await moyens.lister(nature, curseur, page);
        const connus = await memoire.connus(id, documents.map((d) => d.nom));
        for (const d of documents) {
          if (!connus.has(d.nom)) {
            if (reste <= 0) {
              bilan.reste = true;
              break pages;
            }
            reste--;
            const [haut, bas] = cheminDeRangement(id, d);
            const ligne: LigneDeFichier = { nature: id, document: d.nom, chemin: `${haut}/${bas}`, nom: nomDeFichier(d), cle: moyens.cle() };
            await memoire.preparer(ligne);
            // ⚠️  Le curseur avance AVANT le dépôt : la ligne existe, c'est elle
            //     qui porte la suite. S'il n'avançait qu'après, un document
            //     dont le dépôt échoue serait relu à chaque passe — et pris
            //     pour connu, donc jamais pour nouveau : sans dommage, mais le
            //     curseur resterait derrière lui pour toujours.
            avance = d.modifie;
            compter(await deposer(ligne, false));
          } else {
            avance = d.modifie;
          }
        }
        if (documents.length < TAILLE_DE_PAGE) break;
        // Une page pleine au dernier tour : il y en a sans doute d'autres.
        if (page === PAGES_MAX - 1) bilan.reste = true;
      }
    } catch (err) {
      if (!(err instanceof LectureRefusee)) throw err;
      bilan.ecartees.push(id);
    } finally {
      // Même si la passe s'arrête là : ce qui a été préparé n'a pas à être relu.
      if (avance !== curseur) await memoire.poserCurseur(id, avance);
    }
  }

  return bilan;
}

/** Ce que la dernière passe a fait, en une phrase — celle que l'écran montre comme preuve. */
export function phraseDuBilan(b: BilanDeRangement, total: number): string {
  const s = (n: number) => (n > 1 ? "s" : "");
  const faits = b.ranges + b.retrouves;
  const parties: string[] = [];
  if (faits > 0) parties.push(`${faits} document${s(faits)} déposé${s(faits)}`);
  if (b.refuses > 0) parties.push(`${b.refuses} qui n'${b.refuses > 1 ? "ont" : "a"} pas pu l'être`);
  const debut = parties.length > 0 ? parties.join(", ") : "rien de nouveau à ranger";
  const suite = b.reste ? " — la suite dans quelques minutes" : "";
  return `${debut}${suite}. ${total} document${s(total)} dans votre dossier.`;
}
