/**
 * Le fil d'un travail d'agent, tel que l'écran le montre.
 *
 * ── Pourquoi ce module ──────────────────────────────────────────────────────
 *
 * L'Atelier lisait le flux de la boucle dans sa page, avec son propre
 * réducteur. Les assistants des logiciels passent désormais par la MÊME boucle :
 * deux lecteurs du même flux auraient divergé au premier événement ajouté — et
 * le premier oubli aurait été le solde de crédits, justement.
 *
 * Tout ce qui transforme un événement en bloc d'écran vit donc ici, une fois.
 *
 * ⚠️  PUR, sans dépendance serveur ni React : importé par la boucle (pour les
 *     types), par les deux écrans, et par les tests.
 */

import { motifLisible } from "@/lib/atelier/motif";

/** Une ligne de ce qu'un geste va faire : « À — client@exemple.fr ». */
export interface DetailGeste {
  libelle: string;
  valeur: string;
}

/** Un écran du logiciel, proposé par un bouton. Toujours un chemin interne. */
export interface LienEcran {
  href: string;
  libelle: string;
}

/**
 * Ce qu'un travail a coûté et fait — compté par la boucle, pas estimé.
 *
 * `credits` est la somme des débits moins les remboursements de CE travail, et
 * non une différence de soldes : un collègue qui consomme au même moment ferait
 * mentir la soustraction.
 */
export interface BilanTravail {
  credits: number;
  tours: number;
  lectures: number;
  ecritures: number;
  echecs: number;
  /** Gestes laissés en attente d'un accord. */
  enAttente: number;
}

/**
 * Ce que dit la carte d'accord quand la conversation a lu un contenu extérieur.
 *
 *   • `libre`    — un geste que l'agent ferait seul d'ordinaire : on dit
 *                  pourquoi il est soumis, et comment retrouver l'autonomie ;
 *   • `sensible` — un geste toujours soumis : on dit QUOI relire. C'est là
 *                  qu'un message piégé tente sa chance — un destinataire qui
 *                  n'est pas le bon, un texte qui en dit trop.
 *
 * Écrit ici, et non dans la boucle : la même phrase est relue quand on rouvre
 * la conversation, et deux textes finissent toujours par différer.
 */
export type PrudenceExterieur = "exterieur" | "exterieur_sensible";

export function detailDePrudence(prudence: unknown): DetailGeste | null {
  if (prudence === "exterieur") {
    return {
      libelle: "Pourquoi cet accord",
      valeur:
        "Cette conversation a lu un contenu venu de l'extérieur — un message, un fichier, une réunion " +
        "ou une facture reçue. Tant qu'il y est, rien n'est écrit sans vous. Une nouvelle conversation " +
        "retrouve son autonomie.",
    };
  }
  if (prudence === "exterieur_sensible") {
    return {
      libelle: "À vérifier",
      valeur:
        "Cette conversation a lu un contenu venu de l'extérieur : relisez le destinataire et le " +
        "contenu avant d'accepter.",
    };
  }
  return null;
}

/**
 * Ajouté au compte-rendu d'un brouillon ou d'un formulaire PROPOSÉ après la
 * lecture d'un contenu extérieur.
 *
 * Un brouillon ne passe par aucune carte d'accord — rien n'est écrit, c'est la
 * personne qui enverra. Mais c'est le seul chemin par lequel un texte peut
 * quitter l'entreprise en deux clics : le bouton, puis « Envoyer ». Un message
 * piégé qui ferait préparer un brouillon à SON adresse compterait là-dessus.
 */
export const PRUDENCE_SUR_PROPOSITION =
  "Cette conversation a lu un contenu venu de l'extérieur : relisez le destinataire et le texte avant d'envoyer ou d'enregistrer.";

export function bilanVide(): BilanTravail {
  return { credits: 0, tours: 0, lectures: 0, ecritures: 0, echecs: 0, enAttente: 0 };
}

/**
 * « remplace » : la personne a écrit une correction pendant que le geste
 * attendait. Il ne partira JAMAIS — l'assistant le refait avec la correction, et
 * une nouvelle carte le propose de nouveau.
 */
export type EtatGeste = "attente" | "encours" | "fait" | "echec" | "ecarte" | "remplace";

/** Un champ que la personne peut retoucher à la main, avec sa valeur actuelle. */
export interface ChampAModifier {
  champ: string;
  libelle: string;
  multiligne?: boolean;
  longueurMax: number;
  valeur: string;
}

export interface GesteDuLot {
  messageId: string;
  nom: string;
  titre: string;
  apercu: string;
  details: DetailGeste[];
  etat: EtatGeste;
  resume?: string;
  lien?: LienEcran;
  /** Ce qui se retouche à la main avant l'accord (l'objet et le texte d'un e-mail). */
  modifiables?: ChampAModifier[];
}

// ═══════════════════════════════════════════════════════════════════════════
// Corriger avant d'accepter — sa demande du 17/10/2026
// ═══════════════════════════════════════════════════════════════════════════
//
// « La réponse est très bien, malheureusement je ne peux plus parler à l'agent,
// je suis obligé d'accepter ou refuser. » Un message écrit pendant qu'une carte
// attend est une CORRECTION : les gestes en attente sont écartés pour de bon
// (`remplace`), puis l'assistant les refait avec elle, et une nouvelle carte les
// propose. L'ancienne ne s'accepte plus : on ne peut pas envoyer l'ancienne
// version par mégarde.

/** Ce que le modèle lit à la place du résultat d'un geste remplacé. */
export const GESTE_REMPLACE =
  "Pas fait : la personne a écrit une correction avant d'accepter (son message suit). Ce geste ne partira " +
  "pas. Refais-le en appliquant sa correction, avec les mêmes outils, pour qu'il lui soit proposé de nouveau " +
  "— sauf si elle demande de le retirer.";

/** Le résultat enregistré d'un geste remplacé. */
export function resultatRemplace(): { refuse: string; remplace: true } {
  return { refuse: GESTE_REMPLACE, remplace: true };
}

/** Ce geste a-t-il été remplacé par une correction ? */
export function estRemplace(m: { outilStatut?: string | null; outilResultat?: unknown }): boolean {
  return (
    m.outilStatut === "refuse" &&
    Boolean(m.outilResultat) &&
    typeof m.outilResultat === "object" &&
    (m.outilResultat as { remplace?: unknown }).remplace === true
  );
}

/**
 * La consigne d'indice `i` corrige-t-elle des gestes qui attendaient ? Vrai si,
 * entre elle et la consigne d'avant, un geste a été remplacé.
 */
export function corrigeDesGestes(
  fil: readonly { role: string; outilStatut?: string | null; outilResultat?: unknown }[],
  i: number,
): boolean {
  for (let j = i - 1; j >= 0; j--) {
    if (fil[j].role === "user") return false;
    if (estRemplace(fil[j])) return true;
  }
  return false;
}

function champsAModifier(v: unknown): ChampAModifier[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const champs = v
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object")
    .filter((c) => typeof c.champ === "string" && typeof c.libelle === "string")
    .map((c) => ({
      champ: String(c.champ),
      libelle: String(c.libelle),
      ...(c.multiligne ? { multiligne: true } : {}),
      longueurMax: typeof c.longueurMax === "number" && c.longueurMax > 0 ? c.longueurMax : 2000,
      valeur: typeof c.valeur === "string" ? c.valeur : "",
    }));
  return champs.length ? champs : undefined;
}

export type BlocAgent =
  | { genre: "moi"; texte: string; pieces?: string[] }
  /**
   * Une réponse de l'assistant — et les fiches qu'elle cite, à ouvrir d'un clic
   * (`liens`, composés par le serveur depuis ce que les outils ont lu).
   */
  | { genre: "agent"; texte: string; liens?: LienEcran[] }
  | {
      genre: "outil";
      appelId: string;
      nom: string;
      apercu: string;
      resume: string | null;
      ok: boolean | null;
      lien?: LienEcran;
    }
  /** Les gestes qui attendent un accord, présentés ENSEMBLE : une décision, pas douze. */
  | { genre: "lot"; gestes: GesteDuLot[] }
  | { genre: "erreur"; texte: string }
  | { genre: "avertissement"; texte: string }
  | { genre: "bilan"; bilan: BilanTravail; raison: "termine" | "validation" | "plafond" };

/** Un événement du flux, tel qu'il arrive : une ligne JSON, donc rien de garanti. */
export type EvenementBrut = Record<string, unknown>;

const NOM_NIVEAU: Record<string, string> = { faible: "Rapide", moyen: "Standard", fort: "Expert" };

function texte(v: unknown): string {
  return typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
}

function details(v: unknown): DetailGeste[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((d): d is DetailGeste => Boolean(d) && typeof d === "object" && "libelle" in d && "valeur" in d)
    .map((d) => ({ libelle: texte(d.libelle), valeur: texte(d.valeur) }));
}

/**
 * Un lien n'est gardé que s'il reste DANS le logiciel.
 *
 * Le serveur le compose depuis son registre d'écrans ; ce contrôle est le second
 * verrou, côté écran, pour qu'aucune version future de la boucle ne puisse faire
 * sortir quelqu'un du produit par un bouton.
 */
export function lienSur(v: unknown): LienEcran | undefined {
  if (!v || typeof v !== "object") return undefined;
  const { href, libelle } = v as { href?: unknown; libelle?: unknown };
  if (typeof href !== "string" || !href.startsWith("/") || href.startsWith("//")) return undefined;
  return { href, libelle: texte(libelle) || "Ouvrir" };
}

