import "server-only";

import {
  accepterAdresse,
  accepterCommune,
  adresseEnTexte,
  codePostalDe,
  communeAmbigue,
  communeEnTexte,
  depuisLeNumero,
  lireReponse,
  nomDeCommune,
  situable,
  type AdresseDePiste,
  type PositionTrouvee,
} from "@/lib/crm/position";

/**
 * L'appel au service de géocodage de l'IGN (Géoplateforme).
 *
 * ── Ce qui part, et vers qui ────────────────────────────────────────────────
 *
 * L'adresse POSTALE d'une piste — rue, code postal, ville — part de NOTRE
 * serveur vers `data.geopf.fr`, service public de l'État. Ni le nom de la
 * piste, ni celui de l'entreprise cliente, ni l'adresse IP de la personne : le
 * service ne voit que le serveur de NØDE OS. C'est écrit dans la politique de
 * confidentialité.
 *
 * ── Ce que le service impose (relevé le 12/10/2026) ─────────────────────────
 *
 * Sans clé ; cinquante requêtes par seconde et par adresse IP ; au-delà, un
 * refus 429 pendant cinq secondes. On n'en envoie jamais plus de
 * `EN_PARALLELE` à la fois, et un 429 arrête la série : l'appelant reprendra.
 */

const SERVICE = "https://data.geopf.fr/geocodage/search";
const DELAI_MS = 8_000;
export const EN_PARALLELE = 4;

/** Le service a demandé de ralentir : rien d'autre ne doit partir. */
export class ServiceSature extends Error {
  constructor() {
    super("Le service de géocodage demande de ralentir.");
    this.name = "ServiceSature";
  }
}

async function interroger(parametres: Record<string, string>): Promise<unknown> {
  const adresse = `${SERVICE}?${new URLSearchParams({ limit: "1", ...parametres }).toString()}`;
  const reponse = await fetch(adresse, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(DELAI_MS),
    cache: "no-store",
  });
  if (reponse.status === 429) throw new ServiceSature();
  if (!reponse.ok) return null;
  return reponse.json().catch(() => null);
}

/**
 * La position d'une adresse, ou `null` si rien de sûr n'a été trouvé.
 *
 * Dans l'ordre, en s'arrêtant à la première réponse sûre :
 *   1. l'adresse complète ;
 *   2. la même, à partir de son numéro, quand un lieu-dit ou une zone le
 *      précède (`depuisLeNumero`) ;
 *   3. la commune seule, par son nom, filtrée par le code postal ;
 *   4. la commune par son nom sans filtre, si le code postal de la fiche n'est
 *      pas celui que le service lui connaît — le département doit concorder.
 *
 * Mesuré le 12/10/2026 sur 436 adresses réelles : avec les seules étapes 1 et
 * 3 d'origine (« 14740 Thue et Mue » demandé tel quel), 249 étaient placées à
 * l'adresse et sept communes nouvelles restaient sans point.
 *
 * Une panne du service (délai, réponse illisible) vaut « rien trouvé » — sauf
 * la saturation, qui remonte pour arrêter la série.
 */
export async function situer(a: AdresseDePiste): Promise<PositionTrouvee | null> {
  // Une rue sans ville ni code postal : le service en trouverait une, quelque
  // part en France. « 12 rue de la Paix » a été posé à Cherbourg.
  if (!situable(a)) return null;
  const complete = adresseEnTexte(a);
  const commune = communeEnTexte(a);
  const codePostal = codePostalDe(a.codePostal);
  const filtre: Record<string, string> = codePostal ? { postcode: codePostal } : {};

  const sansEchec = async (parametres: Record<string, string>) => {
    try {
      return await interroger(parametres);
    } catch (erreur) {
      if (erreur instanceof ServiceSature) throw erreur;
      return null;
    }
  };

  // Sans rue, l'adresse complète EST la commune : on passe à l'étape 3.
  if (complete && complete !== commune) {
    const trouvee = accepterAdresse(lireReponse(await sansEchec({ q: complete, ...filtre })), a);
    if (trouvee) return trouvee;
    const rue = depuisLeNumero(a.adresse);
    if (rue) {
      const seconde = accepterAdresse(lireReponse(await sansEchec({ q: `${rue} ${commune}`, ...filtre })), a);
      if (seconde) return seconde;
    }
  }

  // Sans code postal, trois réponses : deux communes du même nom, et on renonce.
  const nom = nomDeCommune(a);
  const corps = await sansEchec({ q: nom, type: "municipality", ...filtre, ...(codePostal ? {} : { limit: "3" }) });
  if (!codePostal && communeAmbigue(corps)) return null;
  const parFiltre = accepterCommune(lireReponse(corps), a);
  // Rien sous ce code postal, alors que la fiche nomme une ville : le code est
  // peut-être faux. On redemande par le nom seul — `accepterCommune` exige
  // alors le bon département, et un homonyme fait renoncer.
  if (parFiltre || !codePostal || nom === codePostal) return parFiltre;
  const sansFiltre = await sansEchec({ q: nom, type: "municipality", limit: "3" });
  if (communeAmbigue(sansFiltre)) return null;
  return accepterCommune(lireReponse(sansFiltre), a);
}

/**
 * Situe une série d'adresses, quelques-unes à la fois, dans l'ordre.
 *
 * Rend une position (ou `null`) par adresse. Si le service sature en route, la
 * série s'arrête : `sature` vaut vrai, et ce qui n'a pas été demandé reste
 * `undefined` — à redemander plus tard, pas à tenir pour introuvable.
 */
export async function situerPlusieurs(
  adresses: readonly AdresseDePiste[],
): Promise<{ positions: (PositionTrouvee | null | undefined)[]; sature: boolean }> {
  const positions: (PositionTrouvee | null | undefined)[] = new Array(adresses.length).fill(undefined);
  let sature = false;
  for (let debut = 0; debut < adresses.length && !sature; debut += EN_PARALLELE) {
    const lot = adresses.slice(debut, debut + EN_PARALLELE);
    const rendus = await Promise.allSettled(lot.map((a) => situer(a)));
    rendus.forEach((r, i) => {
      if (r.status === "fulfilled") positions[debut + i] = r.value;
      else if (r.reason instanceof ServiceSature) sature = true;
      else positions[debut + i] = null;
    });
  }
  return { positions, sature };
}
