import "server-only";

/**
 * Ce que NØDE OS sait demander au stockage d'une personne (Google Drive,
 * OneDrive) pour que son assistant y lise — et rien de plus.
 *
 * ── Cinq gestes, tous de lecture ────────────────────────────────────────────
 *
 * Lister les sous-dossiers (pour l'écran où l'on coche), lister le contenu
 * d'un dossier, relire un élément et son parent, chercher sous un dossier,
 * télécharger un fichier. Il n'y a ICI aucun geste d'écriture : ni créer, ni
 * renommer, ni déplacer, ni supprimer. Ce n'est pas seulement que
 * l'autorisation demandée ne le permet pas — c'est qu'aucune fonction de ce
 * contrat ne saurait le faire, et un test le relit (`tests/dossiers.test.mts`).
 *
 * ── Ce contrat ne connaît pas les dossiers cochés ───────────────────────────
 *
 * ⚠️  Un explorateur va où on lui dit d'aller. Ce qui le retient dans les
 *     dossiers que la personne a ouverts est AU-DESSUS de lui
 *     (`lib/dossiers/enclos.ts`, `lib/dossiers/service.ts`) : aucune route,
 *     aucun outil ne l'appelle sans passer par là, sauf l'écran où la personne
 *     parcourt son propre stockage pour choisir quoi cocher.
 */

export interface Element {
  /** Son identifiant chez le fournisseur. */
  id: string;
  nom: string;
  genre: "dossier" | "fichier";
  /** Le type du fichier tel que le fournisseur le dit (un type MIME), ou `null`. */
  type: string | null;
  /** En octets, quand le fournisseur le dit. */
  taille: number | null;
  modifieLe: string | null;
  /** Le dossier qui le contient. `null` : c'est la racine du stockage, ou le fournisseur ne l'a pas dit. */
  parent: string | null;
}

export interface Liste {
  elements: Element[];
  /** Il y en avait davantage : la liste est coupée, et il faut le dire. */
  tronque: boolean;
}

export interface FichierTelecharge {
  octets: Uint8Array;
  /**
   * Le nom sous lequel le lire. Pas toujours celui de l'élément : un document
   * Google n'a pas d'octets à lui, il est EXPORTÉ — en texte, en classeur — et
   * c'est l'extension de l'export qui dit comment le lire.
   */
  nom: string;
  type: string | null;
}

export interface Explorateur {
  /** Les sous-dossiers directs de `parent` — ou de la racine du stockage. */
  sousDossiers(parent: string | null, max: number): Promise<Liste>;
  /** Le contenu direct d'un dossier : ses fichiers et ses sous-dossiers. */
  contenu(dossier: string, max: number): Promise<Liste>;
  /** Un élément par son identifiant — ou `null` s'il n'existe pas, plus, ou est à la corbeille. */
  element(id: string): Promise<Element | null>;
  /** Ce qui correspond à `mots` SOUS ces dossiers. `partiel` : tous n'ont pas pu être explorés. */
  chercher(racines: readonly string[], mots: string, max: number): Promise<Liste & { partiel: boolean }>;
  /** Les octets d'un fichier, dans la limite donnée. Lève `FichierTropGros` au-delà. */
  telecharger(element: Element, octetsMax: number): Promise<FichierTelecharge>;
}

/** Le fichier dépasse ce que nous acceptons de télécharger. */
export class FichierTropGros extends Error {
  constructor() {
    super("Fichier trop volumineux.");
    this.name = "FichierTropGros";
  }
}

/** Le fichier existe, mais il n'a pas de contenu que nous sachions demander (un raccourci, un formulaire, un carnet de notes). */
export class SansContenu extends Error {
  constructor() {
    super("Cet élément n'a pas de contenu à lire.");
    this.name = "SansContenu";
  }
}

export const NOM_MAX = 200;

/**
 * Le nom d'un élément, tel qu'on peut le montrer : sans caractère de contrôle,
 * sur une ligne, borné.
 *
 * ⚠️  Un nom de fichier est écrit par n'importe qui — celui qui a envoyé la
 *     pièce jointe que la personne a rangée là. Il part dans la réponse d'un
 *     outil : rien de ce qui pourrait y passer pour une mise en page.
 */