/** Les liens d'une liste, chacun passé au même contrôle que `lienSur`. */
function liensSurs(v: unknown): LienEcran[] {
  return Array.isArray(v) ? v.map(lienSur).filter((l): l is LienEcran => Boolean(l)) : [];
}

function bilan(v: unknown): BilanTravail {
  const b = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof BilanTravail, unknown>>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return {
    credits: n(b.credits),
    tours: n(b.tours),
    lectures: n(b.lectures),
    ecritures: n(b.ecritures),
    echecs: n(b.echecs),
    enAttente: n(b.enAttente),
  };
}

/**
 * Fait avancer l'écran d'un événement. Rend un NOUVEAU tableau.
 *
 * ⚠️  L'événement `credits` ne produit aucun bloc : il met à jour les compteurs
 *     de la page, et c'est l'appelant qui le relaie (`soldeAnnonce`).
 */
export function appliquerEvenement(blocs: readonly BlocAgent[], e: EvenementBrut): BlocAgent[] {
  const suite = [...blocs];

  switch (e.type) {
    case "morceau": {
      const dernier = suite[suite.length - 1];
      const liens = liensSurs(e.liens);
      if (dernier?.genre === "agent") {
        const tous = [...(dernier.liens ?? []), ...liens].filter((l, i, a) => a.findIndex((x) => x.href === l.href) === i);
        suite[suite.length - 1] = { ...dernier, texte: dernier.texte + texte(e.texte), ...(tous.length ? { liens: tous } : {}) };
      } else {
        suite.push({ genre: "agent", texte: texte(e.texte), ...(liens.length ? { liens } : {}) });
      }
      return suite;
    }

    case "outil":
      suite.push({
        genre: "outil",
        appelId: texte(e.appelId),
        nom: texte(e.nom),
        apercu: texte(e.apercu),
        resume: null,
        ok: null,
      });
      return suite;

    case "outil_fait": {
      // ⚠️  Par IDENTIFIANT d'appel, et non « la dernière trace ouverte » :
      //     plusieurs outils tournent dans le même tour, et le résultat d'un
      //     outil inconnu — qui n'a jamais ouvert de trace — se posait sur la
      //     ligne d'un autre.
      const id = texte(e.appelId);
      const i = suite.findLastIndex((b) => b.genre === "outil" && b.appelId === id && b.resume === null);
      const lien = lienSur(e.lien);
      if (i >= 0) {
        const b = suite[i] as Extract<BlocAgent, { genre: "outil" }>;
        suite[i] = { ...b, resume: texte(e.resume), ok: Boolean(e.ok), ...(lien ? { lien } : {}) };
      } else {
        suite.push({
          genre: "outil",
          appelId: id,
          nom: texte(e.nom),
          apercu: texte(e.resume),
          resume: "",
          ok: Boolean(e.ok),
          ...(lien ? { lien } : {}),
        });
      }
      return suite;
    }

    case "validation": {
      const geste: GesteDuLot = {
        messageId: texte(e.messageId),
        nom: texte(e.nom),
        titre: texte(e.titre),
        apercu: texte(e.apercu),
        details: details(e.details),
        etat: "attente",
      };
      const modifiables = champsAModifier(e.modifiables);
      if (modifiables) geste.modifiables = modifiables;
      const dernier = suite[suite.length - 1];
      if (dernier?.genre === "lot" && dernier.gestes.every((g) => g.etat === "attente")) {
        suite[suite.length - 1] = { ...dernier, gestes: [...dernier.gestes, geste] };
      } else {
        suite.push({ genre: "lot", gestes: [geste] });
      }
      return suite;
    }

    case "geste": {
      const id = texte(e.messageId);
      const etat = texte(e.etat) as EtatGeste;
      const lien = lienSur(e.lien);
      return suite.map((b) =>
        b.genre !== "lot"
          ? b
          : {
              ...b,
              gestes: b.gestes.map((g) =>
                g.messageId !== id
                  ? g
                  : { ...g, etat, ...(e.resume ? { resume: texte(e.resume) } : {}), ...(lien ? { lien } : {}) },
              ),
            },
      );
    }

    case "niveau": {
      const demande = NOM_NIVEAU[texte(e.demande)] ?? texte(e.demande);
      const servi = NOM_NIVEAU[texte(e.servi)] ?? texte(e.servi);
      suite.push({
        genre: "avertissement",
        texte:
          `Le niveau ${demande} n'est pas disponible en ce moment : ce travail est servi au niveau ` +
          `${servi}, et facturé au prix du niveau ${servi}.`,
      });
      return suite;
    }

    case "avertissement":
      suite.push({ genre: "avertissement", texte: texte(e.message) });
      return suite;

    case "erreur":
      suite.push({ genre: "erreur", texte: texte(e.message) });
      if (e.bilan) pousserBilan(suite, bilan(e.bilan), "termine");
      return suite;

    case "fin": {
      const raison = e.raison === "validation" || e.raison === "plafond" ? e.raison : "termine";
      pousserBilan(suite, bilan(e.bilan), raison);
      return suite;
    }

    default:
      return suite;
  }
}

/** Un bilan sans crédit et sans étape n'apprend rien : on ne l'affiche pas. */
function pousserBilan(suite: BlocAgent[], b: BilanTravail, raison: "termine" | "validation" | "plafond") {
  if (b.tours === 0 && b.credits === 0 && raison !== "plafond") return;
  suite.push({ genre: "bilan", bilan: b, raison });
}

/** Le solde annoncé par un événement `credits`, ou `null` si ce n'en est pas un. */
export function soldeAnnonce(e: EvenementBrut): number | null {
  return e.type === "credits" && typeof e.solde === "number" && Number.isFinite(e.solde) ? e.solde : null;
}

/**
 * Un geste retouché à la main : la carte montre ce que le SERVEUR a enregistré
 * — l'aperçu, le détail et les champs qu'il rend —, jamais ce que l'écran a
 * tapé. Ce qui sera accordé est ce qui est relu en base.
 */
export function gesteRetouche(
  blocs: readonly BlocAgent[],
  messageId: string,
  geste: { apercu?: unknown; details?: unknown; modifiables?: unknown },
): BlocAgent[] {
  return blocs.map((b) =>
    b.genre !== "lot"
      ? b
      : {
          ...b,
          gestes: b.gestes.map((g) => {
            if (g.messageId !== messageId || g.etat !== "attente") return g;
            const modifiables = champsAModifier(geste.modifiables);
            return {
              ...g,
              apercu: texte(geste.apercu) || g.apercu,
              details: details(geste.details),
              ...(modifiables ? { modifiables } : {}),
            };
          }),
        },
  );
}

/**
 * Ce qu'un accord désigne parmi les gestes RÉELLEMENT en attente. PUR.
 *
 *   • `gestes` — les identifiants retenus (seulement ceux qui attendent ici) ;
 *   • `perime` — l'accord ne désigne QUE des gestes qui n'attendent plus : une
 *     carte remplacée par une correction, acceptée depuis un onglet resté
 *     ouvert. Ce n'est ni un accord (rien de ce qu'elle montrait ne partira) ni
 *     un refus (il écarterait la NOUVELLE carte, que la personne n'a pas vue).
 */
export function accordSur(
  enAttente: readonly string[],
  demandes: unknown,
): { gestes: string[] } | { perime: true } | null {
  if (!Array.isArray(demandes)) return null;
  const connus = new Set(enAttente);
  const ids = demandes.filter((g): g is string => typeof g === "string");
  const gestes = ids.filter((g) => connus.has(g));
  if (ids.length > 0 && gestes.length === 0) return { perime: true };
  return { gestes };
}

/** Vrai tant qu'un lot attend une décision. */
export function attendUnAccord(blocs: readonly BlocAgent[]): boolean {
  return blocs.some((b) => b.genre === "lot" && b.gestes.some((g) => g.etat === "attente"));
}

/** Les gestes encore à décider, dans l'ordre où ils ont été proposés. */
export function gestesADecider(blocs: readonly BlocAgent[]): GesteDuLot[] {
  return blocs.flatMap((b) => (b.genre === "lot" ? b.gestes.filter((g) => g.etat === "attente") : []));
}

/** Un message du fil, tel que la route de lecture le rend. */
export interface MessageDuFil {
  id: string;
  role: string;
  contenu: string;
  outilNom: string | null;
  outilAppelId?: string | null;
  outilStatut: string | null;
  outilResultat: unknown;
  apercu?: string | null;
  titre?: string | null;
  details?: DetailGeste[] | null;
  lien?: LienEcran | null;
  /** Noms des fichiers joints à une consigne. */
  pieces?: string[] | null;
  /** Sur une réponse : les fiches qu'elle cite, à ouvrir d'un clic. */
  liens?: LienEcran[] | null;
  /** Sur un geste en attente : ce qui se retouche à la main. */
  modifiables?: ChampAModifier[] | null;
}

