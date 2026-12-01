import type { Annonce } from "@/lib/marches/annonce";
import { lireDossier } from "@/lib/marches/dossier";
import { MARCHES_PAR_JUGEMENT, VERSION_DE_FICHE, empreinteDuMetier, faitsDuDossier, metierConnu, type MarcheAJuger, type MetierDeLEntreprise } from "@/lib/marches/fiche";
import type { FicheDeMarche, Pertinence } from "@/lib/marches/fiche-type";

/**
 * La passe de l'assistant des marchés pour UNE entreprise : écrire les fiches
 * qui manquent, puis dire de chaque marché s'il est son métier.
 *
 * Elle ne connaît ni le BOAMP, ni le modèle, ni la base : tout lui est donné
 * par un ATELIER (`service.ts` branche les vrais, les essais un atelier de
 * papier). Ce qui est ici, c'est l'ordre des gestes et ce qu'on s'interdit.
 *
 * ── Ce qu'on s'interdit ─────────────────────────────────────────────────────
 *
 *   • de redemander sans fin : une fiche refusée deux fois pour la même
 *     consigne n'est plus demandée (`ESSAIS_MAX`) ; les faits lus par le code
 *     restent, et la carte les montre. Un avis que le modèle n'a pas su rendre
 *     deux fois pour le même métier n'est plus demandé non plus. Seul ce qui
 *     est PASSAGER se redemande sans compter : le BOAMP muet, le modèle saturé,
 *     la base qui ne répond pas ;
 *   • de dépenser sans borne : la passe reçoit un BUDGET de fiches, et s'y
 *     tient — ce qui reste attendra la suivante ;
 *   • de juger sans savoir : pas de métier connu, pas d'avis ; pas de fiche,
 *     pas d'avis (on juge la fiche, jamais l'avis entier) ;
 *   • de garder un avis rendu pour un AUTRE métier : son empreinte ne
 *     correspond plus, il est rejugé.
 */

/** Deux essais par consigne : au-delà, c'est l'avis qui ne se laisse pas écrire. */
export const ESSAIS_MAX = 2;
/** Trois fiches demandées à la fois : assez pour qu'une liste de quinze soit prête en une demi-minute, assez peu pour ne pas saturer le modèle. */
export const FICHES_A_LA_FOIS = 3;

export interface FicheConnue {
  fiche: FicheDeMarche;
  version: number;
  essais: number;
}

/** Ce qu'on sait de l'avis « votre métier ? » d'un marché, pour une entreprise. */
export interface AvisConnu {
  /** `null` : le marché a été soumis au modèle pour ce métier, et rien d'utilisable n'en est revenu. */
  pertinence: Pertinence | null;
  /** Le métier d'après lequel il a été demandé. */
  empreinte: string;
  /** Combien de fois de suite il a été demandé pour ce métier sans avis utilisable. */
  essais: number;
}

export interface AtelierDeLAssistant {
  /** L'avis entier, relu au BOAMP ; `null` s'il n'y est plus. */
  lireLAvis(id: string): Promise<{ annonce: Annonce; corps: unknown } | null>;
  fichesGardees(ids: readonly string[]): Promise<Map<string, FicheConnue>>;
  /** Demande la fiche au modèle. Lève une erreur portant `transitoire` — vrai : c'est passager, un nouvel essai peut réussir. */
  ecrireLaFiche(avis: { annonce: Annonce; corps: unknown }): Promise<FicheDeMarche>;
  garderLaFiche(annonce: string, fiche: FicheDeMarche, version: number, echeance: string | null): Promise<void>;
  pertinencesGardees(ids: readonly string[]): Promise<Map<string, AvisConnu>>;
  /** Un avis par marché, dans l'ordre reçu ; `null` pour ceux que le modèle n'a pas jugés. Même erreur que `ecrireLaFiche`. */
  juger(metier: MetierDeLEntreprise, marches: readonly MarcheAJuger[]): Promise<(Pertinence | null)[]>;
  /** `pertinence` nul : demandé, sans réponse utilisable — gardé AUSSI, c'est ce qui borne les redemandes. */
  garderLesPertinences(empreinte: string, avis: readonly { annonce: string; pertinence: Pertinence | null }[]): Promise<void>;
}

