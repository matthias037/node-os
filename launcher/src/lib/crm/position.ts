/**
 * D'une adresse à un point sur la carte — la part qui se calcule sans réseau.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE LE SERVICE DE L'IGN REND, ET CE QU'ON EN CROIT (relevé le 12/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * `https://data.geopf.fr/geocodage/search?q=…&limit=1` rend TOUJOURS quelque
 * chose de plausible. Interrogé sur « Place de la Liberté 14400 Bayeux » — une
 * place qui n'existe pas — il a rendu « Rue de la Poterie », avec une note de
 * 0,53. Poser ce point sur la carte serait inventer une adresse.
 *
 * D'où deux précisions, et la carte dit laquelle :
 *
 *   • « adresse » — la réponse est notée au moins `NOTE_MINIMALE`, et son code
 *     postal est celui de la fiche quand la fiche en porte un ;
 *   • « commune » — sinon, on demande la commune seule (`type=municipality`) :
 *     le point est au centre de la ville, et l'écran le dit.
 *
 * Rien de sûr : la piste n'est pas sur la carte, et l'écran la compte parmi
 * celles qu'il n'a pas pu situer. Jamais un point au hasard.
 */

/** En dessous, la réponse est une ressemblance, pas l'adresse demandée. */
export const NOTE_MINIMALE = 0.7;
/** Pour une commune : le service la note haut dès que le nom est bon. */
export const NOTE_MINIMALE_COMMUNE = 0.6;

export interface AdresseDePiste {
  adresse?: unknown;
  codePostal?: unknown;
  ville?: unknown;
}

const propre = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");

/** Un code postal français : cinq chiffres. Tout le reste est du texte libre. */
export function codePostalDe(v: unknown): string | null {
  const texte = propre(v).replace(/\s/g, "");
  return /^\d{5}$/.test(texte) ? texte : null;
}

/** « 12 rue des Bouchers 14400 Bayeux » — ce qu'on envoie, et ce qu'on compare. */
export function adresseEnTexte(a: AdresseDePiste): string {
  return [propre(a.adresse), [propre(a.codePostal), propre(a.ville)].filter(Boolean).join(" ")].filter(Boolean).join(" ");
}

/** La commune seule : « 14400 Bayeux ». Vide si la fiche n'a ni code postal ni ville. */
export function communeEnTexte(a: AdresseDePiste): string {
  return [propre(a.codePostal), propre(a.ville)].filter(Boolean).join(" ");
}

export type Precision = "adresse" | "commune";

/**
 * L'adresse telle qu'on la reconnaît d'une fois sur l'autre : en minuscules,
 * sans espaces doubles. « 19 rue laitière 14400 bayeux ».
 *
 * C'est la clé de ce qu'on garde : la position se déduit de l'adresse, donc
 * une adresse corrigée est une AUTRE adresse, et sa position se recalcule
 * d'elle-même. La casse ne compte pas — passer de « bayeux » à « Bayeux » ne
 * renvoie rien au service.
 */
export function cleDAdresse(a: AdresseDePiste): string {
  return adresseEnTexte(a).toLowerCase();
}

/**
 * Le NOM de la commune, tel qu'on le demande au service : la ville seule, ou
 * le code postal à défaut.
 *
 * ⚠️  PAS « 14740 Thue et Mue ». Relevé le 12/10/2026 sur les pistes du
 *     propriétaire : une commune nouvelle porte plusieurs codes postaux, et le
 *     service n'en connaît qu'un comme principal — demander « 14740 Thue et
 *     Mue » la note 0,59, « Thue et Mue » 0,94. Le code postal sert de FILTRE
 *     (`postcode=`), pas de mot de la question.
 */
export function nomDeCommune(a: AdresseDePiste): string {
  return propre(a.ville) || propre(a.codePostal);
}

/**
 * La rue, à partir de son numéro, quand un lieu-dit ou une zone le précède.
 * « Zone Artisanale de la Colombe 46 Rue de la Hervière » → « 46 Rue de la
 * Hervière ». `null` quand il n'y a rien à retirer.
 *
 * Relevé le même jour : la première forme est notée 0,49 par le service — donc
 * refusée —, la seconde 0,95, pour la même adresse. Les fiches du registre des
 * entreprises commencent souvent par le nom de la zone.
 */
export function depuisLeNumero(adresse: unknown): string | null {
  const texte = propre(adresse);
  // Un numéro de un à quatre chiffres, éventuellement « bis » ou « B », suivi
  // d'un mot — et précédé d'autre chose, sinon l'adresse commence déjà par lui.
  const m = /\s(\d{1,4}(?:\s?(?:bis|ter|quater|[a-d]))?\s+[^\d\s].*)$/i.exec(texte);
  return m ? m[1].trim() : null;
}

/** Peut-on seulement la chercher ? Il faut au moins une ville ou un code postal. */
export function situable(a: AdresseDePiste): boolean {
  return communeEnTexte(a) !== "";
}