/** Le fil enregistré, remis dans la forme de l'écran. */
export function depuisFil(messages: readonly MessageDuFil[]): BlocAgent[] {
  const blocs: BlocAgent[] = [];

  for (const m of messages) {
    if (m.role === "user") {
      blocs.push({ genre: "moi", texte: m.contenu, ...(m.pieces?.length ? { pieces: m.pieces } : {}) });
      continue;
    }
    if (m.role === "assistant") {
      const liens = liensSurs(m.liens);
      blocs.push({ genre: "agent", texte: m.contenu, ...(liens.length ? { liens } : {}) });
      continue;
    }

    if (m.outilStatut === "en_attente") {
      const geste: GesteDuLot = {
        messageId: m.id,
        nom: m.outilNom ?? "",
        titre: m.titre ?? "",
        apercu: m.apercu || "Geste en attente de votre accord",
        details: m.details ?? [],
        etat: "attente",
      };
      const modifiables = champsAModifier(m.modifiables);
      if (modifiables) geste.modifiables = modifiables;
      const dernier = blocs[blocs.length - 1];
      if (dernier?.genre === "lot" && dernier.gestes.every((g) => g.etat === "attente")) {
        dernier.gestes.push(geste);
      } else {
        blocs.push({ genre: "lot", gestes: [geste] });
      }
      continue;
    }

    // Une carte remplacée par une correction se relit comme elle s'est vue :
    // une carte caduque, d'un bloc — pas neuf lignes « écarté ».
    if (estRemplace(m)) {
      const geste: GesteDuLot = {
        messageId: m.id,
        nom: m.outilNom ?? "",
        titre: m.titre ?? "",
        apercu: m.apercu || (m.outilNom ?? ""),
        details: [],
        etat: "remplace",
      };
      const dernier = blocs[blocs.length - 1];
      if (dernier?.genre === "lot" && dernier.gestes.every((g) => g.etat === "remplace")) {
        dernier.gestes.push(geste);
      } else {
        blocs.push({ genre: "lot", gestes: [geste] });
      }
      continue;
    }

    const resultat = m.outilResultat as { erreur?: unknown; interrompu?: unknown } | null;
    const lien = lienSur(m.lien);
    blocs.push({
      genre: "outil",
      appelId: m.outilAppelId ?? m.id,
      nom: m.outilNom ?? "",
      apercu: m.apercu || (m.outilNom ?? ""),
      // La relecture repasse par la MÊME traduction que le direct : sans cela,
      // l'exception brute réapparaissait en rouvrant la conversation, après
      // avoir été correctement masquée pendant le travail.
      resume: resultat?.erreur
        ? motifLisible(String(resultat.erreur))
        : resultat?.interrompu
          ? "Exécution interrompue : vérifiez avant de recommencer"
          : m.outilStatut === "refuse"
            ? "Écarté"
            : "Fait",
      ok: m.outilStatut === "execute" && !resultat?.interrompu,
      ...(lien ? { lien } : {}),
    });
  }
  return blocs;
}

/** « 3 crédits · 2 lectures · 1 écriture » — ce qu'un travail a coûté et fait. */
export function phraseDuBilan(b: BilanTravail): string {
  const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
  const morceaux = [pluriel(b.credits, "crédit", "crédits")];
  if (b.lectures > 0) morceaux.push(pluriel(b.lectures, "lecture", "lectures"));
  if (b.ecritures > 0) morceaux.push(pluriel(b.ecritures, "écriture", "écritures"));
  if (b.echecs > 0) morceaux.push(pluriel(b.echecs, "étape en échec", "étapes en échec"));
  return morceaux.join(" · ");
}

/**
 * Un motif français, borné par de VRAIES limites de mot.
 *
 * ⚠️  `\b` ne connaît que l'ASCII : pour lui, « é » n'est pas une lettre. Un mot
 *     qui finit par un accent — « envoyé », « créé », « géré » — n'a donc pas de
 *     limite après lui, et un motif écrit `\benvoyé\b` ne trouve JAMAIS
 *     « envoyé. ». Le premier jet de ces garde-fous laissait ainsi passer « le
 *     message a bien été envoyé » : la phrase exacte qu'ils existent pour
 *     attraper. Idem au début : « écris » n'a pas de limite avant son « é ».
 *
 *     Les limites sont donc écrites ici, avec les classes Unicode.
 */