export interface BilanDeLAssistant {
  /** Fiches écrites et gardées. */
  ecrites: number;
  /** Fiches demandées dont la réponse n'a pas pu être gardée (les faits, eux, le sont). */
  refusees: number;
  /** Fiches qui manquent encore, faute de budget : à la prochaine passe. */
  enAttente: number;
  /** Avis « votre métier ? » rendus et gardés. */
  juges: number;
  /** Marchés soumis au modèle dont aucun avis utilisable n'est revenu (c'est gardé : redemandé une fois, pas davantage). */
  sansAvis: number;
  /** Ce qui a échoué en route (BOAMP muet, modèle saturé, base) : rien n'en est gardé, tout sera redemandé. */
  erreurs: number;
}

const utilisable = (f: FicheConnue | undefined): f is FicheConnue => Boolean(f && f.version === VERSION_DE_FICHE && f.fiche.titre);
/** À (re)demander : jamais écrite, écrite par une ancienne consigne, ou refusée moins de `ESSAIS_MAX` fois. */
export const aEcrire = (f: FicheConnue | undefined): boolean => !f || f.version !== VERSION_DE_FICHE || (!f.fiche.titre && f.essais < ESSAIS_MAX);
/** À (re)juger : jamais demandé pour CE métier, ou demandé sans réponse utilisable moins de `ESSAIS_MAX` fois. */
export const aJuger = (connu: AvisConnu | undefined, empreinte: string): boolean => !connu || connu.empreinte !== empreinte || (!connu.pertinence && connu.essais < ESSAIS_MAX);
/** Seul ce qui se DIT passager l'est : une erreur inconnue se reproduirait à l'identique, elle compte un essai. */
const passager = (err: unknown): boolean => (err as { transitoire?: unknown } | null)?.transitoire === true;

export interface DitParLAssistant {
  /** La fiche de la consigne en cours — textes vides quand elle a été refusée ; `null` tant qu'elle n'est pas écrite. */
  fiche: FicheDeMarche | null;
  /** L'avis rendu d'après le métier D'AUJOURD'HUI ; `null` sinon. */
  pertinence: Pertinence | null;
}

/**
 * Ce que l'assistant a DÉJÀ écrit pour ces marchés — sans rien demander au
 * modèle —, et combien il lui reste à écrire (`manquants` : c'est ce qui fait
 * partir une passe, et ce que l'écran annonce).
 *
 * ⚠️  Une fiche d'une ancienne consigne ne se montre pas : elle sera réécrite.
 *     Un avis rendu pour un autre métier non plus : il dirait « votre métier »
 *     d'un métier que l'entreprise a corrigé depuis.
 */
export function ceQuiEstDit(ids: readonly string[], fiches: ReadonlyMap<string, FicheConnue>, pertinences: ReadonlyMap<string, AvisConnu>, metier: MetierDeLEntreprise): { parAvis: Map<string, DitParLAssistant>; manquants: number } {
  const jugeable = metierConnu(metier);
  const empreinte = jugeable ? empreinteDuMetier(metier) : "";
  const parAvis = new Map<string, DitParLAssistant>();
  let manquants = 0;
  for (const id of new Set(ids)) {
    const gardee = fiches.get(id);
    const fiche = gardee && gardee.version === VERSION_DE_FICHE ? gardee.fiche : null;
    const connu = pertinences.get(id);
    const pertinence = utilisable(gardee) && connu?.pertinence && connu.empreinte === empreinte ? { avis: connu.pertinence.avis, raison: connu.pertinence.raison } : null;
    parAvis.set(id, { fiche, pertinence });
    // Un marché que le modèle n'a pas su juger deux fois n'est plus « manquant » : l'écran n'attend plus rien pour lui.
    if (aEcrire(gardee) || (utilisable(gardee) && jugeable && aJuger(connu, empreinte))) manquants += 1;
  }
  return { parAvis, manquants };
}

async function parPaquets<T>(elements: readonly T[], taille: number, geste: (e: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < elements.length; i += taille) await Promise.all(elements.slice(i, i + taille).map(geste));
}

/**
 * `annonces` : les marchés que cette entreprise a sous les yeux (sa liste, et
 * ceux qu'elle suit). `budget` : combien de fiches cette passe a le droit de
 * demander au modèle.
 */
