import { descripteursDuNaf, descripteursDuTexte } from "@/lib/marches/metiers";
import { departementBoamp, departementConnu, descripteurConnu, regionDuDepartement } from "@/lib/marches/referentiel";

/**
 * Le profil d'une entreprise pour les marchés publics : ses métiers, sa zone,
 * et les genres de marchés qu'elle regarde.
 *
 * C'est LUI qui trie. Il est soit déduit (`deduireProfil`), soit réglé par le
 * Dirigeant — et dès qu'il l'a réglé, plus rien n'est déduit à sa place.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

export const TYPES_DE_MARCHE = ["TRAVAUX", "SERVICES", "FOURNITURES"] as const;
export type TypeDeMarche = (typeof TYPES_DE_MARCHE)[number];

export const LIBELLES_DES_TYPES: Record<TypeDeMarche, string> = {
  TRAVAUX: "Travaux",
  SERVICES: "Services",
  FOURNITURES: "Fournitures",
};

export interface ProfilMarches {
  /** Codes de descripteurs du BOAMP : les métiers. */
  descripteurs: number[];
  /** Codes de départements, écrits comme dans les annonces. Vide = la France entière. */
  departements: string[];
  /** Vide = tous les genres. */
  types: TypeDeMarche[];
  /**
   * Le département de l'entreprise, s'il est connu. Il ne filtre rien : à
   * métier égal, il fait passer devant le marché d'à côté.
   */
  siege: string | null;
}

/** Au-delà, la requête envoyée au BOAMP devient démesurée — et ce n'est plus un tri. */
export const DESCRIPTEURS_MAX = 40;

export const PROFIL_VIDE: ProfilMarches = { descripteurs: [], departements: [], types: [], siege: null };

/**
 * Un profil venu d'ailleurs (le navigateur, la base) ramené à ce que le BOAMP
 * connaît : codes existants, sans doublon, dans un ordre stable.
 *
 * ⚠️  L'ordre stable n'est pas cosmétique : la requête, donc la clé du cache,
 *     en dépend. Deux Dirigeants qui cochent les mêmes métiers dans un ordre
 *     différent doivent partager la même réponse.
 */
export function normaliserProfil(brut: unknown): ProfilMarches {
  const o = (brut ?? {}) as Record<string, unknown>;
  const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

  const descripteurs = [...new Set(liste(o.descripteurs).map((v) => Number(v)).filter((n) => Number.isInteger(n) && descripteurConnu(n)))]
    .sort((a, b) => a - b)
    .slice(0, DESCRIPTEURS_MAX);

  const departements = [...new Set(liste(o.departements).map((v) => (typeof v === "string" || typeof v === "number" ? departementBoamp(String(v)) : null)).filter((d): d is string => d !== null))].sort(
    (a, b) => a.localeCompare(b, "fr", { numeric: true }),
  );

  const types = TYPES_DE_MARCHE.filter((t) => liste(o.types).includes(t));
  const siege = typeof o.siege === "string" || typeof o.siege === "number" ? departementBoamp(String(o.siege)) : null;

  return { descripteurs, departements, types: types.length === TYPES_DE_MARCHE.length ? [] : types, siege };
}

/** Un profil sans métier ne trie rien : l'écran demande alors le métier au lieu de tout montrer. */
export const profilExploitable = (p: ProfilMarches): boolean => p.descripteurs.length > 0;

export const profilsEgaux = (a: ProfilMarches, b: ProfilMarches): boolean =>
  JSON.stringify(normaliserProfil(a)) === JSON.stringify(normaliserProfil(b));

/** Ce qu'on sait d'une entreprise au moment de déduire. Tout est facultatif. */
export interface IndicesDEntreprise {
  /** Code d'activité lu au registre, d'après le SIREN. */
  naf?: string | null;
  /** Département du siège, tel que le registre l'écrit (« 14 », « 01 », « 2A »). */
  departement?: string | null;
  /** Nom de l'entreprise. */
  nom?: string | null;
  /** Secteur donné à l'inscription, s'il l'a été. */
  secteur?: string | null;
}

export interface ProfilDeduit {
  profil: ProfilMarches;
  /** D'où viennent les métiers : le code d'activité, les mots du nom, ou rien. */
  metiersDApres: "naf" | "nom" | null;
  /** Le département du siège, s'il est connu. */
  departementDuSiege: string | null;
}

/**
 * Le profil proposé à une entreprise qui n'a encore rien réglé.
 *
 * Les métiers : ceux du code d'activité ; à défaut, ceux que disent son nom et
 * son secteur. La zone : sa RÉGION — une entreprise de trois à trente salariés
 * répond autour de chez elle, pas à Marseille depuis Bayeux, et les voisins
 * d'un département se trompent plus facilement à la main qu'une région.
 *
 * Sans département connu, la zone reste vide (France entière) et l'écran le
 * dit : mieux vaut le demander que le deviner.
 */
export function deduireProfil(indices: IndicesDEntreprise): ProfilDeduit {
  const duNaf = descripteursDuNaf(indices.naf ?? "");
  const duTexte = descripteursDuTexte(`${indices.nom ?? ""} ${indices.secteur ?? ""}`);
  // Le nom complète le code : « Menuiserie et charpente Dupont », code de menuisier, fait aussi de la charpente.
  const descripteurs = duNaf.length > 0 ? [...duNaf, ...duTexte] : duTexte;

  const siege = indices.departement ? departementBoamp(indices.departement) : null;
  const region = siege ? regionDuDepartement(siege) : null;
  const departements = region ? region.departements.map((d) => d.code) : siege ? [siege] : [];

  return {
    profil: normaliserProfil({ descripteurs, departements, types: [], siege }),
    metiersDApres: duNaf.length > 0 ? "naf" : duTexte.length > 0 ? "nom" : null,
    departementDuSiege: siege && departementConnu(siege) ? siege : null,
  };
}