function mot(source: string): RegExp {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`, "iu");
}

/**
 * La réponse annonce-t-elle une action À LA PREMIÈRE PERSONNE ?
 *
 * ── Ce que ce contrôle rattrape ────────────────────────────────────────────
 *
 * La faute la plus grave d'un agent n'est pas d'échouer : c'est d'écrire
 * « j'ai envoyé le message » alors qu'aucun outil n'a écrit quoi que ce soit.
 * La boucle sait ce qui a été fait ; quand le texte dit le contraire, elle
 * l'affiche sous la réponse plutôt que de laisser la phrase faire foi.
 *
 * ⚠️  Première personne seulement. « Le devis a été envoyé le 3 septembre » est
 *     un fait lu dans les données, pas une annonce de l'agent.
 */
const ANNONCE_D_ACTE = mot(
  "(?:j['’]ai|je viens d['’]|je viens de|je (?:l['’]|les |vous |lui |leur )+ai)\\s*(?:bien\\s+|déjà\\s+|donc\\s+|aussi\\s+)?" +
    "(?:envoyé|créé|modifié|ajouté|supprimé|mis à jour|mise à jour|enregistré|programmé|planifié|converti|importé|rattaché|transmis|validé" +
    "|envoyer|créer|modifier|ajouter|supprimer|enregistrer|importer)[a-zé]*",
);

export function annonceSansActe(reponse: string): boolean {
  return ANNONCE_D_ACTE.test(reponse);
}

/**
 * La réponse PROMET une action — ou en demande la permission — au lieu de la faire.
 *
 * ── Ce que le banc d'essai a montré (01/10/2026) ───────────────────────────
 *
 * À « envoie une relance à chacun des clients en retard », le modèle lisait les
 * factures, retrouvait les trois adresses… puis écrivait « Je prépare trois
 * messages. Souhaitez-vous que je les envoie maintenant ? » — sans appeler
 * d'outil. Rien n'était préparé : la phrase tenait lieu de travail. Même chose
 * pour deux tâches à créer : « Confirmez-vous ces deux créations ? ».
 *
 * La consigne l'interdit ; elle ne suffit pas. La boucle reconnaît donc cette
 * réponse et renvoie le modèle au travail, UNE fois (voir `boucle.ts`).
 */
// ⚠️  Jamais derrière « que » : « Souhaitez-vous que je prépare une liste ? »
//     est une QUESTION, pas une promesse ferme. Prise pour une promesse, elle
//     faisait jeter une bonne réponse — « je ne peux pas chercher sur le web,
//     l'assistant Marketing le fait » — et repartir chercher dans les fiches :
//     six tours au lieu d'un (banc du 14/10/2026).
const PROMESSE = mot(
  "(?<!que\\s)(?:je vais|je prépare|je crée|je rédige|je lance|je procède|je m['’]en occupe|je vous (?:le |la |les )?(?:prépare|envoie|crée|rédige))",
);
// ⚠️  PAS « dois-je » ni « puis-je » : « à quelle adresse dois-je écrire ? » est
//     une vraie question, à laquelle seule la personne peut répondre. Les
//     tournures ci-dessous, elles, demandent une permission que la carte
//     d'accord demande déjà.
const PERMISSION = mot("souhaitez-vous que|voulez-vous que|confirmez-vous|me confirmez-vous");

/** « Je prépare… », « je vais créer… » : une promesse FERME. */
export function prometDAgir(reponse: string): boolean {
  return PROMESSE.test(reponse);
}

/** « Souhaitez-vous que je… ? », « confirmez-vous ? » : une permission demandée. */
export function demandeLaPermission(reponse: string): boolean {
  return PERMISSION.test(reponse);
}

export function promesseSansActe(reponse: string): boolean {
  return prometDAgir(reponse) || demandeLaPermission(reponse);
}

/**
 * La consigne demande-t-elle d'ÉCRIRE ou d'ENVOYER quelque chose ?
 *
 * Sert à ne relancer le modèle que lorsqu'il y avait un geste à accomplir : à
 * une simple question, « souhaitez-vous que je regarde aussi… ? » est une
 * suite proposée, pas un travail esquivé.
 *
 * ⚠️  « Fais le point sur les affaires » et « prépare-moi un résumé » ne sont
 *     PAS des gestes : ce sont des lectures, dites à l'impératif. Les prendre
 *     pour des instructions renverrait le modèle « au travail » après une
 *     réponse parfaitement complète. Trois familles, donc :
 *
 *       • les verbes qui n'ont qu'un sens — envoie, crée, modifie, importe… ;
 *       • « passe » suivi de ce qu'on fait passer (« passe la piste en… »),
 *         jamais « passe en revue » ;
 *       • « fais », « prépare », « rédige », « écris » SEULEMENT devant ce qui
 *         se fabrique : un message, un devis, une tâche, une fiche.
 */
// ⚠️  Et à la DEUXIÈME personne : « que tu leurs envoies un mail personnalisé
//     pour chacune » (sa vraie demande du 14/10/2026) n'était pas un geste — la
//     réponse qui écrivait le message dans son texte, sans rien envoyer, passait.
//     Pas « relances », qui est aussi le pluriel du nom.
const VERBE_SUR = mot(
  "envoie|envoies|envoyez|envoyer|cr[ée]e|crées|créez|créer|ajoute|ajoutes|ajoutez|ajouter|modifie|modifies|modifiez" +
    "|modifier|change|changes|changez|rajoute|rajoutes|rajoutez|rajouter|procède|procèdes|procédez|procéder" +
    "|importe|importes|importez|importer|relance|relancez|relancer|convertis|convertissez|convertir|supprime" +
    "|supprimes|supprimez|planifie|planifies|planifiez|enregistre|enregistres|enregistrez|mets à jour|mettez à jour",
);
const PASSE = mot("pass(?:e|ez|er)\\s+(?:la|le|les|l['’]|cette|ce|cet|ces|ma|mon|mes)");
// « Mets les pistes de Bayeux en rouge », et sa faute courante « met les… » :
// comme « passe », le verbe ne dit un geste que suivi de ce qu'on change.
const METS = mot("(?:mets?|mettez|mettre)\\s+(?:la|le|les|l['’]|cette|ce|cet|ces|ma|mon|mes|toutes?|tous)");
// ⚠️  « fait » et « faire » : « fait moi une réponse pour ce mail », « peux-tu
//     faire un mail pour chaque piste ? » — relevés dans ses vraies demandes du
//     01/10 et du 12/10/2026. Sans eux, la seconde n'était pas un geste : la
//     réponse partait au fil de l'eau, sans aucun contrôle, et elle citait des
//     pistes et des adresses que rien n'avait lues.
const VERBE_AVEC_OBJET = mot(
  "(?:fais|fait|faites|faire|prépare|prépares|préparez|préparer|rédige|rédiges|rédigez|rédiger|écris|écrivez|écrire)[^.?!\\n]{0,24}?[^\\p{L}]" +
    "(?:mail|mails|e-mail|e-mails|email|emails|courriel|courriels|message|messages|réponse|relance|relances|devis" +
    "|facture|factures|tâche|tâches|fiche|fiches|piste|pistes|note|notes|brouillon|commande|avoir|rappel)",
);

export function demandeUnGeste(consigne: string): boolean {
  return VERBE_SUR.test(consigne) || PASSE.test(consigne) || METS.test(consigne) || VERBE_AVEC_OBJET.test(consigne);
}

/**
 * La demande est de TROUVER des coordonnées — « recherche les adresses mail
 * manquantes des pistes de Bayeux », « trouve le téléphone de TERAGI ». PUR.
 *
 * Une lecture, pas un geste (`demandeUnGeste`) : une réponse qui donne ce qu'on
 * a trouvé est complète. Mais y répondre « Voulez-vous que je commence par les
 * trois premières ? » sans avoir rien cherché esquive le travail demandé
 * (banc du 14/10/2026) — la boucle le relance (`boucle.ts`).
 */
const CHERCHE_DES_COORDONNEES = mot(
  "(?:recherche|recherchez|rechercher|cherche|cherchez|chercher|trouve|trouvez|trouver|complète|complétez|compléter)" +
    "[^.?!\\n]{0,40}?[^\\p{L}](?:adresses?|mails?|e-mails?|emails?|courriels?|coordonnées|téléphones?)",
);

export function demandeDesCoordonnees(consigne: string): boolean {
  return CHERCHE_DES_COORDONNEES.test(consigne);
}

/**
 * La demande est d'ÉCRIRE un message — « prépare un mail de présentation »,
 * « tu leurs envoies un mail personnalisé ». PUR.
 *
 * Un geste (`demandeUnGeste`) parmi d'autres, mais pas comme les autres : dans
 * « trouve leurs mails, mets-les à jour et prépare un mail », d'autres écritures
 * peuvent être faites sans que le message le soit (sa vraie demande du 14/10/2026).
 */
// ⚠️  Et « tu ne m'as pas donné les brouillons » (sa vraie demande du 14/10/2026,
//     vers 15 h 45) : l'assistant a répondu par huit brouillons inventés, aux
//     liens vers une adresse qui n'existe pas. « Donner », « montrer »,
//     « ouvrir » ne disent un message à écrire que devant « brouillon » —
//     « donne-moi les messages reçus » est une lecture.
const MESSAGE_DEMANDE = mot(
  "(?:fais|fait|faites|faire|prépare|prépares|préparez|préparer|rédige|rédiges|rédigez|rédiger|écris|écrivez|écrire" +
    "|envoie|envoies|envoyez|envoyer)[^.?!\\n]{0,40}?[^\\p{L}](?:mails?|e-mails?|emails?|courriels?|messages?|brouillons?)" +
    "|(?:donne|donnes|donné|donnée|donnés|données|donner|montre|montres|montré|montrer|ouvre|ouvrir)[^.?!\\n]{0,30}?[^\\p{L}]brouillons?",
);

export function demandeUnMessage(consigne: string): boolean {
  return MESSAGE_DEMANDE.test(consigne);
}

/**
 * Une étape qui suit l'ENVOI : « quand le mail est envoyé », « une fois parti »,
 * « après l'envoi ». PUR.
 *
 * ⚠️  Sa vraie demande du 14/10/2026 : « …prépare un mail de présentation… et
 *     ensuite quand le mail est envoyé tu les met en orange sur la carte du crm ».
 *     Un brouillon part par SA messagerie, sans que l'assistant le sache : la
 *     carte d'envoi s'impose (`outils/ecrans.ts`), et, une fois l'envoi accordé,
 *     la boucle le renvoie faire cette étape (`boucle.ts`).
 */
export const APRES_L_ENVOI =
  /(?:quand|lorsque|dès que|une fois que|après que)\s+(?:le |les |ce |ces |mon |mes |l['’])?(?:mails?|e-mails?|messages?|courriels?)\s+(?:est|sont|sera|seront|a été|ont été|aura été|auront été)\s+(?:envoy|parti)\S*|une fois (?:(?:le |les )?(?:mails?|e-mails?|messages?) )?(?:envoy|parti)\S*|après (?:l['’]envoi|avoir envoyé|l['’]avoir envoyé|les avoir envoyés)/i;

/** L'étape qui suit l'envoi, dans SES mots — après la marque, sinon juste avant. PUR. */
export function etapeApresLEnvoi(consigne: string): string | null {
  const m = APRES_L_ENVOI.exec(consigne);
  if (!m) return null;
  const nette = (t: string) =>
    t
      .replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/g, "")
      .replace(/^(?:alors|ensuite|puis)\s+/i, "")
      .trim();
  const mots = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const apres = nette(consigne.slice(m.index + m[0].length).split(/[.!?\n]/)[0] ?? "");
  if (mots(apres) >= 2) return apres.slice(0, 160);
  // « Mets-les en orange quand le mail est envoyé » : l'étape est AVANT la marque.
  const avant = nette(consigne.slice(0, m.index).split(/[.!?\n,;]|\s(?:et|puis|ensuite)\s/i).pop() ?? "");
  return mots(avant) >= 2 ? avant.slice(0, 160) : null;
}

/**
 * La réponse ANNONCE des messages prêts : « Voici les brouillons préparés pour
 * chacune des 8 pistes… », « 8 messages rédigés ». PUR.
 *
 * ⚠️  Sa vraie conversation du 14/10/2026 (vers 15 h 45) : aucun brouillon
 *     n'était fait, et la phrase n'a ni « a été » ni « je » — ni
 *     `pretendAvoirFait` ni `prometDAgir` ne la voyaient. Cherchée seulement
 *     quand des messages sont DEMANDÉS et qu'aucun n'a été fait (`boucle.ts`) :
 *     « voici les messages reçus » est, ailleurs, une lecture.
 */
const MESSAGES_ANNONCES = mot(
  "(?:voici|voilà|ci-dessous)\\s+(?:les|le|vos|votre|ces|ce|tous les|toutes les)?\\s*(?:\\d+\\s+)?(?:brouillons?|messages?|e-mails?|mails?|courriels?)" +
    "|(?:brouillons?|messages?|e-mails?|mails?|courriels?)\\s+(?:sont\\s+|est\\s+)?(?:préparée?s?|rédigée?s?|prête?s?)",
);

export function annonceDesMessages(reponse: string): boolean {
  return MESSAGES_ANNONCES.test(reponse);
}

/**
 * La réponse ÉCRIT un message au lieu de le faire : un « Objet : », ou un
 * « Bonjour » qui finit en formule de politesse. PUR.
 */
export function messageDansLaReponse(reponse: string): boolean {
  const propre = reponse.replace(/[*_]+/g, "");
  return (
    /(?:^|\n)\s*objet\s*:/i.test(propre) ||
    (/(?:^|\n)\s*bonjour\b/i.test(propre) && /(?:cordialement|bien à vous|salutations|bonne journée)/i.test(propre))
  );
}

/**
 * La réponse constate qu'une chose est IMPOSSIBLE, ou qu'il n'y a rien à faire.
 *
 * « NØDE OS ne gère pas la paie. Souhaitez-vous que je vérifie ses congés ? »
 * contient une offre — mais ce n'est pas une promesse esquivée : le travail
 * demandé ne peut pas être fait, et il vient de le dire.
 */
const IMPOSSIBLE = mot(
  "ne (?:gère|peux|puis|sais|dispose|permet) pas" +
    "|n['’]ai (?:pas|aucun)(?: accès| pu| trouvé)?" +
    "|n['’]est pas (?:possible|géré|gérée|inclus|incluse|disponible|consultable|pris en charge|prévu|prévue)" +
    "|n['’]existe pas|impossible de|introuvable" +
    // Ce qui manque pour agir : sans adresse, pas d'envoi — et c'est à la personne de la donner.
    "|n['’]a (?:pas|aucune?|ni) d['’ e]?\\s?(?:adresse|e-mail|email|mail|téléphone|numéro)" +
    "|aucun(?:e)? (?:fiche|facture|devis|tâche|piste|affaire|donnée|document|résultat|message|session|adresse)",
);

export function constatDImpossibilite(reponse: string): boolean {
  return IMPOSSIBLE.test(reponse);
}

/**
 * La réponse dit qu'il n'y a RIEN — « aucune facture en retard », « cette fiche
 * n'existe pas ».
 *
 * Plus étroit que `constatDImpossibilite` : « je n'ai pas pu lire les factures »
 * dit un échec, pas une absence. Sert à prévenir la personne quand l'absence est
 * affirmée alors que rien n'a pu être lu (voir `boucle.ts`).
 */
const ABSENCE = mot(
  "aucun(?:e)? (?:autre )?(?:fiche|facture|devis|tâche|piste|affaire|donnée|document|résultat|message|session|adresse|article" +
    "|client|contact|commande|relance|congé|note|élément|enregistrement|retard|impayé)s?" +
    "|n['’]exist(?:e|ent) pas|introuvables?|n['’]y a (?:pas|aucun|rien)|ne (?:trouve|vois) (?:rien|aucun)" +
    "|n['’]ai (?:rien|aucun)[^.\\n]{0,20}trouvé|n['’]ai pas trouvé|rien (?:à signaler|trouvé|n['’]est|n['’]a été)" +
    "|pas de (?:facture|devis|tâche|piste|affaire|résultat|message|document|retard)s?",
);

export function constatDAbsence(reponse: string): boolean {
  return ABSENCE.test(reponse);
}

/**
 * La réponse dit qu'une action A EU LIEU — à la première personne ou non.
 *
 * ── Le défaut le plus grave que le banc d'essai ait montré (01/10/2026) ────
 *
 * À « passe la piste Durand Charpente en Qualifiée », le modèle a lu la piste,
 * puis répondu : « La piste est passée en Qualifiée. » Aucun outil d'écriture
 * n'avait été appelé. Rien n'était modifié, et la phrase affirmait le contraire.
 *
 * `annonceSansActe` ne voit que la première personne (« j'ai envoyé ») ; cette
 * tournure-ci lui échappait. Elle n'est cherchée que lorsque la personne a
 * demandé un GESTE et qu'aucun n'a été fait : dans une simple lecture, « le
 * devis a été envoyé le 3 septembre » est un fait, pas une affirmation à
 * vérifier.
 */
const FAIT_ACCOMPLI = mot(
  "(?:est|sont|a été|ont été|a bien été|ont bien été|est désormais|sont désormais|est maintenant|sont maintenant)\\s+(?:bien\\s+)?" +
    "(?:passée?s?|créée?s?|envoyée?s?|modifiée?s?|mise?s? à jour|ajoutée?s?|enregistrée?s?|convertie?s?|importée?s?|préparée?s?|rédigée?s?" +
    "|supprimée?s?|programmée?s?|planifiée?s?|rattachée?s?|transmise?s?|partie?s?)",
);

/** « n'a été créé », « n'est pas envoyée », « aucun devis n'a été… » : le contraire d'une affirmation. */
const NEGATION = /(?:n['’]|ne\s|pas\s|jamais\s|aucune?\s[^.!?\n]{0,40})$/i;

export function pretendAvoirFait(reponse: string): boolean {
  if (annonceSansActe(reponse)) return true;
  // ⚠️  Chaque occurrence est regardée AVEC ce qui la précède. « Aucun devis
  //     n'a été créé à son nom » contient « a été créé » : le banc d'essai l'a
  //     vu prendre pour une affirmation, et prévenir la personne à tort d'une
  //     réponse parfaitement honnête.
  const motif = new RegExp(FAIT_ACCOMPLI.source, "giu");
  for (const m of reponse.matchAll(motif)) {
    const debut = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    // Le motif emporte le caractère qui le précède : on le rend à l'avant-texte.
    const avant = reponse.slice(Math.max(0, debut - 48), debut + 1);
    if (!NEGATION.test(avant.replace(/[^\p{L}\p{N}_'’\s]$/u, ""))) return true;
  }
  return false;
}

/**
 * La réponse dit qu'un message est PARTI.
 *
 * Plus étroit que `pretendAvoirFait`, pour le cas où l'agent a bien fait
 * quelque chose — préparé un brouillon, proposé un écran — sans rien envoyer :
 * « le brouillon est créé » y est vrai, « le message a été envoyé » ne l'est pas.
 */
const ENVOI_ACCOMPLI = mot(
  "(?:j['’]ai|je (?:l['’]|les |vous |lui |leur )+ai)\\s*(?:bien\\s+)?(?:envoyé|transmis|expédié)[a-zé]*" +
    "|(?:est|sont|a été|ont été|a bien été|ont bien été)\\s+(?:bien\\s+)?(?:envoyée?s?|partie?s?|transmise?s?|expédiée?s?)",
);

export function pretendAvoirEnvoye(reponse: string): boolean {
  const motif = new RegExp(ENVOI_ACCOMPLI.source, "giu");
  for (const m of reponse.matchAll(motif)) {
    const debut = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    const avant = reponse.slice(Math.max(0, debut - 48), debut + 1);
    if (!NEGATION.test(avant.replace(/[^\p{L}\p{N}_'’\s]$/u, ""))) return true;
  }
  return false;
}

/**
 * La réponse, sans la signature que le modèle colle dessous.
 *
 * ── Ce qu'elle retire ──────────────────────────────────────────────────────
 *
 * La consigne lui fait signer ce qu'il RÉDIGE pour quelqu'un : « le prénom et le
 * nom de la personne, puis le nom de l'entreprise ». Il signait aussi ses
 * réponses à la personne elle-même — relevé dans ses vraies conversations du 12
 * et du 14/10/2026 : « Les 15 pistes de Bayeux sont maintenant marquées en
 * rouge sur la carte. ⏎⏎ Matthias Vandewalle ⏎ Node-tech ». Il se signait à
 * lui-même.
 *
 * Retirées : les DERNIÈRES lignes faites seulement du nom de la personne et de
 * celui de l'entreprise (gras et ponctuation compris).
 *
 * ⚠️  Gardées quand une formule de politesse les précède (« Cordialement, ») :
 *     c'est alors la fin d'un message rédigé, recopié dans la réponse, et sa
 *     signature lui appartient.
 */
const FORMULE_DE_POLITESSE = mot(
  "cordialement|bien à vous|salutations(?: distinguées)?|amicalement|respectueusement|bonne (?:journée|soirée|fin de journée)" +
    "|belle journée|à (?:bientôt|très vite|très bientôt)|merci(?: d['’]avance| par avance| beaucoup)?",
);

export function sansSignature(reponse: string, nomComplet: string, entreprise: string): string {
  const plat = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[*_`~—–\-,.;:!()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const marques = [plat(nomComplet), plat(entreprise)].filter((m) => m.length >= 2);
  if (!marques.length) return reponse;

  const lignes = reponse.replace(/\s+$/, "").split("\n");
  let fin = lignes.length;
  let signee = false;
  while (fin > 0) {
    const ligne = plat(lignes[fin - 1]);
    if (!ligne) {
      fin--;
      continue;
    }
    let reste = ` ${ligne} `;
    for (const m of marques) reste = reste.split(` ${m} `).join(" ");
    if (reste.trim()) break;
    fin--;
    signee = true;
  }
  if (!signee) return reponse;

  const avant = lignes.slice(0, fin).join("\n").replace(/\s+$/, "");
  if (!avant) return reponse;
  const derniere = avant.split("\n").pop() ?? "";
  if (FORMULE_DE_POLITESSE.test(derniere) && derniere.trim().length <= 40) return reponse;
  return avant;
}

