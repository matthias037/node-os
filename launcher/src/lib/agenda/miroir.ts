import { createHash } from "node:crypto";

import type { ElementAgenda } from "@/lib/agenda/ics";

/**
 * Le miroir d'agenda : tenir, dans un calendrier du compte de la personne, la
 * copie exacte de ses échéances NØDE OS.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE LE MIROIR EST, ET CE QU'IL N'EST PAS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * NØDE OS est la source ; le calendrier en est la VUE. Le miroir n'y lit rien
 * d'autre que ce qu'il y a lui-même écrit, et ne touche qu'à cela : chaque
 * événement qu'il crée porte une marque, et un événement sans marque — celui
 * que la personne a ajouté à la main dans ce calendrier — ne lui appartient
 * pas. Il ne le modifie pas, ne le supprime pas, ne le compte pas.
 *
 * ── Les trois façons de mal faire, et ce qui les empêche ───────────────────
 *
 *   1. DOUBLER. Le processus meurt entre « créer l'événement » et « noter son
 *      identifiant » : à la passe suivante, l'échéance semble absente, on la
 *      recrée, et la personne la voit deux fois. → La ligne est posée AVANT la
 *      création ; une ligne sans identifiant fait d'abord CHERCHER l'événement
 *      par sa marque, et ne le recrée que s'il n'existe pas.
 *
 *   2. EFFACER CE QUI N'EST PAS À NOUS. Retrouver un calendrier « NØDE OS »
 *      déjà là (compte relié une seconde fois) et le vider pour repartir
 *      propre. → On n'adopte que les événements qui portent notre marque.
 *
 *   3. S'ACHARNER. Une première passe sur six cents échéances, en rafale,
 *      ferait répondre « trop de requêtes » à Microsoft et couperait la
 *      personne de son propre agenda. → Un budget d'appels par passe ; le
 *      reste attend la suivante, les échéances les plus proches d'abord.
 *
 * ⚠️  Ce module ne connaît AUCUN fournisseur. Ce qu'il sait faire d'un agenda
 *     tient dans `AgendaDistant` ; Outlook en est une mise en œuvre
 *     (`lib/microsoft365/agenda-outlook.ts`), Google Agenda pourra en être une
 *     autre sans qu'une ligne d'ici ne change.
 */

/**
 * À augmenter quand la façon d'ÉCRIRE un événement change (rappel, couleur,
 * disponibilité) : toutes les empreintes changent alors, et chaque événement
 * est réécrit à la passe suivante. Sans cela, un correctif d'écriture ne
 * toucherait que les échéances modifiées après lui.
 */
export const VERSION_ECRITURE = 1;

/**
 * L'empreinte de ce qui s'écrit dans l'agenda pour cette échéance.
 *
 * ⚠️  `modifie` n'en fait PAS partie : une fiche réenregistrée sans rien
 *     changer d'utile (un commentaire, un autre champ) ne doit provoquer aucune
 *     écriture chez le fournisseur.
 */
export function empreinteDe(e: ElementAgenda): string {
  const quand = e.jourEntier ? ["J", e.premierJour, e.dernierJour] : ["H", e.debut.toISOString(), e.fin.toISOString()];
  const contenu = [VERSION_ECRITURE, e.uid, e.titre, e.detail ?? "", e.categorie ?? "", e.occupe ? 1 : 0, ...quand];
  return createHash("sha256").update(JSON.stringify(contenu)).digest("hex");
}

/** Le jour où tombe une échéance, « AAAA-MM-JJ » : c'est lui qui ordonne les créations. */
const jourDe = (e: ElementAgenda) => (e.jourEntier ? e.premierJour : e.debut.toISOString().slice(0, 10));