export function nomPropre(valeur: unknown): string {
  const brut = typeof valeur === "string" ? valeur : "";
  const nom = brut
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NOM_MAX);
  return nom || "(sans nom)";
}

/**
 * Un identifiant de fournisseur plausible : des lettres, des chiffres, et les
 * quelques signes que Google et Microsoft y mettent.
 *
 * ⚠️  Tout identifiant qui arrive d'un navigateur ou d'un modèle passe par
 *     ici AVANT d'entrer dans une adresse ou dans une recherche : il n'y entre
 *     donc ni barre oblique, ni apostrophe, ni espace.
 */
export function identifiantPlausible(valeur: unknown): valeur is string {
  return typeof valeur === "string" && /^[A-Za-z0-9!_.\-]{1,200}$/.test(valeur);
}

// ── Le transport des OCTETS ─────────────────────────────────────────────────

export interface ReponseBinaire {
  statut: number;
  /** Les octets reçus — `null` hors d'un succès, ou quand la limite est dépassée. */
  octets: Uint8Array | null;
  type: string | null;
  /** L'en-tête `Location` d'une redirection. JAMAIS suivie ici : c'est à l'appelant de dire où il accepte d'aller. */
  suite: string | null;
  /** Le corps dépasse `octetsMax` : la lecture a été interrompue. */
  depasse: boolean;
  /** Le corps d'un refus, décodé quand c'est du JSON. */
  corps: unknown;
}

/** Le transport des téléchargements — injecté dans les tests, qui ne touchent jamais au réseau. */
export type TransportBinaire = (o: { adresse: string; enTetes: Record<string, string>; octetsMax: number }) => Promise<ReponseBinaire>;

const RIEN: Omit<ReponseBinaire, "statut"> = { octets: null, type: null, suite: null, depasse: false, corps: null };

/** Lit le corps jusqu'à `max` octets. `null` : il en restait. */
async function lireBorne(reponse: Response, max: number): Promise<Uint8Array | null> {
  const lecteur = reponse.body?.getReader();
  if (!lecteur) return new Uint8Array(0);
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      // On n'ira pas plus loin : inutile de faire venir le reste.
      await lecteur.cancel().catch(() => undefined);
      return null;
    }
    morceaux.push(value);
  }
  return Buffer.concat(morceaux.map((m) => Buffer.from(m.buffer, m.byteOffset, m.byteLength)));
}

export const transportBinaireReel: TransportBinaire = async ({ adresse, enTetes, octetsMax }) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: "GET",
      headers: enTetes,
      cache: "no-store",
      // Jamais de redirection suivie d'office : le jeton partirait avec.
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return { statut: 0, ...RIEN };
  }
  const type = reponse.headers.get("content-type");
  const suite = reponse.headers.get("location");
  try {
    if (reponse.status < 200 || reponse.status >= 300) {
      // Le corps d'un refus est court, et c'est du JSON chez l'un comme chez l'autre.
      const brut = await lireBorne(reponse, 64_000);
      let corps: unknown = null;
      try {
        corps = brut ? JSON.parse(Buffer.from(brut).toString("utf8")) : null;
      } catch {
        corps = null;
      }
      return { statut: reponse.status, octets: null, type, suite, depasse: false, corps };
    }
    // Quand la taille est annoncée, on ne fait même pas venir le premier octet.
    const annonce = Number(reponse.headers.get("content-length"));
    if (Number.isFinite(annonce) && annonce > octetsMax) {
      await reponse.body?.cancel().catch(() => undefined);
      return { statut: reponse.status, octets: null, type, suite, depasse: true, corps: null };
    }
    const octets = await lireBorne(reponse, octetsMax);
    return { statut: reponse.status, octets, type, suite, depasse: octets === null, corps: null };
  } catch {
    // Coupé en cours de route : une panne, pas un refus.
    return { statut: 0, ...RIEN };
  }
};