/**
 * La personne dit-elle qu'un ÉCHANGE a eu lieu avec le contact — « suite à »,
 * « il a demandé », « réponds-lui », « on s'est vus au salon », « relance
 * Dupont » ?
 *
 * C'est ce qui autorise un message à dire qu'il répond à quelque chose
 * (`message.ts`, `pretendUnEchange`) — avec un message ou une note lus.
 *
 * ⚠️  Ni « demande » seul, ni « une relance » : relevé dans sa vraie demande du
 *     01/10/2026 — « prépare le premier contact : un message si elle a une
 *     adresse, sinon une relance pour l'appeler. Demande-moi tous les gestes
 *     en une fois ». Ni l'un ni l'autre ne dit qu'on s'est parlé ; et ce
 *     jour-là, les huit messages prétendaient répondre à un intérêt que
 *     personne n'avait marqué. Seul le VERBE « relance(r) Dupont » le dit.
 */
const ECHANGE_EVOQUE = new RegExp(
  "(?<![\\p{L}])(?:" +
    [
      "suite à",
      "(?:ré|re)pon(?:ds|dez|dre|se|ses)",
      "(?:sa|leur|ses|leurs|votre|vos) demandes?",
      "(?:a|ont|avait|avaient|m['’]a|nous a|nous ont) demandé",
      "intéressée?s?(?: par)",
      "rendez-vous|rdv",
      "(?:notre|nos|un|des|l['’]|cet|cette) échanges?",
      "(?:rencontré|rencontrée?s?|vu|vue|croisé)s? (?:au|à|sur|lors)",
      "salon",
      "on s['’]est",
      "déjà (?:contacté|parlé|écrit|appelé|échangé|rencontré|vu)\\p{L}*",
      // Le verbe, jamais le nom : « une relance » est une tâche, pas un échange.
      "(?<!(?:une|la|les|des|cette|ces|ma|mes|sa|ses|de|d['’])\\s)relanc(?:e|ez|er)(?![\\p{L}])",
    ].join("|") +
    ")(?![\\p{L}])",
  "iu",
);

