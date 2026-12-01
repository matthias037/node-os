import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import {
  PIECES_MAX_PAR_MESSAGE,
  PIECE_MAX_OCTETS,
  lireMessages,
  octetsDe,
  type MessageRecu,
  type PieceRecue,
} from "@/lib/microsoft365/reception";

/**
 * La relève d'une boîte Microsoft 365 : copier dans la messagerie de NØDE OS
 * les messages reçus depuis la dernière passe.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE FRAPPE FAISAIT TOUT SEUL, ET QUE CE MODULE REFAIT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Pour une boîte par mot de passe, Frappe relève lui-même en IMAP : il
 * reconnaît un message déjà entré, retrouve celui auquel il répond, enregistre
 * ses pièces jointes. Microsoft a retiré les mots de passe de ses boîtes : ici
 * c'est le launcher qui lit, par l'API de Microsoft, et qui enregistre chaque
 * message chez Frappe — où il devient un message comme un autre, que la liste,
 * le tri, la recherche et les fiches du CRM voient sans rien savoir de son
 * origine.
 *
 * ── Jamais deux fois le même message ────────────────────────────────────────
 *
 * Un message est reconnu à son `Message-ID`, que Frappe garde : avant d'en
 * copier un, on demande à Frappe s'il l'a déjà pour CETTE boîte. La relève peut
 * donc être rejouée autant qu'on veut — après une coupure, ou parce que le
 * dernier message traité revient à chaque passe (la borne est incluse).
 *
 * ── Jamais un message sans ses pièces, en silence ───────────────────────────
 *
 * Un message qui porte des pièces est d'abord enregistré sous un identifiant
 * PROVISOIRE, puis ses pièces lui sont jointes, puis il reçoit son identifiant
 * définitif. Si la passe meurt au milieu, la suivante retrouve le message
 * provisoire, le retire, et le refait en entier. Sans cela, un message copié à
 * moitié serait « déjà là » pour toujours, et ses pièces perdues sans que rien
 * ne le dise.
 *
 * Ce qui ne PEUT pas être copié — une pièce trop lourde, un PDF que Frappe
 * refuse, un message joint — est dit DANS le message : « ouvrez-le dans
 * Outlook ». Il y est toujours ; NØDE OS ne retire rien de la boîte.
 *
 * ── Jamais une boîte bloquée par UN message ─────────────────────────────────
 *
 * ⚠️  Mesuré sur un vrai Frappe le 08/10/2026 : un PDF mal formé fait lever une
 *     erreur à Frappe, à chaque essai. Si ce refus arrêtait la passe, elle
 *     buterait sur ce message toutes les cinq minutes, pour toujours, et plus
 *     rien n'arriverait derrière lui. Un refus qui ne changera pas
 *     (`RefusDefinitif`) ne l'arrête donc jamais : la pièce est dite « non
 *     copiée » ; et si c'est le message entier que Frappe refuse, une fiche de
 *     renvoi prend sa place — « un message reçu à telle heure est à lire dans
 *     Outlook ». Seule une PANNE arrête la passe.
 *
 * ── Jamais un message manqué parce qu'il est arrivé « dans le désordre » ────
 *
 * La relève suit une date : celle de la réception du dernier message traité.
 * Deux choses échappent à une date, et chacune a sa parade :
 *
 *   • un message peut devenir visible chez Microsoft quelques secondes APRÈS un
 *     message plus récent que lui. Chaque passe relit donc aussi les deux
 *     minutes d'avant son curseur (`RECOUVREMENT_MS`) : ce qui y est déjà copié
 *     est reconnu, ce qui manquait est pris ;
 *
 *   • un message peut ENTRER dans la boîte de réception longtemps après sa
 *     réception : sorti du courrier indésirable, ou remis là depuis un autre
 *     dossier. Il porte sa date d'origine, loin derrière le curseur. Une fois
 *     par heure, un RATTRAPAGE (`executerRattrapage`) survole donc les trois
 *     derniers jours de la boîte — sans les textes, c'est léger — et copie ce
 *     que Frappe n'a pas. Sans lui, la réponse d'un client repêchée dans les
 *     indésirables n'arriverait jamais ici, et une séquence commerciale
 *     continuerait de le relancer.
 *
 * ⚠️  Ce module ne touche ni au réseau ni à la base : tout lui est injecté
 *     (`MoyensDeReleve`). C'est ce qui permet de l'éprouver sans compte.
 */

