import type { ChampErp, CreationRapideErp, RessourceErp } from "@/config/erp";
import { metierDe, type MetierId, type MotsDEcran } from "@/config/metiers";

/**
 * Un écran de l'ERP, dans les mots du métier.
 *
 * Un cabinet de conseil ne vend pas des « articles » : il facture des
 * prestations. Le métier (`config/metiers.ts`) donne les mots de quelques
 * écrans ; ce module les pose sur la ressource du registre — son nom, son
 * accueil, les champs qui nomment l'ancien mot, et la colonne « Article » des
 * lignes d'un devis ou d'une facture.
 *
 * Il pose aussi les VALEURS DE DÉPART du métier (`Metier.departs`) : un
 * atelier crée des articles stockés. Sur le champ du formulaire, et sur
 * l'article créé à la volée depuis une ligne de devis ou de nomenclature.
 *
 * ⚠️  Les mots et les valeurs de départ, rien d'autre. Ni un champ, ni une
 *     colonne, ni une règle ne change ; et une valeur de départ reste une case
 *     à l'écran, que la personne coche ou décoche.
 *
 * ⚠️  Une même référence est rendue pour une même ressource et un même
 *     métier : les écrans relisent leurs données quand la ressource CHANGE, et
 *     une copie neuve à chaque rendu les ferait relire sans fin
 *     (`lib/erp/champs-maison.ts`).
 *
 * PUR.
 */

const dejaFaites = new WeakMap<RessourceErp, Map<MetierId, RessourceErp>>();

/** L'écran dont les lignes de document désignent les éléments : l'article. */
const ECRAN_DES_LIGNES = "articles";
const DOCTYPE_DES_LIGNES = "Item";
const MOT_DES_LIGNES = "Article";

function avecLesMots(champ: ChampErp, mots: MotsDEcran): ChampErp {
  const propres = mots.champs?.[champ.nom];
  return propres ? { ...champ, ...propres } : champ;
}

/**
 * Le nom d'un pôle du menu pour ce métier ; celui de l'ERP quand le métier
 * n'en dit rien.
 *
 * `affiches` : les écrans de ce pôle que le menu montre, par leur adresse.
 *
 * ⚠️  Le nom du métier ne vaut que pour CE QUE le métier prévoit. Un cabinet
 *     qui a rajouté ses entrepôts ne les lit pas sous « Catalogue » : dès
 *     qu'un écran hors métier est affiché dans le pôle, celui-ci reprend son
 *     nom d'ERP.
 */
export function libelleDuPole(pole: string, libelleDeLErp: string, metier: MetierId | null | undefined, affiches: readonly string[]): string {
  if (!metier) return libelleDeLErp;
  const fiche = metierDe(metier);
  const propre = fiche.poles && Object.hasOwn(fiche.poles, pole) ? fiche.poles[pole] : null;
  if (!propre) return libelleDeLErp;
  const prevus = new Set(fiche.ecrans ?? []);
  return affiches.every((slug) => prevus.has(slug)) ? propre : libelleDeLErp;
}

/** Un champ, avec la valeur de départ que le métier lui donne. */
function avecSonDepart(champ: ChampErp, departs: Readonly<Record<string, string | number>> | undefined): ChampErp {
  return departs && Object.hasOwn(departs, champ.nom) ? { ...champ, defaut: departs[champ.nom] } : champ;
}

/**
 * La création à la volée d'un article (depuis une ligne de devis, de
 * nomenclature), avec les valeurs de départ du métier : elles passent APRÈS
 * celles de l'ERP, qui crée une prestation.
 */
function avecLesDeparts<T extends { lien?: string; creationRapide?: CreationRapideErp }>(
  porteur: T,
  departs: Readonly<Record<string, string | number>> | undefined,
): T {
  const rapide = porteur.creationRapide;
  if (!departs || !rapide || porteur.lien !== DOCTYPE_DES_LIGNES) return porteur;
  return {
    ...porteur,
    creationRapide: {
      ...rapide,
      construire: (texte: string) => ({ ...(rapide.construire ? rapide.construire(texte) : { [rapide.champNom]: texte }), ...departs }),
    },
  };
}

export function ressourcePourLeMetier(ressource: RessourceErp, metier: MetierId | null | undefined): RessourceErp {
  return sansChampsHorsMetier(motsEtDeparts(ressource, metier), metier);
}

const filtrees = new Map<RessourceErp, Map<MetierId, RessourceErp>>();

/**
 * Retire les champs réservés à d'autres métiers (`ChampErp.pourMetiers`).
 *
 * ⚠️  Gardé en mémoire comme le reste : un écran compare la ressource rendue
 *     d'un rendu à l'autre, et un nouvel objet à chaque fois relancerait ses
 *     effets.
 */