export function echangeEvoque(consigne: string): boolean {
  return ECHANGE_EVOQUE.test(consigne);
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce que la personne fait d'UN CLIC : la suite proposée
// ═══════════════════════════════════════════════════════════════════════════
//
// Sa demande du 14/10/2026 : « chaque action doit être actionnable avec un
// bouton ». Une réponse qui finit sur « Souhaitez-vous que je prépare un e-mail
// pour chacune ? » obligeait à écrire « oui » — et, le 13/10, à écrire « fait
// le » deux fois. La suite proposée devient un bouton sous la réponse.

/** La suite qu'une réponse propose, et le bouton qui l'accepte. */
export interface SuiteProposee {
  /** La question posée, telle quelle. */
  question: string;
  /** Le texte du bouton — et ce qu'il envoie, mot pour mot. */
  libelle: string;
}

/** Une question qui OFFRE de faire quelque chose. */
const OFFRE = mot(
  "souhaitez-vous|voulez-vous|désirez-vous|aimeriez-vous|dois-je|puis-je|faut-il|est-ce que je (?:peux|dois)" +
    "|je (?:peux|pourrais)(?: aussi| également)?",
);
/** Une question qui demande une INFORMATION : seule la personne peut y répondre, en l'écrivant. */
const QUESTION_OUVERTE =
  /^(?:quel(?:le)?s?|qui|où|quand|comment|combien|pourquoi|lequel|laquelle|lesquel(?:le)?s|(?:à|de|sur|pour|par|avec|dans) (?:quel(?:le)?s?|qui|où|combien))(?![\p{L}])/iu;
/**
 * Deux ACTIONS offertes au choix : un « oui » n'en choisirait aucune.
 *
 * ⚠️  Pas « ou » seul : « …dès que vous aurez leur e-mail ou téléphone ? » ne
 *     propose qu'une chose (banc du 14/10/2026).
 */
const ALTERNATIVE = mot(
  "ou (?:préférez|voulez|souhaitez|aimeriez|désirez|faut-il|dois-je|que|qu['’]|bien)|ou plutôt|plutôt que|ou alors",
);
/** Les verbes dont la forme en « que je … » n'est pas celle qu'on dit (« que je fasse » ≠ « fais »). */
const SUBJONCTIF_IRREGULIER = mot(
  "fasse|puisse|sache|aille|prenne|reprenne|mette|transmette|soumette|vienne|dise|écrive|réécrive|lise|relise|joigne" +
    "|convertisse|remplisse|choisisse|réunisse|finisse|établisse|sois|soit|aie|ait",
);

export function suiteProposee(reponse: string): SuiteProposee | null {
  const lignes = reponse.trim().split(/\n+/);
  const derniere = (lignes[lignes.length - 1] ?? "").replace(/[*_]+/g, "").replace(/^\s*(?:[-•]\s+)?/, "").trim();
  const question = (derniere.split(/(?<=[.!…:])\s+/).pop() ?? "").trim();
  if (!question.endsWith("?") || question.length > 220) return null;
  if (!OFFRE.test(question) || QUESTION_OUVERTE.test(question) || ALTERNATIVE.test(question)) return null;

  // « Souhaitez-vous que je prépare un e-mail pour chacune ? » → « Oui, prépare
  // un e-mail pour chacune » : la forme en « que je » d'un verbe en -er est
  // celle qu'on lui dit. Sinon — un pronom, un verbe irrégulier —, « Oui, vas-y ».
  const clause = /que je ([^?]+?)\s*\?$/iu.exec(question)?.[1]?.trim() ?? "";
  const dite =
    clause.length > 0 &&
    clause.length <= 60 &&
    /^\p{L}+e(?![\p{L}])/u.test(clause) &&
    !/^(?:le|la|les|l['’]|vous|lui|leur|leurs|en|y|me|te|se|nous)(?![\p{L}])/iu.test(clause) &&
    !SUBJONCTIF_IRREGULIER.test(clause.split(/\s+/)[0]);
  return { question, libelle: dite ? `Oui, ${clause}` : "Oui, vas-y" };
}

/** « Oui », « ok », « vas-y », « fais-le » : la personne accepte ce qu'on vient de lui proposer. */
const ACQUIESCEMENT =
  /^\s*(?:oui|ouais|ok|okay|d['’]accord|vas-?y|allez-?y|go|fais[- ]le|fait[- ]le|faites[- ]le|parfait|super|c['’]est bon|exactement|volontiers|bien s[uû]r|absolument|avec plaisir|yes)(?![\p{L}])/iu;

export function acquiescement(consigne: string): boolean {
  return consigne.trim().length <= 80 && ACQUIESCEMENT.test(consigne);
}

/**
 * La consigne du tour, telle que la boucle doit la comprendre.
 *
 * « Oui, vas-y » ne dit rien seul : c'est la question qu'il accepte qui dit le
 * geste. Sans elle, la boucle ne savait pas qu'un geste était demandé — et
 * laissait passer un « Souhaitez-vous que je… ? » de plus au lieu du travail.
 */
export function consigneDuTour(
  fil: readonly { role: string; contenu: string; outilStatut?: string | null; outilResultat?: unknown }[],
): string {
  let i = fil.length - 1;
  while (i >= 0 && fil[i].role !== "user") i--;
  if (i < 0) return "";
  const consigne = fil[i].contenu;
  // ⚠️  Une CORRECTION ne dit pas la demande : « rajoute le lien de notre site
  //     dans tous les mails » ne dit plus qu'il fallait écrire aux pistes de
  //     Bayeux. Les gardes qui lisent la consigne — un message demandé, quoi
  //     présenter, l'étape après l'envoi — liraient une demande amputée. Elle
  //     est donc lue AVEC la demande qu'elle corrige.
  if (corrigeDesGestes(fil, i)) {
    const corrigee = consigneDuTour(fil.slice(0, i));
    return corrigee ? `${corrigee}\n${consigne}` : consigne;
  }
  if (!acquiescement(consigne)) return consigne;
  for (let j = i - 1; j >= 0; j--) {
    if (fil[j].role === "user") break;
    if (fil[j].role !== "assistant" || !fil[j].contenu.trim()) continue;
    const suite = suiteProposee(fil[j].contenu);
    return suite ? `${consigne} — ${suite.question}` : consigne;
  }
  return consigne;
}

/**
 * La réponse n'est QUE la ligne « J'ai compris : … » (consigne, règle 7 bis) —
 * sans résultat derrière. Une réponse qui commence ainsi puis donne le
 * résultat n'en est pas une.
 */
export function reformuleSansAgir(reponse: string): boolean {
  const lignes = reponse.trim().split(/\n+/).filter((l) => l.trim());
  return lignes.length > 0 && lignes.length <= 3 && /^\s*(?:[*_]+\s*)?j['’]ai compris\b/i.test(lignes[0]);
}

/** Ce qu'il faut savoir d'un outil déclaré pour reconnaître son appel écrit en texte. */
export interface SignatureDOutil {
  nom: string;
  parametres: readonly string[];
  obligatoires: readonly string[];
}

/** Les objets JSON écrits dans un texte, avec leur place. PUR. */
function objetsEcrits(texte: string): { debut: number; fin: number; valeur: Record<string, unknown> }[] {
  const trouves: { debut: number; fin: number; valeur: Record<string, unknown> }[] = [];
  let i = texte.indexOf("{");
  while (i >= 0) {
    // L'accolade qui ferme celle-ci — les chaînes lues comme des chaînes.
    let profondeur = 0;
    let dansUneChaine = false;
    let fin = -1;
    for (let j = i; j < texte.length; j++) {
      const c = texte[j];
      if (dansUneChaine) {
        if (c === "\\") j++;
        else if (c === '"') dansUneChaine = false;
      } else if (c === '"') dansUneChaine = true;
      else if (c === "{") profondeur++;
      else if (c === "}" && --profondeur === 0) {
        fin = j + 1;
        break;
      }
    }
    if (fin < 0) {
      // Une accolade jamais fermée : la suivante peut ouvrir un vrai objet.
      i = texte.indexOf("{", i + 1);
      continue;
    }
    try {
      const valeur: unknown = JSON.parse(texte.slice(i, fin));
      if (valeur && typeof valeur === "object" && !Array.isArray(valeur)) {
        trouves.push({ debut: i, fin, valeur: valeur as Record<string, unknown> });
        i = texte.indexOf("{", fin);
        continue;
      }
    } catch {
      // Pas du JSON : une accolade de texte.
    }
    i = texte.indexOf("{", i + 1);
  }
  return trouves;
}

/**
 * L'appel d'un outil ÉCRIT dans la réponse au lieu d'être fait. PUR.
 *
 * ⚠️  Banc du 14/10/2026, assistant de la messagerie : « Je vais maintenant
 *     chercher pour Bessin Rectification, Ets Garnier et Maisons Vivre Ici.
 *     {"recherches": [...], "lieu": "Bayeux", "combien": 3} » — et le travail
 *     s'arrêtait là. La personne aurait lu ce bloc, et rien n'était cherché.
 *
 * Reconnu à un objet JSON dont TOUTES les clés sont des paramètres d'un outil
 * déclaré, et qui porte tous ses paramètres obligatoires. Rend les outils
 * possibles et la réponse SANS le bloc — ni sa clôture de code, ni le nom de
 * l'outil écrit devant.
 */
export function appelEcritEnTexte(
  reponse: string,
  outils: readonly SignatureDOutil[],
): { outils: string[]; sans: string } | null {
  const reconnus: { debut: number; fin: number }[] = [];
  const noms = new Set<string>();
  for (const objet of objetsEcrits(reponse)) {
    const cles = Object.keys(objet.valeur);
    if (cles.length === 0) continue;
    const siens = outils.filter((o) => cles.every((c) => o.parametres.includes(c)) && o.obligatoires.every((c) => cles.includes(c)));
    if (siens.length === 0) continue;
    reconnus.push(objet);
    for (const o of siens) noms.add(o.nom);
  }
  if (reconnus.length === 0) return null;

  let sans = reponse;
  for (const r of [...reconnus].reverse()) sans = sans.slice(0, r.debut) + sans.slice(r.fin);
  const nommes = [...noms].join("|");
  sans = sans
    .replace(/```[a-z]*\s*```/gi, "")
    .replace(/\[TOOL_CALLS\]|\[ARGS\]|\[CALL_ID\]\S*/g, "")
    .replace(new RegExp(`(?:${nommes})\\s*\\(\\s*\\)`, "g"), "")
    .replace(new RegExp(`(?<![\\p{L}\\p{N}_])(?:${nommes})[ \\t]*:?[ \\t]*$`, "gmu"), "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { outils: [...noms], sans };
}

/**
 * La réponse TUTOIE la personne. PUR.
 *
 * ⚠️  Banc du 14/10/2026 : à « Qu'est-ce que tu sais faire ? », il a répondu
 *     « j'ouvre leurs écrans pour que tu les consultes » — la question
 *     tutoyait, la réponse a suivi. Tout le produit vouvoie (consigne, règle 6).
 *
 * Les formes sans ambiguïté — « tu », « te », « toi », « ta », « tes »,
 * « t'as », « peux-tu » —, pas « ton », qui est aussi le ton d'un message. Une
 * citation (« … », "…", `…`, une ligne « > »), une adresse ou un lien ne
 * comptent pas.
 */
export function tutoie(reponse: string): boolean {
  const propre = reponse
    .replace(/«[^»]*»/g, " ")
    .replace(/"[^"\n]*"/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/\S+@\S+|https?:\/\/\S+/g, " ");
  return /(?<![\p{L}\p{N}'’@./_-])(?:tu|te|toi|ta|tes)(?![\p{L}\p{N}'’@._-])|(?<![\p{L}\p{N}])t['’](?=[aeéèêiouyh])|-(?:tu|toi)(?![\p{L}\p{N}])/iu.test(
    propre,
  );
}

/** La réponse se termine-t-elle par une question posée à la personne ? */
export function finitParUneQuestion(reponse: string): boolean {
  return /\?\s*(?:\*+|_+)?\s*$/.test(reponse.trim());
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce qu'une réponse cite — et qui doit avoir été lu
// ═══════════════════════════════════════════════════════════════════════════

/** Une adresse e-mail, telle qu'on l'écrit. */
const ADRESSE_CITEE = /[a-z0-9][a-z0-9._%+-]*@(?:[a-z0-9-]+\.)+[a-z]{2,24}/gi;
/** Un numéro de téléphone français, quelle que soit son écriture. */
const TELEPHONE_CITE = /(?:(?:\+|00)33[\s.\u00a0\u202f-]?[1-9]|0[1-9])(?:[\s.\u00a0\u202f-]?\d{2}){4}/g;
/** L'identifiant d'un document : « FAC-2026-00118 », « CRM-LEAD-2026-00412 ». */
const IDENTIFIANT_CITE = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d{4}-\d{3,6}\b/g;

/** Un numéro, réduit à ses chiffres, l'indicatif français ramené à « 0 ». */
export function chiffresDuTelephone(numero: string): string {
  const c = numero.replace(/\D/g, "");
  if (c.startsWith("0033")) return `0${c.slice(4)}`;
  if (c.startsWith("33") && c.length === 11) return `0${c.slice(2)}`;
  return c;
}

/** Tous les numéros de téléphone écrits dans un texte, réduits à leurs chiffres. */
export function telephonesDe(texte: string): string[] {
  return [...new Set((texte.match(TELEPHONE_CITE) ?? []).map(chiffresDuTelephone))];
}

export interface ValeursCitees {
  adresses: string[];
  telephones: string[];
  identifiants: string[];
}

/**
 * Les coordonnées et les identifiants qu'une réponse écrit EN CLAIR.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE CONTRÔLE EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le banc d'essai du 02/10/2026 : la recherche avait rendu trois journaux, avec
 * leurs vraies coordonnées. Dans sa réponse, le modèle en a écrit d'autres —
 * « publicite@… » pour « pub@… », et trois numéros de téléphone qui n'existaient
 * nulle part. Rien ne l'y obligeait : il a « mis en forme » ce qu'il avait sous
 * les yeux, et la mise en forme a inventé.
 *
 * Une adresse, un téléphone, un numéro de facture ne se reformulent pas. Soit la
 * valeur a été LUE — par un outil, ou écrite par la personne —, soit elle n'a
 * rien à faire dans une réponse. Ce sont les trois seules choses qu'on puisse
 * vérifier mot pour mot, et ce sont celles qu'on recopie pour s'en servir.
 */
export function valeursCitees(reponse: string): ValeursCitees {
  return {
    adresses: [...new Set((reponse.match(ADRESSE_CITEE) ?? []).map((a) => a.toLowerCase().replace(/[.)]+$/, "")))],
    telephones: telephonesDe(reponse),
    identifiants: [...new Set(reponse.match(IDENTIFIANT_CITE) ?? [])],
  };
}

/** Les adresses web qu'une réponse écrit — liens et adresses nues. PUR. */
export function adressesWebCitees(reponse: string): string[] {
  const vues = new Set<string>();
  // Sans la ponctuation qui la suit, ni la barre finale : « …/contact/ » est « …/contact ».
  for (const m of reponse.matchAll(/https?:\/\/[^\s)<>\]"'»]+/gi)) vues.add(m[0].replace(/[.,;:!?]+$/, "").replace(/\/+$/, ""));
  return [...vues];
}

/** Un lien qui propose un geste : sans adresse vraie, il ne reste rien à montrer. */
const LIBELLE_D_ACTION = /^(?:ouvrir|voir|envoyer|cliquez|cliquer|accéder|acceder|télécharger|telecharger|consulter|afficher|lire)(?![\p{L}])/iu;

/**
 * Un lien que rien n'a lu ne s'affiche pas. PUR.
 *
 * ⚠️  Sa vraie conversation du 14/10/2026 (vers 15 h 45) : « [Ouvrir le
 *     brouillon](https://messagerie.node-os.fr/?brouillon=Hydrotec_20261014) »,
 *     huit fois — une adresse qui n'existe pas, des brouillons jamais faits.
 *     « Je ne peux pas ouvrir les brouillons. » La consigne interdit déjà les
 *     liens (règle 24) ; ici, le code les retire : un lien d'action inventé
 *     disparaît, un autre redevient du texte. Les boutons, eux, viennent des
 *     outils.
 */
export function sansLiensInventes(reponse: string, connu: (valeur: string) => boolean): string {
  const sansLien = reponse.replace(/\[([^\]\n]{1,160})\]\(((?:https?:\/\/|\/)[^)\s]*)\)/gi, (tout, libelle: string, cible: string) =>
    connu(cible) ? tout : LIBELLE_D_ACTION.test(libelle.trim()) ? "" : libelle,
  );
  return sansLien === reponse ? reponse : sansLien.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Ce que la conversation sait avoir lu — la forme attendue par `valeursInventees`. */
export interface CeQuiSeVerifie {
  connu(valeur: string): boolean;
  telephoneConnu(chiffres: string): boolean;
}

/** Parmi ce que la réponse cite, ce qui n'a été lu NULLE PART, tel qu'on le montrera. */
export function valeursInventees(reponse: string, lu: CeQuiSeVerifie): string[] {
  const c = valeursCitees(reponse);
  return [
    ...c.adresses.filter((a) => !lu.connu(a)),
    // Un numéro se montre comme la réponse l'a écrit, pas réduit à ses chiffres.
    ...(reponse.match(TELEPHONE_CITE) ?? [])
      .filter((n, i, tous) => tous.findIndex((x) => chiffresDuTelephone(x) === chiffresDuTelephone(n)) === i)
      .filter((n) => !lu.telephoneConnu(chiffresDuTelephone(n)))
      .map((n) => n.replace(/\s+/g, " ").trim()),
    ...c.identifiants.filter((i) => !lu.connu(i)),
    // Une adresse web que rien n'a lue est inventée, comme une adresse e-mail.
    ...adressesWebCitees(reponse).filter((u) => !lu.connu(u)),
  ];
}

// ═══════════════════════════════════════════════════════════════════════════
// Les montants et les chiffres : lus, ou pas écrits
// ═══════════════════════════════════════════════════════════════════════════

/** Un nombre écrit dans un texte, et ce qu'il vaut. */
export interface NombreCite {
  /** Tel qu'il est écrit — c'est ce qu'on montrera. */
  ecrit: string;
  valeur: number;
}

/** « 3 120 », « 3.120 », « 3120,50 » → 3120 et 3120.5. */
function valeurDe(entier: string, decimales?: string): number {
  return Number(`${entier.replace(/[^\d]/g, "")}${decimales ? `.${decimales}` : ""}`);
}

// « 3 120,00 € », « 18,4 k€ », « 250 euros » — les milliers séparés par une
// espace (ordinaire, insécable, fine) ou un point.
const MONTANT =
  /(?<![\p{L}\d.,])(\d{1,3}(?:[\s  .]\d{3})+|\d+)(?:[.,](\d{1,2}))?[\s  ]?(k€|M€|€|euros?(?![\p{L}]))/giu;

/**
 * Les montants en euros qu'un texte écrit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI ILS SE VÉRIFIENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La consigne dit « tu ne calcules pas ». Elle ne suffit pas : un modèle qui a
 * trois factures sous les yeux en écrit la somme, et la somme d'un modèle de
 * langage est fausse une fois sur dix — dans une relance, c'est un montant
 * réclamé à tort. Un montant a donc le même statut qu'une adresse : soit un
 * outil l'a RENDU (ou la personne l'a écrit), soit il n'a rien à faire dans une
 * réponse ni dans un message. Le total, lui, se demande à la base.
 */
export function montantsCites(texte: string): NombreCite[] {
  const vus = new Set<number>();
  const sortie: NombreCite[] = [];
  for (const m of texte.matchAll(MONTANT)) {
    const unite = m[3].toLowerCase();
    const valeur = valeurDe(m[1], m[2]) * (unite === "k€" ? 1_000 : unite === "m€" ? 1_000_000 : 1);
    if (!Number.isFinite(valeur) || vus.has(valeur)) continue;
    vus.add(valeur);
    sortie.push({ ecrit: m[0].replace(/\s+/g, " ").trim(), valeur });
  }
  return sortie;
}

// « 30 % », « 1 200 clients », « 15 ans d'expérience » : ce qu'on avance pour convaincre.
const CHIFFRE_AVANCE =
  /(?<![\p{L}\d.,])(\d{1,3}(?:[\s  .]\d{3})+|\d+)(?:[.,](\d{1,2}))?[\s  ]?(%|pour cent(?![\p{L}])|(?:clients?|entreprises?|utilisateurs?|artisans?|salari(?:é|e)s?|collaborateurs?|lecteurs?|abonn(?:é|e)s?|professionnels?|soci(?:é|e)t(?:é|e)s?)(?![\p{L}])|an(?:s|n(?:é|e)es?) d['’]exp(?:é|e)rience)/giu;

/** Les chiffres qu'un texte AVANCE : un pourcentage, un nombre de clients, des années d'expérience. */
export function chiffresAvances(texte: string): NombreCite[] {
  const vus = new Set<string>();
  const sortie: NombreCite[] = [];
  for (const m of texte.matchAll(CHIFFRE_AVANCE)) {
    const ecrit = m[0].replace(/\s+/g, " ").trim();
    if (vus.has(ecrit)) continue;
    vus.add(ecrit);
    sortie.push({ ecrit, valeur: valeurDe(m[1], m[2]) });
  }
  return sortie;
}

/**
 * Ce nombre est-il ÉCRIT quelque part dans ce qui a été lu ?
 *
 * Cherché comme un nombre entier, pas comme une suite de caractères : « 20 »
 * n'est pas dans « 2026 », et « 3 120 » est bien « 3120.0 ». Un montant arrondi
 * à l'euro (« 15 333 € » pour 15333.33) est tenu pour lu ; un montant cité avec
 * ses centimes doit les avoir.
 */
export function nombreLu(corpus: string, valeur: number): boolean {
  if (!Number.isFinite(valeur) || valeur < 0) return false;
  const entier = Math.trunc(valeur);
  // « 3120 » s'écrit aussi « 3 120 », « 3.120 », « 3 120 ».
  const groupes = String(entier).replace(/\B(?=(\d{3})+(?!\d))/g, "\u0000").split("\u0000");
  const partieEntiere = groupes.join("[\\s\\u00a0\\u202f.]?");
  const centimes = Math.round((valeur - entier) * 100);
  const suite =
    centimes === 0
      ? "(?:[.,]\\d+)?"
      : `[.,]${String(centimes).padStart(2, "0").replace(/0+$/, "")}0*`;
  return new RegExp(`(?<![\\d.,])${partieEntiere}${suite}(?![\\d])`).test(corpus);
}

/** Parmi les nombres cités, ceux que rien n'a lu — tels qu'ils sont écrits. */
export function nombresInconnus(cites: readonly NombreCite[], connu: (valeur: number) => boolean): string[] {
  return cites.filter((n) => !connu(n.valeur)).map((n) => n.ecrit);
}

// « … » et “…” : ce qu'un texte cite mot pour mot. Deux mots au moins — un seul
// mot entre guillemets est une façon de parler, pas une citation.
const CITATION = /«\s*([^«»]{6,120}?)\s*»|“([^“”]{6,120}?)”/gu;

/** Ce qu'un texte cite entre guillemets — le nom d'une rubrique, le titre d'un article. */
export function citations(texte: string): string[] {
  return [...texte.matchAll(CITATION)]
    .map((m) => (m[1] ?? m[2] ?? "").replace(/\s+/g, " ").trim())
    .filter((c) => c.split(" ").length >= 2);
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce que la personne veut présenter
// ═══════════════════════════════════════════════════════════════════════════

/** Ce qu'il faut de mots, au moins, pour dire ce qu'on présente. « Le logiciel » n'en est pas. */
export const PRESENTATION_MIN = 40;

// « présenter X », « présente-leur X », « proposez à chacun X », « parle-leur de X »…
const INTRODUIT_UNE_PRESENTATION =
  /(?:pr[ée]sent(?:er|e|ez|ant|ation)|fai(?:re|s|tes)(?:[-\s]+(?:leur|lui))? conna[îi]tre|promouvoir|propos(?:er|e|ez)|d[ée]cri(?:re|s|vez)|expliqu(?:er|e|ez)|parl(?:er|e|ez))(?:[-\s]+(?:leur|lui|à chacun|aux? \S+))?(?:\s+de)?[\s:]+/giu;

/**
 * Ce que la personne a dit vouloir présenter, ou `null` si elle ne l'a pas dit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI LE CODE EN DÉCIDE, ET PAS LE MODÈLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Écrire à des inconnus au nom de l'entreprise exige de savoir ce qu'elle veut
 * dire d'elle. Deux essais ont laissé ce jugement au modèle (banc du 02/10/2026) :
 *
 *   • sans garde, à « présente-leur le logiciel », il a inventé le produit —
 *     « un outil pour gérer vos abonnés et vos revenus publicitaires » ;
 *   • avec une règle (« recopie ce qu'elle a dit, sinon demande »), il a
 *     redemandé ce qu'il fallait présenter à quelqu'un qui venait de l'écrire en
 *     deux lignes.
 *
 * La question — « a-t-elle dit quoi présenter ? » — a une réponse lisible dans
 * son message. Elle est donc lue ICI, une fois, et la suite est DITE au modèle :
 * écris, ou demande.
 *
 * Deux cas comptent pour une présentation :
 *   • ce qui suit « présenter », « faire connaître », « proposer »… dans un de
 *     ses messages, s'il y en a assez pour décrire quelque chose ;
 *   • sa RÉPONSE à la question de l'agent : quand elle écrit de nouveau après
 *     qu'il a demandé, ce qu'elle écrit est la présentation.
 */
export function presentationDonnee(messagesDeLaPersonne: readonly string[]): string | null {
  // Les fichiers joints ne sont pas ce qu'elle a écrit.
  const textes = messagesDeLaPersonne.map((m) => m.replace(/\n\n\[Fichiers? joints? : [^\]]*\]\s*$/u, "").trim());

  // Sa réponse à une question : le dernier message, quand ce n'est pas le premier.
  if (textes.length > 1 && textes[textes.length - 1].length >= PRESENTATION_MIN) return textes[textes.length - 1];

  for (const texte of [...textes].reverse()) {
    for (const m of texte.matchAll(INTRODUIT_UNE_PRESENTATION)) {
      const suite = texte.slice((m.index ?? 0) + m[0].length).trim();
      if (suite.length >= PRESENTATION_MIN) return suite;
    }
  }
  return null;
}

/** La personne demande-t-elle d'ÉCRIRE à quelqu'un — et pas seulement de trouver ? */
export function veutEcrire(consigne: string): boolean {
  return /envoie|envoy|[ée]cri[rstv]|e-?mails?(?![\p{L}])|courriel|message|contacte[rz]?(?![\p{L}])|relance/iu.test(consigne);
}

/**
 * La personne demande-t-elle une FICHE pour ce qu'on trouve — « crée une piste
 * pour chacun », « ajoute-les au CRM » ?
 *
 * « Trouve des prospects à Caen » n'en demande pas : il faut le verbe.
 */
export function veutDesFiches(consigne: string): boolean {
  return /(?<![\p{L}])(?:cr[ée]{1,2}[rsz]?|ajout\p{L}*|enregistr\p{L}*|import\p{L}*|rang(?:e|ez|er)|mets?|mettez|mettre)(?![\p{L}])[^.?!\n]{0,80}?(?<![\p{L}])(?:pistes?|fiches?|prospects?|crm)(?![\p{L}])/iu.test(
    consigne,
  );
}