/** Ce qui précède l'identifiant d'un message dont les pièces ne sont pas encore toutes jointes. */
export const PREFIXE_EN_COURS = "releve-en-cours:";

/** Combien de messages une passe de fond copie au plus, par boîte. Le reste attend la suivante. */
export const BUDGET = 20;
/** Au clic : la personne attend la réponse. */
export const BUDGET_A_L_ECRAN = 8;

/** Ce que chaque passe relit AVANT son curseur : un message devenu visible en retard y est repris. */
export const RECOUVREMENT_MS = 120_000;
/**
 * Jusqu'où une passe élargit sa lecture quand toute une page est déjà copiée
 * sans que le curseur ait bougé — une rafale reçue à la même seconde.
 */
export const LIGNES_MAX = 480;

/** Ce que le rattrapage survole : les trois derniers jours de la boîte de réception. */
export const FENETRE_DE_RATTRAPAGE_MS = 72 * 3_600_000;
/** Combien de messages il survole au plus — les plus récents d'abord. */
export const SURVOL_MAX = 500;
/** Combien d'identifiants il demande à Frappe à la fois. */
export const LOT_DE_CONNUS = 50;

/**
 * Frappe ne veut pas de CE message, ou de cette pièce — et le lui représenter
 * ne changerait rien. C'est à qui parle à Frappe de le dire (`releve-frappe.ts`
 * distingue un refus d'une panne) ; ce module en tire la conséquence.
 */
export class RefusDefinitif extends Error {
  constructor() {
    super("Frappe refuse ce contenu.");
    this.name = "RefusDefinitif";
  }
}

/** L'objet de la fiche qui tient la place d'un message que Frappe refuse. */
export const OBJET_DE_RENVOI = "Message à lire dans Outlook";

/** Ce que Frappe reçoit pour enregistrer un message. */
export interface MessageACopier {
  /** L'identifiant sous lequel il est enregistré — provisoire s'il reste des pièces à joindre. */
  identifiant: string;
  recuLe: number;
  objet: string;
  expediteur: string;
  expediteurNom: string | null;
  destinataires: string[];
  copies: string[];
  html: string | null;
  texte: string | null;
  /** Le message auquel il répond, et le document auquel ce message était rattaché. */
  parent: Parent | null;
}

export interface Parent {
  /** Le nom du message chez Frappe. */
  nom: string;
  doctype: string | null;
  document: string | null;
}

export interface FrappeDeLaReleve {
  /** Ce message est-il déjà dans CETTE boîte ? Et y a-t-il des copies restées en chemin ? */
  etat(identifiant: string): Promise<{ copie: boolean; enCours: string[] }>;
  /** Parmi ces identifiants, ceux qui sont déjà dans CETTE boîte, entiers. En UN appel : le rattrapage en demande des centaines. */
  connus(identifiants: readonly string[]): Promise<Set<string>>;
  /** Le premier de ces messages que le site connaît — dans l'ordre donné. */
  parent(identifiants: readonly string[]): Promise<Parent | null>;
  /** Enregistre le message, et rend son nom. */
  creer(m: MessageACopier): Promise<string>;
  /**
   * Joint une pièce. `refusee` : Frappe n'en veut pas (un PDF qui porte du
   * code, un fichier qu'il juge invalide) — c'est définitif pour CETTE pièce.
   * Une panne, elle, est levée.
   */
  joindre(message: string, piece: { nom: string; contenu: string }): Promise<"jointe" | "refusee">;
  /** Donne au message son identifiant définitif, et son texte s'il a fallu y ajouter une note. */
  finir(message: string, valeurs: { identifiant: string; pieces: number; html: string | null; texte: string | null }): Promise<void>;
  retirer(message: string): Promise<void>;
}

export interface MoyensDeReleve {
  /** Les messages reçus à partir de cet instant, du plus ancien au plus récent, `max` au plus. Lignes brutes. */
  lister(depuis: number, max: number): Promise<unknown[]>;
  /**
   * Le SURVOL : les mêmes messages, du plus récent au plus ancien, sans leur
   * texte ni leurs en-têtes — de quoi les reconnaître, rien de plus.
   */
  survoler(depuis: number, max: number): Promise<unknown[]>;
  /** UN message, en entier — `null` s'il n'est plus là. */
  message(id: string): Promise<unknown | null>;
  pieces(message: string): Promise<PieceRecue[]>;
  /** Le contenu d'une pièce, en base64 — `null` si Microsoft n'en rend pas. */
  contenu(message: string, piece: string): Promise<string | null>;
  frappe: FrappeDeLaReleve;
  /** L'adresse de la boîte. */
  adresse: string;
}

