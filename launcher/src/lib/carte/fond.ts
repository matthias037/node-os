/**
 * Le fond de la carte : le « Plan IGN » en version VECTORIELLE.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI LE VECTORIEL (12/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La première carte affichait des IMAGES de 256 pixels (`adresseTuile`, dans
 * `mercator.ts`). Retour du propriétaire le jour même : « pas du tout fluide et
 * pas belle du tout ». Les deux tiennent à ces images : sur un écran à haute
 * densité — un Mac, un téléphone — elles sont étirées, donc floues ; et un
 * zoom ne peut que remplacer une image par une autre, par à-coups.
 *
 * L'IGN publie le même plan sous forme de tracés (routes, bâtiments, noms)
 * que le navigateur dessine lui-même : net à toute échelle, et le zoom est
 * continu. Il en fournit plusieurs habillages ; « atténué » laisse la couleur
 * aux pistes.
 *
 * Relevé le 12/10/2026 sur le service, et vérifié par des appels :
 *   • le style, ses polices et ses pictogrammes, puis les tuiles
 *     (`/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf`), tous sur `data.geopf.fr`, sans
 *     clé ni compte, ouverts à toute origine, gardés 21 jours par le
 *     navigateur, sans aucun cookie ;
 *   • des tuiles jusqu'au niveau 18 — au-delà, comme hors de France, le
 *     service répond 404 « No data found » ;
 *   • cent vingt tuiles demandées trente par trente : aucune refusée.
 *
 * ⚠️  ET IL SE TROMPE PAR MOMENTS. Le même jour, vers 9 h (temps universel),
 *     il a répondu 400 « Layer PLAN.IGN unknown » à des tuiles qui existent :
 *     huit en ouvrant la carte, puis une sur quatorze et quatre sur quarante
 *     demandées à la main — la même tuile acceptée l'instant d'après. Un quart
 *     d'heure plus tard, plus aucune sur 390. Ce refus est rendu avec une
 *     durée de conservation de 21 jours. D'où `chargerLaTuile`, plus bas : une
 *     tuile refusée à tort est redemandée, sans passer par ce qui a été gardé.
 *
 * ⚠️  C'est toujours le NAVIGATEUR de la personne qui charge ce fond chez
 *     l'IGN : même flux que les images, déjà écrit dans la politique de
 *     confidentialité.
 */

/** L'habillage « atténué » du Plan IGN, publié par la Géoplateforme. */
export const STYLE_DU_PLAN = "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/attenue.json";

/** Le dernier niveau pour lequel le service a des tuiles vectorielles. */
export const NIVEAU_MAX_DES_TUILES = 18;

/**
 * ⚠️  DEUX FAÇONS DE COMPTER LES NIVEAUX.
 *
 * `mercator.ts` compte sur des images de 256 pixels : à son niveau n, le monde
 * mesure 256 × 2^n pixels. La carte vectorielle compte sur des tuiles de 512 :
 * à son zoom z, le monde mesure 512 × 2^z — c'est notre niveau z + 1.
 *
 * Oublier ce cran ne casse rien et fausse tout : les points seraient regroupés
 * à la moitié de l'échelle affichée, donc par ronds deux fois trop larges.
 */
export function niveauDuZoom(zoom: number): number {
  return zoom + 1;
}

export function zoomDuNiveau(niveau: number): number {
  return niveau - 1;
}

/** Ce qu'on vérifie d'un style avant de le confier à la carte. */
export interface StyleDeCarte {
  version: 8;
  sources: Record<string, Record<string, unknown>>;
  layers: unknown[];
  [cle: string]: unknown;
}

/**
 * Le style reçu de l'IGN, prêt pour la carte — ou `null` s'il n'en est pas un.
 *
 * Deux retouches, sur les sources de tuiles seulement ; les 426 calques, les
 * couleurs et les noms restent ceux de l'IGN.
 *
 * ⚠️  1. Le style ne dit pas jusqu'où vont ses tuiles. Sans cette précision la
 *        carte en demanderait au-delà du niveau 18, recevrait des 404, et le
 *        fond disparaîtrait au moment où l'on arrive sur une rue.
 *
 * ⚠️  2. La source donne À LA FOIS ses tuiles et l'adresse d'une fiche qui les
 *        décrit (`metadata.json`). Quand les deux sont là, la carte lit la
 *        fiche d'abord — une demande de plus, que le service limite à une par
 *        seconde, et dont l'échec laisserait la carte blanche alors que les
 *        tuiles répondent. On s'en tient aux tuiles.
 *
 *     3. Les tuiles sont demandées par NOTRE chargeur (`chargerLaTuile`) : leur
 *        adresse change de préfixe — `https://` devient `plan-ign://` — et
 *        rien d'autre. `adresseReelle` fait le chemin inverse.
 */
