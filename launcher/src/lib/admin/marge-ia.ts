import { CREDIT_PACKS } from "@/config/credit-packs";
import { USD_TO_EUR, priceOf } from "@/config/llm-pricing";
import { CREDITS_PAR_TOUR, LIBELLE_NIVEAU, MODELES, candidats, type NiveauIA } from "@/config/modeles-ia";

/**
 * Ce que COÛTE un tour d'agent, et ce qu'il RAPPORTE — niveau par niveau.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE CALCUL EST FAIT PAR LE CODE, ET AFFICHÉ
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'ordre des modèles du niveau « Expert » a été décidé une fois de tête, sur un
 * tableau de tarifs périmé (02/10/2026) : le modèle retenu comme « le moins
 * cher » était le plus cher du catalogue, et chaque tour se serait vendu sous
 * son coût. Personne ne l'aurait vu avant une facture.
 *
 * Deux tableaux décident de la marge — les tarifs du fournisseur
 * (`llm-pricing.ts`) et le prix d'un tour en crédits (`modeles-ia.ts`). Ce module
 * les croise, et rien d'autre : le résultat s'affiche dans l'espace
 * d'exploitation, et un test refuse qu'un niveau soit servi à perte par son
 * modèle de tête.
 *
 * ⚠️  UNE ESTIMATION, sur un tour TYPE. Le coût réel se mesure au jeton
 *     (`llm_usage`) ; ce calcul-ci sert à décider d'un ordre de modèles et d'un
 *     prix, avant que la mesure existe.
 *
 * ⚠️  PUR : aucun accès à la base.
 */

/**
 * Le tour type d'un agent : ce qu'il envoie, ce qu'il reçoit.
 *
 * Mesuré le 04/10/2026 : la consigne et le catalogue d'outils font à eux seuls
 * de 9 500 à 11 300 jetons selon l'assistant ; le fil et les résultats d'outils
 * portent un tour ordinaire vers treize mille. La réponse — un appel d'outil ou
 * quelques phrases — en fait quelques centaines.
 */
export const TOUR_TYPE = { jetonsEntree: 13_000, jetonsSortie: 500 } as const;

export interface MargeDeNiveau {
  niveau: NiveauIA;
  libelle: string;
  modele: string;
  /** Vrai pour le modèle qui sert le niveau d'office ; faux pour un modèle « sur demande ». */
  tete: boolean;
  /** Dollars par million de jetons. `null` : modèle sans tarif connu. */
  entreeUsd: number | null;
  sortieUsd: number | null;
  /** Ce que coûte le tour type, en centimes d'euro. `null` sans tarif. */
  coutCentimes: number | null;
  /** Ce que le tour est vendu, en crédits. */
  credits: number;
  /** Ce que valent ces crédits : de la recharge la moins chère à la plus chère, en centimes. */
  venteCentimesMin: number;
  venteCentimesMax: number;
  /** La marge sur le tour, en pourcentage du prix de vente — de la pire à la meilleure. `null` sans tarif. */
  margePctMin: number | null;
  margePctMax: number | null;
}

/** Ce que vaut UN crédit, en centimes : de la plus grosse recharge à la plus petite. */
export function valeurDuCreditCentimes(): { min: number; max: number } {
  const valeurs = Object.values(CREDIT_PACKS).map((p) => (p.priceEur * 100) / p.credits);
  return { min: Math.min(...valeurs), max: Math.max(...valeurs) };
}

/** Le coût du tour type avec ce modèle, en centimes d'euro — ou `null` s'il n'a pas de tarif. */
export function coutDuTourCentimes(modele: string): number | null {
  const prix = priceOf(modele);
  if (!prix) return null;
  const usd =
    (TOUR_TYPE.jetonsEntree / 1_000_000) * prix.inputUsdPerMillion +
    (TOUR_TYPE.jetonsSortie / 1_000_000) * prix.outputUsdPerMillion;
  return usd * USD_TO_EUR * 100;
}

const arrondi = (n: number, decimales = 2) => Math.round(n * 10 ** decimales) / 10 ** decimales;

function ligne(niveau: NiveauIA, modele: string, tete: boolean): MargeDeNiveau {
  const prix = priceOf(modele);
  const cout = coutDuTourCentimes(modele);
  const credit = valeurDuCreditCentimes();
  const credits = CREDITS_PAR_TOUR[niveau];
  const venteMin = credits * credit.min;
  const venteMax = credits * credit.max;
  const marge = (vente: number) => (cout === null ? null : Math.round(((vente - cout) / vente) * 100));
  return {
    niveau,
    libelle: LIBELLE_NIVEAU[niveau],
    modele,
    tete,
    entreeUsd: prix?.inputUsdPerMillion ?? null,
    sortieUsd: prix?.outputUsdPerMillion ?? null,
    coutCentimes: cout === null ? null : arrondi(cout),
    credits,
    venteCentimesMin: arrondi(venteMin),
    venteCentimesMax: arrondi(venteMax),
    margePctMin: marge(venteMin),
    margePctMax: marge(venteMax),
  };
}

/**
 * Une ligne par niveau pour son modèle de tête — celui qui sert un agent, donc
 * qui sait appeler des outils — et une ligne par modèle « sur demande » : ce
 * que le niveau coûterait s'il lui était confié.
 */
export function margesParNiveau(): MargeDeNiveau[] {
  const sortie: MargeDeNiveau[] = [];
  for (const niveau of ["moyen", "fort"] as const) {
    const tete = candidats(niveau, true)[0];
    if (tete) sortie.push(ligne(niveau, tete.id, true));
    for (const m of MODELES.filter((x) => x.niveau === niveau && x.surDemande && x.outils)) {
      sortie.push(ligne(niveau, m.id, false));
    }
  }
  return sortie;
}