export interface BilanDeReleve {
  /** Messages copiés à cette passe. */
  copies: number;
  /** Déjà là : reconnus, et laissés tels quels. */
  dejaLa: number;
  /** Écartés : un brouillon, ou un message qu'on s'est envoyé à soi-même. */
  ignores: number;
  /** Rendus par Microsoft sans identifiant ou sans date lisibles. */
  illisibles: number;
  pieces: number;
  /** Pièces qui n'ont pas pu être copiées — dit dans le message concerné. */
  piecesNonCopiees: number;
  /** Messages que Frappe a refusés : une fiche de renvoi tient leur place. */
  aLireDansOutlook: number;
  /** Il reste probablement des messages : la passe suivante continue. */
  encore: boolean;
  /** Où la relève en est après cette passe. */
  curseur: number;
}

/** La passe s'est arrêtée en chemin : ce qui a été fait reste fait, et le curseur le sait. */
export class ReleveInterrompue extends Error {
  readonly bilan: BilanDeReleve;
  readonly cause: unknown;

  constructor(bilan: BilanDeReleve, cause: unknown) {
    super("La relève s'est arrêtée en chemin.");
    this.name = "ReleveInterrompue";
    this.bilan = bilan;
    this.cause = cause;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Ce qui est dit DANS le message quand tout n'a pas pu être copié
// ─────────────────────────────────────────────────────────────────────────────

const s = (n: number) => (n > 1 ? "s" : "");

/** Les phrases ajoutées au bas d'un message copié. Signées, pour qu'on ne les prenne pas pour celles de l'expéditeur. */
export function notesDeCopie(o: { tronque: boolean; nonCopiees: number }): string[] {
  return [
    o.tronque ? "ce message était trop long, sa fin n'a pas été copiée. Il est entier dans Outlook." : null,
    o.nonCopiees > 0
      ? // Sans dire pourquoi : trop lourde, refusée par Frappe, pas arrivée à temps — la phrase doit rester vraie dans tous les cas.
        `${o.nonCopiees} pièce${s(o.nonCopiees)} jointe${s(o.nonCopiees)} de ce message n'${o.nonCopiees > 1 ? "ont" : "a"} pas pu être copiée${s(o.nonCopiees)}. Vous ${o.nonCopiees > 1 ? "les" : "la"} retrouvez dans Outlook.`
      : null,
  ].filter((n): n is string => n !== null);
}

/** Le texte tel qu'il est enregistré : celui du message, puis nos notes s'il y en a. */
export function corpsACopier(m: Pick<MessageRecu, "html" | "texte" | "tronque">, nonCopiees: number): { html: string | null; texte: string | null } {
  const notes = notesDeCopie({ tronque: m.tronque, nonCopiees });
  if (notes.length === 0) return { html: m.html, texte: m.texte };
  if (m.html !== null) {
    // Nos mots, rien d'autre : aucune donnée venue du message n'entre dans ce HTML.
    return { html: `${m.html}<hr><p><em>${notes.map((n) => `— NØDE OS : ${n}`).join("<br>")}</em></p>`, texte: m.texte };
  }
  return { html: null, texte: `${m.texte ?? ""}\n\n${notes.map((n) => `— NØDE OS : ${n}`).join("\n")}` };
}

/** Ce que la dernière passe a fait, en une phrase — celle que l'écran affiche. */
export function phraseDuBilan(b: Pick<BilanDeReleve, "copies" | "piecesNonCopiees" | "illisibles" | "aLireDansOutlook" | "encore">): string {
  const parties = [
    b.copies === 0 ? "Aucun nouveau message" : `${b.copies} message${s(b.copies)} copié${s(b.copies)}`,
    b.encore ? "la relève continue" : null,
  ].filter(Boolean);
  const reserves = [
    b.piecesNonCopiees > 0 ? `${b.piecesNonCopiees} pièce${s(b.piecesNonCopiees)} jointe${s(b.piecesNonCopiees)} non copiée${s(b.piecesNonCopiees)}` : null,
    b.aLireDansOutlook > 0 ? `${b.aLireDansOutlook} message${s(b.aLireDansOutlook)} à lire dans Outlook` : null,
    b.illisibles > 0 ? `${b.illisibles} message${s(b.illisibles)} illisible${s(b.illisibles)}` : null,
  ].filter(Boolean);
  return `${parties.join(" ; ")}.${reserves.length ? ` ${reserves.join(", ")}.` : ""}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// La passe
// ─────────────────────────────────────────────────────────────────────────────

/** « Ce n'est plus là » — la seule réponse de Microsoft qui ne soit ni une panne, ni un refus. */
const disparu = (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "absent";

/** Copie un message et ses pièces. Rend ce qui a été joint, et ce qui ne l'a pas été. */
async function copierEnEntier(moyens: MoyensDeReleve, m: MessageRecu, parent: Parent | null): Promise<{ jointes: number; nonCopiees: number }> {
  const { frappe } = moyens;
  const base = {
    recuLe: m.recuLe,
    objet: m.objet,
    expediteur: m.expediteur,
    expediteurNom: m.expediteurNom,
    destinataires: m.destinataires,
    copies: m.copies,
    parent,
  };

  if (!m.avecPieces) {
    await frappe.creer({ ...base, identifiant: m.identifiant, ...corpsACopier(m, 0) });
    return { jointes: 0, nonCopiees: 0 };
  }

  // ── Les pièces : d'abord savoir lesquelles se copient ─────────────────────
  //
  // Une image posée DANS le texte (un logo de signature) n'est ni copiée ni
  // comptée : l'écran n'affiche aucune image d'un message, et cinq « image001 »
  // par message noieraient la pièce qui compte.
  let toutes: PieceRecue[];
  let nonCopiees = 0;
  try {
    toutes = (await moyens.pieces(m.id)).filter((p) => !p.integree);
  } catch (err) {
    // Le message a quitté la boîte entre sa lecture et celle de ses pièces : on
    // a son texte, pas ses pièces — et le message le dira.
    if (!disparu(err)) throw err;
    toutes = [];
    nonCopiees = 1;
  }
  const copiables = toutes.filter((p) => p.fichier && p.taille <= PIECE_MAX_OCTETS).slice(0, PIECES_MAX_PAR_MESSAGE);
  nonCopiees += toutes.length - copiables.length;

  // ── Le message, sous un identifiant PROVISOIRE ────────────────────────────
  const nom = await frappe.creer({ ...base, identifiant: `${PREFIXE_EN_COURS}${m.identifiant}`, ...corpsACopier(m, nonCopiees) });

  let jointes = 0;
  try {
    for (const p of copiables) {
      const contenu = await moyens.contenu(m.id, p.id).catch((err) => {
        if (disparu(err)) return null;
        throw err;
      });
      // La taille RÉELLE : celle que Microsoft annonce n'engage que lui.
      if (contenu === null || octetsDe(contenu) > PIECE_MAX_OCTETS) {
        nonCopiees++;
        continue;
      }
      if ((await frappe.joindre(nom, { nom: p.nom, contenu })) === "jointe") jointes++;
      else nonCopiees++;
    }
    // ── Tout est là : l'identifiant définitif ───────────────────────────────
    await frappe.finir(nom, { identifiant: m.identifiant, pieces: jointes, ...corpsACopier(m, nonCopiees) });
  } catch (err) {
    // Une panne au milieu : le message provisoire est retiré tout de suite si
    // c'est possible. Sinon il reste, et la passe suivante le retirera — il
    // porte de quoi être reconnu.
    await frappe.retirer(nom).catch(() => undefined);
    throw err;
  }
  return { jointes, nonCopiees };
}

/** La fiche qui tient la place d'un message que Frappe refuse : rien du message n'y entre, sinon l'heure de sa réception. */
export function ficheDeRenvoi(m: Pick<MessageRecu, "identifiant" | "recuLe">): MessageACopier {
  return {
    identifiant: m.identifiant,
    recuLe: m.recuLe,
    objet: OBJET_DE_RENVOI,
    expediteur: "",
    expediteurNom: null,
    destinataires: [],
    copies: [],
    html: "<p><em>— NØDE OS : un message reçu à cette heure dans votre boîte n'a pas pu être copié ici. Il est dans Outlook.</em></p>",
    texte: null,
    parent: null,
  };
}

/**
 * Copie un message — ou, si Frappe n'en veut pas, pose à sa place une fiche qui
 * renvoie à Outlook. Dans les deux cas, le message est RÉGLÉ : il porte son
 * identifiant chez Frappe, et la passe suivante ne s'y arrêtera pas.
 *
 * ⚠️  Si la fiche de renvoi est refusée elle aussi, ce n'est plus le message
 *     qui est en cause : le refus remonte, et la passe s'arrête.
 */
async function copier(moyens: MoyensDeReleve, m: MessageRecu, parent: Parent | null): Promise<{ jointes: number; nonCopiees: number; renvoi: boolean }> {
  try {
    return { ...(await copierEnEntier(moyens, m, parent)), renvoi: false };
  } catch (err) {
    if (!(err instanceof RefusDefinitif)) throw err;
    await moyens.frappe.creer(ficheDeRenvoi(m));
    return { jointes: 0, nonCopiees: 0, renvoi: true };
  }
}

/** Un message vu par une passe : ce qu'elle en a fait. */
type Sort = "copie" | "renvoi" | "deja" | "ignore";

/**
 * Règle le sort d'UN message : déjà là, écarté, ou copié.
 *
 * C'est le même geste pour la passe et pour le rattrapage — et c'est voulu :
 * un message repêché une heure après passe par les mêmes gardes que les autres.
 */
async function traiter(moyens: MoyensDeReleve, m: MessageRecu, bilan: BilanDeReleve): Promise<Sort> {
  // Un message qu'on s'est envoyé à soi-même n'est pas du courrier reçu :
  // Frappe l'écarte de même quand il relève en IMAP.
  if (m.expediteur && m.expediteur === moyens.adresse.toLowerCase()) {
    bilan.ignores++;
    return "ignore";
  }
  const connu = await moyens.frappe.etat(m.identifiant);
  // Une copie restée en chemin : retirée, puis refaite en entier.
  for (const reste of connu.enCours) await moyens.frappe.retirer(reste);
  if (connu.copie) {
    bilan.dejaLa++;
    return "deja";
  }
  const parent = m.enReponseA.length > 0 ? await moyens.frappe.parent(m.enReponseA) : null;
  const fait = await copier(moyens, m, parent);
  bilan.pieces += fait.jointes;
  bilan.piecesNonCopiees += fait.nonCopiees;
  if (fait.renvoi) {
    // Une fiche de renvoi compte comme un message : c'est du travail fait.
    bilan.aLireDansOutlook++;
    return "renvoi";
  }
  bilan.copies++;
  return "copie";
}

const bilanVide = (curseur: number): BilanDeReleve => ({
  copies: 0,
  dejaLa: 0,
  ignores: 0,
  illisibles: 0,
  pieces: 0,
  piecesNonCopiees: 0,
  aLireDansOutlook: 0,
  encore: false,
  curseur,
});

/**
 * Une passe : copie, dans l'ordre de leur réception, les messages reçus depuis
 * le curseur — `budget` au plus.
 *
 * ⚠️  Le curseur n'avance qu'APRÈS un message entièrement traité. Une panne au
 *     milieu d'un message le laisse devant lui : la passe suivante le reprend.
 *
 * ── Ce qu'elle lit, et pourquoi elle élargit parfois ────────────────────────
 *
 * D'abord depuis DEUX MINUTES AVANT le curseur (voir l'en-tête). Si toute la
 * page est déjà copiée sans que rien n'ait avancé, ce n'est pas « rien de
 * neuf » : c'est une rafale, et le neuf est derrière. Elle relit alors depuis
 * le curseur lui-même, sur une page de plus en plus large (`LIGNES_MAX`).
 *
 * Reste le cas d'école — des centaines de messages reçus à la MÊME seconde,
 * tous déjà copiés : la passe suivante relirait la même page, pour toujours.
 * Là, et là seulement, le curseur passe à la seconde suivante.
 *
 * `plancher` : d'où la relève est partie. Rien de ce qui a été reçu avant n'est
 * copié — pas même par les deux minutes de recouvrement, qui sans cela iraient
 * chercher deux messages de plus que ce qui a été annoncé à la personne.
 *
 * @throws ReleveInterrompue une panne en chemin — avec ce qui a été fait.
 */
export async function executerReleve(moyens: MoyensDeReleve, etat: { curseur: number; plancher?: number }, budget: number = BUDGET): Promise<BilanDeReleve> {
  const bilan = bilanVide(etat.curseur);
  // Ce que cette passe a déjà réglé : une page élargie rend de nouveau les
  // mêmes lignes, et il n'y a ni à les recompter, ni à redemander à Frappe.
  const regles = new Set<string>();
  let brouillons = 0;

  let depuis = Math.max(etat.plancher ?? 0, etat.curseur - RECOUVREMENT_MS);
  // De quoi passer devant ce qui est déjà là — le recouvrement, et le dernier
  // message traité, qui revient à chaque passe.
  let max = budget + 10;

  try {
    for (;;) {
      const lignes = await moyens.lister(depuis, max);
      const page = lireMessages(lignes);
      const plein = lignes.length >= max;
      // Une page élargie rend en partie les mêmes lignes : ce qu'elle compte
      // ne s'ajoute pas à ce qui l'était déjà, et ne le fait jamais reculer.
      bilan.illisibles = Math.max(bilan.illisibles, page.illisibles);
      const brouillonsEnPlus = Math.max(0, page.ignores - brouillons);
      bilan.ignores += brouillonsEnPlus;
      brouillons += brouillonsEnPlus;

      // Microsoft les rend dans l'ordre demandé ; on ne s'y fie pas pour le curseur.
      const messages = [...page.messages].sort((a, b) => a.recuLe - b.recuLe);
      let atteint = false;
      for (const m of messages) {
        if (!regles.has(m.id)) {
          if (bilan.copies + bilan.aLireDansOutlook >= budget) {
            atteint = true;
            break;
          }
          await traiter(moyens, m, bilan);
          regles.add(m.id);
        }
        bilan.curseur = Math.max(bilan.curseur, m.recuLe);
      }

      const avance = bilan.copies + bilan.aLireDansOutlook > 0 || bilan.curseur > etat.curseur;
      if (atteint || !plein || avance) {
        bilan.encore = atteint || plein;
        break;
      }
      // ── Une page pleine, et rien de neuf dedans ─────────────────────────────
      if (max >= LIGNES_MAX) {
        // Le cas d'école : la seconde suivante, faute de mieux.
        bilan.curseur = etat.curseur + 1000;
        bilan.encore = true;
        break;
      }
      depuis = etat.curseur;
      max = Math.min(max * 4, LIGNES_MAX);
    }
  } catch (err) {
    throw new ReleveInterrompue(bilan, err);
  }
  return bilan;
}

/**
 * Le rattrapage : ce qui est ENTRÉ dans la boîte de réception sans être neuf —
 * un message sorti du courrier indésirable, ou remis là depuis un autre
 * dossier. Sa date de réception est derrière le curseur : aucune passe ne le
 * verrait jamais.
 *
 * Il survole les messages reçus depuis `depuis`, les plus récents d'abord, SANS
 * leur texte ; demande à Frappe, par lots, lesquels il a déjà ; et ne lit en
 * entier que ceux qui manquent — `budget` au plus, les plus anciens d'abord.
 *
 * ⚠️  Il ne touche pas au curseur : ce qu'il copie est derrière lui.
 *
 * @throws ReleveInterrompue une panne en chemin — avec ce qui a été fait.
 */
export async function executerRattrapage(moyens: MoyensDeReleve, o: { depuis: number; curseur: number }, budget: number = BUDGET): Promise<BilanDeReleve> {
  const bilan = bilanVide(o.curseur);
  try {
    const lignes = await moyens.survoler(o.depuis, SURVOL_MAX);
    const page = lireMessages(lignes);
    bilan.illisibles = page.illisibles;
    bilan.ignores = page.ignores;
    // Ce que la passe ordinaire n'a pas encore atteint n'est pas « manquant » :
    // c'est son travail, dans l'ordre. Le rattrapage ne regarde que DERRIÈRE le curseur.
    const derriere = page.messages.filter((m) => m.recuLe <= o.curseur && !(m.expediteur && m.expediteur === moyens.adresse.toLowerCase()));

    const manquants: MessageRecu[] = [];
    for (let i = 0; i < derriere.length; i += LOT_DE_CONNUS) {
      const lot = derriere.slice(i, i + LOT_DE_CONNUS);
      const connus = await moyens.frappe.connus(lot.map((m) => m.identifiant));
      manquants.push(...lot.filter((m) => !connus.has(m.identifiant)));
    }
    bilan.dejaLa = derriere.length - manquants.length;

    for (const leger of manquants.sort((a, b) => a.recuLe - b.recuLe)) {
      if (bilan.copies + bilan.aLireDansOutlook >= budget) {
        bilan.encore = true;
        break;
      }
      // En entier, cette fois : le survol n'a ni le texte, ni les en-têtes.
      const ligne = await moyens.message(leger.id);
      const [m] = ligne === null ? [] : lireMessages([ligne]).messages;
      // Reparti entre-temps, ou devenu illisible : il n'y a rien à copier.
      if (m) await traiter(moyens, m, bilan);
    }
  } catch (err) {
    throw new ReleveInterrompue(bilan, err);
  }
  return bilan;
}