export function preparerLeStyle(recu: unknown): StyleDeCarte | null {
  if (typeof recu !== "object" || recu === null) return null;
  const style = recu as Partial<StyleDeCarte>;
  if (style.version !== 8 || !Array.isArray(style.layers) || style.layers.length === 0) return null;
  if (typeof style.sources !== "object" || style.sources === null) return null;

  const sources: StyleDeCarte["sources"] = {};
  let tuiles = 0;
  for (const [nom, source] of Object.entries(style.sources)) {
    if (typeof source !== "object" || source === null) return null;
    if (source.type !== "vector") {
      sources[nom] = source;
      continue;
    }
    tuiles += 1;
    const connu = typeof source.maxzoom === "number" ? source.maxzoom : Infinity;
    const preparee: Record<string, unknown> = { ...source, maxzoom: Math.min(connu, NIVEAU_MAX_DES_TUILES) };
    if (Array.isArray(source.tiles) && source.tiles.length > 0) {
      delete preparee.url;
      preparee.tiles = source.tiles.map((adresse) =>
        typeof adresse === "string" && adresse.startsWith("https://") ? `${PROTOCOLE_DU_PLAN}://${adresse.slice("https://".length)}` : adresse,
      );
    }
    sources[nom] = preparee;
  }
  // Un style sans aucune source de tuiles ne dessinerait rien.
  if (tuiles === 0) return null;
  return { ...style, version: 8, sources, layers: style.layers };
}

/**
 * ════════════════════════════════════════════════════════════════════════════
 * CHARGER UNE TUILE, ET INSISTER QUAND LE SERVICE SE TROMPE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La bibliothèque de carte ne redemande jamais une tuile refusée : elle laisse
 * un trou, ou un morceau du niveau au-dessus, plus pauvre. Or le service
 * refuse par moments des tuiles qui existent (voir en tête). La carte lui
 * confie donc ce chargeur, sous un nom de protocole à nous.
 */
export const PROTOCOLE_DU_PLAN = "plan-ign";

/** D'une adresse à notre protocole à celle que le réseau comprend. */
export function adresseReelle(adresse: string): string {
  const prefixe = `${PROTOCOLE_DU_PLAN}://`;
  return adresse.startsWith(prefixe) ? `https://${adresse.slice(prefixe.length)}` : adresse;
}

/** Autant de demandes, au plus, pour une même tuile. */
export const ESSAIS_PAR_TUILE = 3;
/** L'attente avant la deuxième demande ; la troisième attend le triple. */
const PAUSE_ENTRE_ESSAIS = 200;

/**
 * Un refus mérite-t-il d'insister ?
 *
 * ⚠️  PAS le 404 : « il n'y a rien ici » — la mer, un pays voisin, un niveau
 *     trop profond. Le redemander triplerait les demandes de chaque bord de
 *     carte, pour la même réponse.
 */
export function aRedemander(code: number): boolean {
  return code === 400 || code === 408 || code === 429 || code >= 500;
}

/** Le service a répondu, et ce n'est pas une tuile. */
export class TuileRefusee extends Error {
  /** Le code rendu par le service — 0 quand c'est le réseau qui a lâché. */
  readonly code: number;
  readonly adresse: string;

  constructor(code: number, adresse: string) {
    super(`tuile refusée (${code}) : ${adresse}`);
    this.name = "TuileRefusee";
    this.code = code;
    this.adresse = adresse;
  }
}

export interface TuileRecue {
  data: ArrayBuffer;
  cacheControl: string | null;
  expires: string | null;
}

/**
 * Demande une tuile ; la redemande si le refus ressemble à une erreur du
 * service ou du réseau, trois fois au plus.
 *
 * ⚠️  Les nouvelles demandes ignorent ce que le navigateur a gardé
 *     (`cache: "reload"`) : le refus arrive avec 21 jours de conservation, et
 *     relire ce qui est gardé rendrait le même refus pendant trois semaines.
 *
 * ⚠️  Sans l'adresse de la page (`no-referrer`) : l'IGN n'a pas à savoir de
 *     quel espace vient la demande.
 */
export async function chargerLaTuile(
  adresse: string,
  options: {
    signal?: AbortSignal;
    demander?: (adresse: string, init: RequestInit) => Promise<Response>;
    attendre?: (ms: number) => Promise<void>;
  } = {},
): Promise<TuileRecue> {
  const demander = options.demander ?? ((a, init) => fetch(a, init));
  const attendre = options.attendre ?? ((ms) => new Promise<void>((suite) => setTimeout(suite, ms)));
  const reelle = adresseReelle(adresse);
  let refus = 0;
  for (let essai = 0; essai < ESSAIS_PAR_TUILE; essai += 1) {
    if (essai > 0) await attendre(PAUSE_ENTRE_ESSAIS * (2 * essai - 1));
    // La carte a renoncé à cette tuile (on a zoomé, glissé) : on n'insiste pas.
    options.signal?.throwIfAborted();
    let reponse: Response;
    try {
      reponse = await demander(reelle, {
        signal: options.signal,
        referrerPolicy: "no-referrer",
        cache: essai === 0 ? "default" : "reload",
      });
    } catch (erreur) {
      if (options.signal?.aborted) throw erreur;
      refus = 0;
      continue;
    }
    if (reponse.ok) {
      return {
        data: await reponse.arrayBuffer(),
        cacheControl: reponse.headers.get("cache-control"),
        expires: reponse.headers.get("expires"),
      };
    }
    refus = reponse.status;
    if (!aRedemander(refus)) break;
  }
  throw new TuileRefusee(refus, reelle);
}