export interface ReponseDuService {
  lat: number;
  lon: number;
  note: number;
  /** `housenumber`, `street`, `locality`, `municipality`. */
  type: string;
  codePostal: string | null;
  libelle: string;
}

/**
 * Lit la première réponse du service, ou `null` si elle n'est pas lisible.
 *
 * Le format est du GeoJSON : `features[0].geometry.coordinates` vaut
 * `[longitude, latitude]` — dans CET ordre, l'inverse de l'usage courant.
 */
export function lireReponse(corps: unknown): ReponseDuService | null {
  const c = corps as { features?: unknown } | null;
  const premiere = Array.isArray(c?.features) ? (c.features[0] as { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> } | undefined) : undefined;
  const coordonnees = premiere?.geometry?.coordinates;
  if (!Array.isArray(coordonnees) || coordonnees.length < 2) return null;
  const [lon, lat] = coordonnees as unknown[];
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const p = premiere?.properties ?? {};
  const note = typeof p.score === "number" && Number.isFinite(p.score) ? p.score : 0;
  return {
    lat,
    lon,
    note,
    type: typeof p.type === "string" ? p.type : "",
    codePostal: typeof p.postcode === "string" ? p.postcode : null,
    libelle: typeof p.label === "string" ? p.label : "",
  };
}

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Plusieurs communes portent-elles ce nom ?
 *
 * Interrogé sur « Saint-Martin » sans code postal, le service a rendu la
 * collectivité des Antilles — une des deux cents communes de ce nom. Sans code
 * postal pour départager, un homonyme n'est pas une position : c'est un tirage.
 * On demande donc trois réponses, et deux du même nom suffisent à renoncer.
 */
export function communeAmbigue(corps: unknown): boolean {
  const c = corps as { features?: unknown } | null;
  const noms = (Array.isArray(c?.features) ? c.features : [])
    .map((f) => (f as { properties?: Record<string, unknown> } | null)?.properties)
    .filter((p): p is Record<string, unknown> => Boolean(p) && p?.type === "municipality")
    .map((p) => sansAccent(typeof p.name === "string" ? p.name : typeof p.city === "string" ? p.city : ""))
    .filter(Boolean);
  return noms.length >= 2 && noms.slice(1).includes(noms[0]);
}

export interface PositionTrouvee {
  lat: number;
  lon: number;
  precision: Precision;
  /** Ce que le service a reconnu : « 12 Rue des Bouchers 14400 Bayeux ». */
  libelle: string;
}

/** Adresses qu'un appel à `/api/crm/positions` peut porter. */
export const ADRESSES_PAR_APPEL = 200;
/**
 * Adresses NOUVELLES qu'un même appel envoie au service de l'IGN. Les autres
 * reviennent « reportée » : l'écran les redemande, et montre où il en est.
 * Un appel ne tient ainsi jamais plus de quelques secondes.
 */
export const NOUVELLES_PAR_APPEL = 24;

/** Ce que `/api/crm/positions` rend pour chaque adresse, dans l'ordre reçu. */
export type PositionDAdresse =
  | { etat: "trouvee"; lat: number; lon: number; precision: Precision }
  /** Le service a répondu, et rien de sûr n'en sort — ou l'adresse n'a ni ville ni code postal. */
  | { etat: "introuvable" }
  /** Pas encore demandée au service. À redemander. */
  | { etat: "reportee" };

/** Six décimales : une dizaine de centimètres, et ce que le champ de la piste garde. */
const arrondi = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * La réponse à l'adresse complète vaut-elle une position ?
 *
 * Non si la note est faible, si le service n'a reconnu qu'une commune (ce
 * serait la précision « commune », demandée à part), ou si le code postal
 * rendu n'est pas celui de la fiche.
 */
export function accepterAdresse(reponse: ReponseDuService | null, a: AdresseDePiste): PositionTrouvee | null {
  if (!reponse || reponse.note < NOTE_MINIMALE) return null;
  if (reponse.type === "municipality") return null;
  const attendu = codePostalDe(a.codePostal);
  if (attendu && reponse.codePostal && reponse.codePostal !== attendu) return null;
  return { lat: arrondi(reponse.lat), lon: arrondi(reponse.lon), precision: "adresse", libelle: reponse.libelle };
}

/**
 * La réponse à la commune seule. Le département doit être le bon quand la
 * fiche porte un code postal : « Saint-Martin » existe deux cents fois.
 */
export function accepterCommune(reponse: ReponseDuService | null, a: AdresseDePiste): PositionTrouvee | null {
  if (!reponse || reponse.note < NOTE_MINIMALE_COMMUNE) return null;
  const attendu = codePostalDe(a.codePostal);
  if (attendu && reponse.codePostal && reponse.codePostal.slice(0, 2) !== attendu.slice(0, 2)) return null;
  return { lat: arrondi(reponse.lat), lon: arrondi(reponse.lon), precision: "commune", libelle: reponse.libelle };
}