/** Ce qu'un fournisseur d'agenda doit savoir faire. Chaque méthode est UN appel chez lui (ou une liste paginée). */
export interface AgendaDistant {
  /** Retrouve notre calendrier par son nom, ou le crée. */
  calendrier(nom: string): Promise<{ id: string; retrouve: boolean }>;
  /** Le calendrier que nous connaissons existe-t-il encore ? */
  existe(calendrier: string): Promise<boolean>;
  /** Les événements du calendrier qui portent NOTRE marque — et eux seuls. */
  marques(calendrier: string): Promise<Array<{ id: string; uid: string }>>;
  /** L'événement qui porte cette marque, s'il existe. */
  trouver(calendrier: string, uid: string): Promise<string | null>;
  /** @returns L'identifiant de l'événement créé. */
  creer(calendrier: string, e: ElementAgenda, transaction: string): Promise<string>;
  /** @returns `false` si l'événement n'existe plus chez le fournisseur. */
  modifier(id: string, e: ElementAgenda): Promise<boolean>;
  /** Un événement déjà parti n'est pas une erreur. */
  supprimer(id: string): Promise<void>;
}

/**
 * Le calendrier n'existe plus chez le fournisseur : la personne l'a supprimé.
 *
 * Ce n'est pas une panne, c'est une DÉCISION — et le recréer en silence à
 * chaque passe serait la lui refuser. Le miroir s'arrête, et l'écran le dit.
 */
export class CalendrierAbsent extends Error {
  constructor() {
    super("Le calendrier du miroir n'existe plus chez le fournisseur.");
    this.name = "CalendrierAbsent";
  }
}

export interface LigneMiroir {
  uid: string;
  /** `null` : la création a été préparée, sa réponse n'a jamais été notée. */
  evenement: string | null;
  transaction: string;
  /** Vide : contenu inconnu (événement retrouvé), à réécrire. */
  empreinte: string;
}

/** La mémoire du miroir. Chaque méthode est UNE écriture, validée aussitôt : une passe interrompue garde ce qu'elle a fait. */
export interface DepotMiroir {
  lignes(): Promise<LigneMiroir[]>;
  /** `null` : le calendrier n'existe plus (supprimé par nous, après en avoir retiré nos échéances). */
  poserCalendrier(id: string | null): Promise<void>;
  /** Remplace tout ce qu'on croyait savoir par ce qui porte notre marque dans le calendrier. */
  adopter(marques: ReadonlyArray<{ uid: string; evenement: string; transaction: string }>): Promise<void>;
  /** Pose (ou repose) la ligne d'une création à venir : sans identifiant, avec son numéro. */
  preparer(uid: string, transaction: string): Promise<void>;
  confirmer(uid: string, evenement: string, empreinte: string): Promise<void>;
  oublier(uid: string): Promise<void>;
}

export interface BilanMiroir {
  crees: number;
  modifies: number;
  supprimes: number;
  /** Ce qui reste à écrire, faute de budget : la passe suivante le prendra. */
  restants: number;
  /** Les échéances présentes et exactes dans le calendrier à l'issue de la passe. */
  aJour: number;
  /** Le calendrier de cette passe — créé, retrouvé, ou déjà connu. */
  calendrier: string;
}

/**
 * Une passe du miroir pour UNE personne.
 *
 * @param m.calendrier L'identifiant connu, ou `null` à la première passe.
 * @param m.budget     Le nombre d'appels au fournisseur que cette passe s'autorise.
 * @param m.transaction Tire un numéro de création — injecté, pour des essais rejouables.
 * @param m.aujourdhui Le jour courant, « AAAA-MM-JJ » : les échéances à venir passent avant les passées.
 * @throws CalendrierAbsent le calendrier connu n'existe plus.
 */
