import type { EvenementId } from "@/config/connecteurs";
import { CHAMPS, type Fiche } from "@/lib/connecteurs/messages";

/**
 * Repérer ce qui vient de se passer chez Frappe.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI ON RELÈVE, AU LIEU D'ÊTRE PRÉVENU
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Frappe sait prévenir (son doctype « Webhook »). On ne s'en sert pas, pour
 * trois raisons mesurées :
 *
 *   • il écrirait vers l'extérieur depuis le conteneur de Frappe, sans aucun
 *     contrôle de l'adresse jointe, et l'adresse du client resterait en clair
 *     dans sa base ;
 *   • il enverrait un message par fiche : une reprise de trois cents pistes
 *     ferait trois cents messages dans un salon, et occuperait la file de
 *     tâches que tous les clients se partagent ;
 *   • l'état vivrait en deux endroits — des documents chez Frappe, que le
 *     Dirigeant peut modifier depuis le Desk, et nos réglages ici.
 *
 * La relève tient en une requête par événement suivi, toutes les deux minutes,
 * pour les seules entreprises qui ont un canal en service.
 *
 * ── Les trois façons de dater un événement ──────────────────────────────────
 *
 * ⚠️  « Modifié depuis la dernière fois » ne suffit JAMAIS seul : une facture
 *     validée en mars et retouchée en octobre serait annoncée en octobre.
 *     Chaque événement s'ancre donc sur ce qui ne bouge plus :
 *
 *   • une CRÉATION (piste, affaire) : la date de création, immuable ;
 *   • un PASSAGE D'ÉTAT (affaire gagnée) : la ligne que le CRM écrit dans son
 *     journal des statuts à l'instant du passage ;
 *   • une VALIDATION (commande, facture, paiement) : Frappe n'en garde pas la
 *     date. On prend ce qui est validé ET modifié depuis le curseur, parmi ce
 *     qui a été créé depuis le début de la surveillance — et la mémoire des
 *     occurrences (`connecteurs_occurrences`) empêche de l'annoncer deux fois.
 *
 * ── Aucune horloge n'entre dans une comparaison ─────────────────────────────
 *
 * ⚠️  Un curseur est TOUJOURS une valeur que Frappe a rendue, dans la colonne
 *     même où on la lui redemande ensuite. Jamais « l'heure qu'il est ».
 *
 *     Ce n'est pas de la prudence, c'est une mesure (bac à sable, 06/10/2026) :
 *     sur le même site, à la même seconde, `creation` valait 09:29 et la ligne
 *     du journal des statuts 07:29. Frappe date ses documents à l'heure du site
 *     (Paris) ; le CRM date son journal avec l'horloge du conteneur (temps
 *     universel). Un curseur posé à « maintenant, heure de Paris » avait donc
 *     deux heures d'avance sur le journal : une affaire gagnée n'aurait JAMAIS
 *     été annoncée — et rien ne l'aurait signalé, la relève répondant
 *     simplement « rien de neuf » à chaque passe.
 *
 *     La surveillance s'amorce donc sur la dernière valeur PRÉSENTE dans la
 *     colonne (`amorcer`), et tout ce qui se trouve déjà à cette borne est
 *     inscrit comme connu, pour ne pas être annoncé à la passe suivante.
 */

/** La lecture d'un doctype, telle que la fait `listDocsOnTarget` — injectée pour être testée sans Frappe. */
export type Lire = <T>(
  doctype: string,
  params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string; offset?: number; parent?: string },
) => Promise<T[]>;

export interface Reperage {
  /** Ce qui rend l'occurrence unique. */
  occurrence: string;
  /** La fiche à relire pour composer le message. */
  document: string;
}

export interface Detection {
  reperages: Reperage[];
  /** Le curseur à conserver pour la prochaine relève. */
  curseur: string;
  /** Vrai s'il reste probablement des occurrences à lire tout de suite. */
  encore: boolean;
}

export interface EtatReleve {
  curseur: string;
  /** Début de la surveillance : rien de ce qui a été créé avant n'est annoncé. */
  actifDepuis: string;
}

/** Le doctype dont on relit les fiches, par événement. */
export const DOCTYPES: Record<EvenementId, string> = {
  piste_creee: "CRM Lead",
  affaire_creee: "CRM Deal",
  affaire_gagnee: "CRM Deal",
  commande_validee: "Sales Order",
  facture_emise: "Sales Invoice",
  paiement_recu: "Payment Entry",
};