function sansChampsHorsMetier(ressource: RessourceErp, metier: MetierId | null | undefined): RessourceErp {
  if (!metier || ressource.base !== "erp") return ressource;
  const hors = (c: { pourMetiers?: readonly string[] }) => Boolean(c.pourMetiers && !c.pourMetiers.includes(metier));
  if (!ressource.champs.some(hors) && !ressource.champsOptionnels?.some(hors) && !ressource.lignes?.colonnes.some(hors)) {
    return ressource;
  }
  const connues = filtrees.get(ressource) ?? new Map<MetierId, RessourceErp>();
  const deja = connues.get(metier);
  if (deja) return deja;
  const rendue = {
    ...ressource,
    champs: ressource.champs.filter((c) => !hors(c)),
    champsOptionnels: ressource.champsOptionnels?.filter((c) => !hors(c)),
    ...(ressource.lignes ? { lignes: { ...ressource.lignes, colonnes: ressource.lignes.colonnes.filter((c) => !hors(c)) } } : {}),
  };
  connues.set(metier, rendue);
  filtrees.set(ressource, connues);
  return rendue;
}

function motsEtDeparts(ressource: RessourceErp, metier: MetierId | null | undefined): RessourceErp {
  if (!metier || ressource.base !== "erp") return ressource;
  const fiche = metierDe(metier);
  const mots = fiche.mots ?? {};
  const departs = fiche.departs ?? {};
  if (!fiche.mots && !fiche.departs) return ressource;

  const connues = dejaFaites.get(ressource) ?? new Map<MetierId, RessourceErp>();
  const dejaFaite = connues.get(metier);
  if (dejaFaite) return dejaFaite;

  let rendue = ressource;

  const propres = mots[ressource.slug];
  if (propres) {
    rendue = {
      ...rendue,
      libelle: propres.libelle,
      libelleSingulier: propres.libelleSingulier,
      nouveauLibelle: propres.nouveauLibelle,
      description: propres.description,
      vide: propres.vide,
      champs: rendue.champs.map((c) => avecLesMots(c, propres)),
      champsOptionnels: rendue.champsOptionnels?.map((c) => avecLesMots(c, propres)),
    };
  }

  // Les valeurs de départ de CET écran — l'article stocké d'un atelier.
  const siens = departs[ressource.slug];
  if (siens) {
    rendue = {
      ...rendue,
      champs: rendue.champs.map((c) => avecSonDepart(c, siens)),
      champsOptionnels: rendue.champsOptionnels?.map((c) => avecSonDepart(c, siens)),
    };
  }

  // Un article créé à la volée — depuis un champ ou une ligne de n'importe
  // quel écran — naît avec les valeurs de départ des articles.
  const pourLesArticles = departs[ECRAN_DES_LIGNES];
  if (pourLesArticles) {
    const champs = rendue.champs.map((c) => avecLesDeparts(c, pourLesArticles));
    const optionnels = rendue.champsOptionnels?.map((c) => avecLesDeparts(c, pourLesArticles));
    const colonnes = rendue.lignes?.colonnes.map((c) => avecLesDeparts(c, pourLesArticles));
    const change =
      champs.some((c, i) => c !== rendue.champs[i]) ||
      Boolean(optionnels?.some((c, i) => c !== rendue.champsOptionnels![i])) ||
      Boolean(colonnes?.some((c, i) => c !== rendue.lignes!.colonnes[i]));
    if (change) {
      rendue = {
        ...rendue,
        champs,
        champsOptionnels: optionnels,
        ...(rendue.lignes && colonnes ? { lignes: { ...rendue.lignes, colonnes } } : {}),
      };
    }
  }

  // La colonne qui désigne l'article dans les lignes d'un devis, d'une
  // commande, d'une facture : elle prend le mot du métier.
  const motDesLignes = mots[ECRAN_DES_LIGNES]?.dansUneLigne;
  const lignes = rendue.lignes;
  if (motDesLignes && lignes?.colonnes.some((c) => c.lien === DOCTYPE_DES_LIGNES && c.libelle === MOT_DES_LIGNES)) {
    rendue = {
      ...rendue,
      lignes: {
        ...lignes,
        colonnes: lignes.colonnes.map((c) => (c.lien === DOCTYPE_DES_LIGNES && c.libelle === MOT_DES_LIGNES ? { ...c, libelle: motDesLignes } : c)),
      },
    };
  }

  connues.set(metier, rendue);
  dejaFaites.set(ressource, connues);
  return rendue;
}