export async function executerMiroir(m: {
  distant: AgendaDistant;
  depot: DepotMiroir;
  nom: string;
  calendrier: string | null;
  elements: readonly ElementAgenda[];
  budget: number;
  transaction: () => string;
  aujourdhui: string;
}): Promise<BilanMiroir> {
  const { distant, depot } = m;
  let budget = m.budget;
  const bilan: BilanMiroir = { crees: 0, modifies: 0, supprimes: 0, restants: 0, aJour: 0, calendrier: "" };

  // ── 1. Le calendrier ──────────────────────────────────────────────────────
  let calendrier = m.calendrier;
  if (!calendrier) {
    const c = await distant.calendrier(m.nom);
    calendrier = c.id;

    // Retrouvé : ce qui porte notre marque devient ce qu'on sait. Créé à
    // l'instant : il est vide, et tout ce qu'on croyait savoir est faux.
    const marques = c.retrouve ? await distant.marques(calendrier) : [];
    const vus = new Set<string>();
    const gardees: Array<{ uid: string; evenement: string; transaction: string }> = [];
    for (const marque of marques) {
      if (vus.has(marque.uid)) {
        // Deux événements pour une même échéance : le second est un doublon, à nous lui aussi.
        await distant.supprimer(marque.id);
        bilan.supprimes++;
        continue;
      }
      vus.add(marque.uid);
      gardees.push({ uid: marque.uid, evenement: marque.id, transaction: m.transaction() });
    }
    await depot.adopter(gardees);
    // ⚠️  En DERNIER : si la passe meurt avant, le calendrier reste « inconnu »
    //     et tout ce bloc est rejoué — il ne fait que relire et réécrire.
    await depot.poserCalendrier(calendrier);
  } else {
    // ── Le seul appel d'une passe où rien n'a changé ────────────────────────
    //
    // ⚠️  Sans lui, une passe sans écriture ne parlerait jamais au fournisseur,
    //     et ne saurait donc jamais que la personne a supprimé le calendrier :
    //     l'écran dirait « 12 échéances à jour dans votre calendrier » d'un
    //     calendrier qui n'existe plus. C'est exactement le « Branché » sur
    //     parole de l'ancien écran. Un appel par passe en est le prix.
    budget--;
    if (!(await distant.existe(calendrier))) throw new CalendrierAbsent();
  }
  bilan.calendrier = calendrier;

  // ── 2. Ce qu'on veut, ce qu'on a ──────────────────────────────────────────
  const voulus = new Map<string, { e: ElementAgenda; empreinte: string }>();
  for (const e of m.elements) if (!voulus.has(e.uid)) voulus.set(e.uid, { e, empreinte: empreinteDe(e) });

  const lignes = new Map((await depot.lignes()).map((l) => [l.uid, l]));

  const aSupprimer = [...lignes.values()].filter((l) => !voulus.has(l.uid));
  const aModifier = [...lignes.values()].filter((l) => {
    const v = voulus.get(l.uid);
    return v !== undefined && l.evenement !== null && l.empreinte !== v.empreinte;
  });
  // Les échéances à venir d'abord, de la plus proche à la plus lointaine ; puis
  // les passées, de la plus récente à la plus ancienne. Si le budget s'épuise,
  // c'est ce qui compte le moins qui attend.
  const rang = (uid: string) => {
    const jour = jourDe(voulus.get(uid)!.e);
    return jour >= m.aujourdhui ? `0${jour}` : `1${String(99999999 - Number(jour.replace(/-/g, "")))}`;
  };
  const aCreer = [...voulus.keys()]
    .filter((uid) => {
      const l = lignes.get(uid);
      return l === undefined || l.evenement === null;
    })
    .sort((a, b) => rang(a).localeCompare(rang(b)));

  bilan.aJour = [...lignes.values()].filter((l) => l.evenement !== null && voulus.get(l.uid)?.empreinte === l.empreinte).length;

  // ── 3. Retirer ce qui n'a plus lieu d'être ────────────────────────────────
  //
  // D'abord : une relance faite qui reste affichée ment à la personne, alors
  // qu'une échéance qui tarde à apparaître ne fait que tarder.
  for (const l of aSupprimer) {
    if (budget <= 0) {
      bilan.restants++;
      continue;
    }
    budget--;
    // Une création préparée dont on n'a jamais su l'issue : l'événement existe
    // peut-être. On le cherche par sa marque avant d'oublier la ligne.
    const id = l.evenement ?? (await distant.trouver(calendrier, l.uid));
    if (id) {
      if (l.evenement === null) budget--;
      await distant.supprimer(id);
    }
    await depot.oublier(l.uid);
    bilan.supprimes++;
  }

  const creer = async (uid: string, transaction: string, deja: boolean): Promise<void> => {
    const v = voulus.get(uid)!;
    if (!deja) await depot.preparer(uid, transaction);
    budget--;
    const id = await distant.creer(calendrier, v.e, transaction);
    await depot.confirmer(uid, id, v.empreinte);
    bilan.aJour++;
  };

  // ── 4. Corriger ce qui a changé ───────────────────────────────────────────
  for (const l of aModifier) {
    if (budget <= 0) {
      bilan.restants++;
      continue;
    }
    const v = voulus.get(l.uid)!;
    budget--;
    if (await distant.modifier(l.evenement!, v.e)) {
      await depot.confirmer(l.uid, l.evenement!, v.empreinte);
      bilan.modifies++;
      bilan.aJour++;
      continue;
    }
    // L'événement n'existe plus : la personne l'a supprimé dans son agenda.
    // L'échéance, elle, est toujours due — et vient de changer : on la remet.
    if (budget <= 0) {
      await depot.preparer(l.uid, m.transaction());
      bilan.restants++;
      continue;
    }
    await creer(l.uid, m.transaction(), false);
    bilan.crees++;
  }

  // ── 5. Écrire ce qui manque ───────────────────────────────────────────────
  for (const uid of aCreer) {
    if (budget <= 0) {
      bilan.restants++;
      continue;
    }
    const l = lignes.get(uid);
    if (l) {
      // Reprise d'une création dont l'issue est inconnue : a-t-elle abouti ?
      budget--;
      const id = await distant.trouver(calendrier, uid);
      if (id) {
        const v = voulus.get(uid)!;
        if (budget <= 0) {
          bilan.restants++;
          continue;
        }
        budget--;
        if (await distant.modifier(id, v.e)) {
          await depot.confirmer(uid, id, v.empreinte);
          bilan.modifies++;
          bilan.aJour++;
          continue;
        }
      }
      if (budget <= 0) {
        bilan.restants++;
        continue;
      }
      await creer(uid, l.transaction, true);
      bilan.crees++;
      continue;
    }
    await creer(uid, m.transaction(), false);
    bilan.crees++;
  }

  return bilan;
}