/** Ce qui s'ajoute au filtre d'une validation. */
const VALIDATIONS: Partial<Record<EvenementId, unknown[][]>> = {
  commande_validee: [],
  // Un avoir est une facture de vente « en retour » : il n'annonce pas une vente.
  facture_emise: [["is_return", "=", 0]],
  // « Receive » : ce qui entre. Un règlement fournisseur n'est pas une recette.
  paiement_recu: [["payment_type", "=", "Receive"]],
};

/** Taille d'un lot. Une reprise de données en produit plusieurs ; la relève en enchaîne quelques-uns. */
export const LOT = 100;
/** Lots lus à la suite quand ils portent tous le même instant. Au-delà, c'est une anomalie, et elle est dite. */
const PAGES_MAX = 50;

/**
 * Lit ce qui est survenu depuis le curseur, dans un ordre qui ne varie pas.
 *
 * ── Le filtre est « supérieur OU ÉGAL », et c'est voulu ─────────────────────
 *
 * La dernière fiche lue revient à la relève suivante, et la mémoire des
 * occurrences l'écarte. Un « strictement supérieur » perdrait la fiche créée
 * dans la même microseconde que la dernière.
 *
 * ── Ce que ce choix exige en retour ─────────────────────────────────────────
 *
 * ⚠️  Si PLUS d'un lot de fiches portent exactement l'instant du curseur — un
 *     import en masse, une mise à jour groupée — la même première page
 *     reviendrait à chaque relève, le curseur n'avancerait jamais, et plus
 *     AUCUN événement de ce type ne serait annoncé, pour toujours et sans un
 *     mot. On lit donc les pages suivantes tant qu'elles portent encore
 *     l'instant du curseur : la relève en sort toujours.
 *
 *     D'où aussi le second critère de tri (`name`) : sans lui, l'ordre de fiches
 *     au même instant change d'une requête à l'autre, et paginer en sauterait.
 */
async function depuis<T extends Record<string, unknown>>(
  lire: Lire,
  doctype: string,
  ancre: string,
  etat: EtatReleve,
  requete: { fields: string[]; filters: unknown[][]; parent?: string },
): Promise<{ lignes: T[]; curseur: string; encore: boolean }> {
  const lignes: T[] = [];
  let pleine = false;
  for (let page = 0; page < PAGES_MAX; page++) {
    const morceau = await lire<T>(doctype, { ...requete, orderBy: `${ancre} asc, name asc`, limit: LOT, offset: page * LOT });
    lignes.push(...morceau);
    pleine = morceau.length >= LOT;
    // Lot incomplet : tout est lu. Lot plein qui a dépassé l'instant du curseur :
    // le curseur avancera, la suite se lira de là.
    if (!pleine || String(morceau.at(-1)?.[ancre]) !== etat.curseur) break;
    if (page === PAGES_MAX - 1) {
      console.error(`[connecteurs] ${doctype} : plus de ${PAGES_MAX * LOT} fiches portent l'instant ${etat.curseur} — la relève de cet événement n'avance plus.`);
    }
  }
  const dernier = lignes.at(-1)?.[ancre];
  const curseur = typeof dernier === "string" && dernier ? dernier : etat.curseur;
  return { lignes, curseur, encore: pleine && curseur !== etat.curseur };
}

/** Repère les occurrences d'un événement survenues depuis le curseur. */
export async function detecter(evenement: EvenementId, lire: Lire, etat: EtatReleve): Promise<Detection> {
  if (evenement === "piste_creee" || evenement === "affaire_creee") {
    const { lignes, curseur, encore } = await depuis<{ name: string; creation: string }>(lire, DOCTYPES[evenement], "creation", etat, {
      fields: ["name", "creation"],
      filters: [["creation", ">=", etat.curseur]],
    });
    return { reperages: lignes.map((l) => ({ occurrence: l.name, document: l.name })), curseur, encore };
  }

  if (evenement === "affaire_gagnee") {
    // Les états « gagnés » de CET espace : ce sont des fiches que le client peut
    // renommer ou multiplier. « Won » en dur manquerait « Signé » ou « Gagnée ».
    const gagnes = (
      await lire<{ name: string }>("CRM Deal Status", { fields: ["name"], filters: [["type", "=", "Won"]], limit: 50 })
    ).map((s) => s.name);
    if (gagnes.length === 0) return { reperages: [], curseur: etat.curseur, encore: false };

    const { lignes, curseur, encore } = await depuis<{ parent: string; to_date: string }>(lire, "CRM Status Change Log", "to_date", etat, {
      fields: ["parent", "to_date"],
      filters: [
        ["parenttype", "=", "CRM Deal"],
        ["to", "in", gagnes],
        ["to_date", ">=", etat.curseur],
      ],
      // Une table enfant ne se lit qu'à travers son parent.
      parent: "CRM Deal",
    });
    return {
      // ⚠️  L'occurrence est « l'affaire, à cet instant » — pas le nom de la
      //     ligne du journal. Frappe recrée les lignes d'une table quand le
      //     parent est réenregistré sans elles : leur nom change, l'instant du
      //     passage non. Et une affaire rouverte puis regagnée est bien une
      //     seconde occurrence.
      reperages: lignes.map((l) => ({ occurrence: `${l.parent}@${l.to_date}`, document: l.parent })),
      curseur,
      encore,
    };
  }

  const { lignes, curseur, encore } = await depuis<{ name: string; modified: string }>(lire, DOCTYPES[evenement], "modified", etat, {
    fields: ["name", "modified"],
    filters: [
      ["docstatus", "=", 1],
      ["modified", ">=", etat.curseur],
      ["creation", ">=", etat.actifDepuis],
      ...(VALIDATIONS[evenement] ?? []),
    ],
  });
  return { reperages: lignes.map((l) => ({ occurrence: l.name, document: l.name })), curseur, encore };
}