export async function preparerPourLEspace(params: { annonces: readonly Annonce[]; metier: MetierDeLEntreprise; budget: number; atelier: AtelierDeLAssistant }): Promise<BilanDeLAssistant> {
  const { atelier, metier } = params;
  const bilan: BilanDeLAssistant = { ecrites: 0, refusees: 0, enAttente: 0, juges: 0, sansAvis: 0, erreurs: 0 };
  // Un même avis ne se traite qu'une fois, même s'il figure dans la liste ET dans les marchés suivis.
  const annonces = [...new Map(params.annonces.map((a) => [a.id, a])).values()];
  const ids = annonces.map((a) => a.id);
  if (ids.length === 0) return bilan;

  // ── 1. Les fiches qui manquent ────────────────────────────────────────────
  const fiches = await atelier.fichesGardees(ids);
  const manquantes = annonces.filter((a) => aEcrire(fiches.get(a.id)));
  const permises = manquantes.slice(0, Math.max(0, Math.floor(params.budget)));
  bilan.enAttente = manquantes.length - permises.length;

  await parPaquets(permises, FICHES_A_LA_FOIS, async (a) => {
    let avis: { annonce: Annonce; corps: unknown } | null;
    try {
      avis = await atelier.lireLAvis(a.id);
    } catch {
      bilan.erreurs += 1;
      return;
    }
    if (!avis) return;
    const { corps } = avis;
    const echeance = avis.annonce.jourLimite;
    // Ce que le CODE a lu de l'avis reste vrai quoi qu'ait rendu le modèle : gardé avec des textes vides, il compte un
    // essai et nourrit quand même la carte de la liste.
    const garderSansTexte = async (): Promise<void> => {
      try {
        await atelier.garderLaFiche(a.id, { titre: "", enClair: "", pourQui: "", faits: faitsDuDossier(lireDossier(corps)) }, VERSION_DE_FICHE, echeance);
        bilan.refusees += 1;
      } catch {
        bilan.erreurs += 1;
      }
    };

    let fiche: FicheDeMarche;
    try {
      fiche = await atelier.ecrireLaFiche(avis);
    } catch (err) {
      // Un modèle saturé ne compte pas pour un essai : rien n'est gardé, l'avis sera redemandé.
      if (passager(err)) bilan.erreurs += 1;
      // La réponse a été refusée (illisible, une personne, un chiffre inventé).
      else await garderSansTexte();
      return;
    }
    try {
      await atelier.garderLaFiche(a.id, fiche, VERSION_DE_FICHE, echeance);
    } catch {
      // ⚠️  La base n'a pas voulu de CETTE fiche (son second verrou), ou elle ne répond pas. Dans le premier cas les
      //     faits seuls passent, et l'essai est compté — sans quoi la même fiche serait redemandée au modèle à chaque
      //     passe, pour toujours. Dans le second rien ne passe : c'est une erreur, et tout sera redemandé.
      await garderSansTexte();
      return;
    }
    fiches.set(a.id, { fiche, version: VERSION_DE_FICHE, essais: 1 });
    bilan.ecrites += 1;
  });

  // ── 2. « Votre métier ? » — sur les fiches, jamais sur les avis ───────────
  if (!metierConnu(metier)) return bilan;
  const empreinte = empreinteDuMetier(metier);
  let gardees: Map<string, AvisConnu>;
  try {
    gardees = await atelier.pertinencesGardees(ids);
  } catch {
    bilan.erreurs += 1;
    return bilan;
  }
  const marchesAJuger = annonces.filter((a) => utilisable(fiches.get(a.id)) && aJuger(gardees.get(a.id), empreinte));
  for (let i = 0; i < marchesAJuger.length; i += MARCHES_PAR_JUGEMENT) {
    const paquet = marchesAJuger.slice(i, i + MARCHES_PAR_JUGEMENT);
    let rendus: (Pertinence | null)[];
    try {
      rendus = await atelier.juger(
        metier,
        paquet.map((a) => {
          const f = fiches.get(a.id)!.fiche;
          return { titre: f.titre, enClair: f.enClair, pourQui: f.pourQui, motsCles: a.descripteurs.map((d) => d.libelle) };
        }),
      );
    } catch (err) {
      // Passager (modèle saturé) : ce paquet sera rejugé à la prochaine passe, sans compter ; les suivants sont tentés.
      if (passager(err)) {
        bilan.erreurs += 1;
        continue;
      }
      // La demande elle-même est refusée, et le serait à l'identique : le paquet entier compte un essai.
      rendus = [];
    }
    const avis = paquet.map((a, k) => ({ annonce: a.id, pertinence: rendus[k] ?? null }));
    try {
      // Les marchés restés sans avis sont gardés AUSSI, comme tels : c'est ce qui empêche de les redemander sans fin.
      await atelier.garderLesPertinences(empreinte, avis);
    } catch {
      bilan.erreurs += 1;
      continue;
    }
    const rendusPourDeBon = avis.filter((v) => v.pertinence).length;
    bilan.juges += rendusPourDeBon;
    bilan.sansAvis += avis.length - rendusPourDeBon;
  }
  return bilan;
}