/** La phrase d'une passe réussie — ce que l'écran montre à côté de la date. */
export function phraseDuBilan(b: BilanMiroir): string {
  const faits = [
    b.crees > 0 ? `${b.crees} ajoutée${b.crees > 1 ? "s" : ""}` : null,
    b.modifies > 0 ? `${b.modifies} corrigée${b.modifies > 1 ? "s" : ""}` : null,
    b.supprimes > 0 ? `${b.supprimes} retirée${b.supprimes > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  const detail = faits.length > 0 ? ` (${faits.join(", ")})` : "";
  if (b.aJour === 0 && b.restants === 0) return `Aucune échéance à afficher pour l'instant${detail}.`;
  const suite = b.restants > 0 ? ` ${b.restants} restent à écrire : elles suivent dans les minutes qui viennent.` : "";
  return `${b.aJour} échéance${b.aJour > 1 ? "s" : ""} à jour dans votre calendrier${detail}.${suite}`;
}

/**
 * Retire du calendrier tout ce que le miroir y a écrit — quand la personne
 * l'arrête. Le calendrier lui-même reste : elle a pu y ajouter les siens.
 *
 * @returns Le nombre d'événements qui restent à retirer, faute de budget.
 */
export async function viderMiroir(m: {
  distant: AgendaDistant;
  depot: DepotMiroir;
  calendrier: string | null;
  budget: number;
}): Promise<number> {
  let budget = m.budget;
  let restants = 0;
  for (const l of await m.depot.lignes()) {
    if (budget <= 0) {
      restants++;
      continue;
    }
    budget--;
    // Même prudence qu'à la passe : une création dont on n'a jamais su l'issue
    // a peut-être laissé un événement, qu'on cherche par sa marque.
    const id = l.evenement ?? (m.calendrier ? await m.distant.trouver(m.calendrier, l.uid) : null);
    if (id) {
      if (l.evenement === null) budget--;
      await m.distant.supprimer(id);
    }
    await m.depot.oublier(l.uid);
  }
  return restants;
}