/** En dessous de toute date réelle : le curseur d'un espace où rien n'existe encore. */
export const PLANCHER = "2000-01-01 00:00:00";

export interface Amorce {
  etat: EtatReleve;
  /** Ce qui existe déjà à la borne : à inscrire comme connu, sans rien envoyer. */
  connues: Reperage[];
}

/** La plus grande valeur d'une colonne de date, telle que Frappe l'écrit — ou le plancher. */
async function derniere(lire: Lire, doctype: string, champ: string, filtres: unknown[][] = [], parent?: string): Promise<string> {
  const [ligne] = await lire<Record<string, string | null>>(doctype, {
    fields: [champ],
    // Le filtre écarte les valeurs vides, que le tri décroissant ne place pas
    // au même endroit d'une base à l'autre.
    filters: [[champ, ">=", PLANCHER], ...filtres],
    orderBy: `${champ} desc`,
    limit: 1,
    ...(parent ? { parent } : {}),
  });
  return ligne?.[champ] ?? PLANCHER;
}

/**
 * Le point de départ de la surveillance d'un événement.
 *
 * Appelé quand un événement commence à être suivi, et quand la relève reprend
 * après plus d'un jour d'arrêt : dans les deux cas, on part de l'état présent
 * de Frappe, et rien de ce qui existe déjà n'est annoncé.
 */
export async function amorcer(evenement: EvenementId, lire: Lire): Promise<Amorce> {
  if (evenement === "piste_creee" || evenement === "affaire_creee") {
    const curseur = await derniere(lire, DOCTYPES[evenement], "creation");
    const etat = { curseur, actifDepuis: curseur };
    return { etat, connues: (await detecter(evenement, lire, etat)).reperages };
  }

  if (evenement === "affaire_gagnee") {
    // Le dernier passage d'état connu, QUEL QU'IL SOIT — pas seulement le dernier
    // gain : la borne est celle de la colonne, pas celle de l'événement.
    const curseur = await derniere(lire, "CRM Status Change Log", "to_date", [["parenttype", "=", "CRM Deal"]], "CRM Deal");
    const etat = { curseur, actifDepuis: curseur };
    return { etat, connues: (await detecter(evenement, lire, etat)).reperages };
  }

  const doctype = DOCTYPES[evenement];
  const [curseur, actifDepuis] = await Promise.all([
    derniere(lire, doctype, "modified", [["docstatus", "=", 1]]),
    derniere(lire, doctype, "creation"),
  ]);
  // ⚠️  La fiche la plus récente passe le filtre « créée depuis le début de la
  //     surveillance » — elle en EST la borne. Si elle est déjà validée (ou
  //     annulée), une simple retouche l'annoncerait : on l'inscrit comme connue.
  //     Encore en brouillon, elle ne l'est pas : sa validation, plus tard, sera
  //     bien un événement.
  const aLaBorne = await lire<{ name: string; docstatus: number }>(doctype, {
    fields: ["name", "docstatus"],
    filters: [["creation", ">=", actifDepuis]],
    limit: LOT,
  });
  return {
    etat: { curseur, actifDepuis },
    connues: aLaBorne.filter((l) => Number(l.docstatus) !== 0).map((l) => ({ occurrence: l.name, document: l.name })),
  };
}

/** Relit les fiches à annoncer. Une fiche supprimée entre-temps est simplement absente du résultat. */
export async function lireFiches(evenement: EvenementId, lire: Lire, noms: readonly string[]): Promise<Fiche[]> {
  if (noms.length === 0) return [];
  return lire<Fiche>(DOCTYPES[evenement], {
    fields: [...CHAMPS[evenement]],
    filters: [["name", "in", [...noms]]],
    limit: noms.length,
  });
}
