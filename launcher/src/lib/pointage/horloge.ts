/**
 * L'heure, entre Frappe et nous.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * FRAPPE STOCKE DES HEURES MURALES, SANS FUSEAU
 * ════════════════════════════════════════════════════════════════════════════
 *
 * « 2026-09-05 11:40:53 » ne dit pas où il est 11 h 40. C'est l'heure du SITE,
 * donc Europe/Paris. Nos serveurs, eux, tournent en UTC.
 *
 * ⚠️  LE DÉFAUT SE PAIE DANS LES DEUX SENS, et il est invisible dans les deux :
 *
 *   • à l'ÉCRITURE, envoyer `new Date().toISOString()` fait apparaître une
 *     arrivée de 8 h comme un pointage de 6 h du matin ;
 *
 *   • à la LECTURE, `new Date("2026-09-05 11:40:53".replace(" ", "T"))` est
 *     interprété dans le fuseau du processus — UTC — et place donc le pointage
 *     DEUX HEURES DANS LE FUTUR.
 *
 *     Trouvé en production, et c'est le pire genre de défaut : la borne
 *     répondait « c'était déjà fait il y a moins de deux minutes » à TOUS les
 *     pointages suivant le premier de la journée, puisque l'écart calculé était
 *     négatif. Personne n'aurait jamais pu enregistrer un départ ; l'assiduité
 *     de la nuit aurait vu une entrée seule et compté zéro heure. Rien dans les
 *     journaux ne l'aurait signalé.
 *
 * ⚠️  NE PAS « CORRIGER » EN FIXANT TZ=Europe/Paris SUR LE CONTENEUR. Ça
 *     marcherait ici et casserait ailleurs : le reste du produit — Stripe, les
 *     abonnements, les crédits — raisonne en UTC, et le premier client hors
 *     métropole rouvrirait le problème. Le fuseau appartient au SITE, pas au
 *     processus.
 */

const FUSEAU_SITE = "Europe/Paris";

const FORMAT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: FUSEAU_SITE,
  dateStyle: "short",
  timeStyle: "medium",
});

/** L'horodatage attendu par Frappe : « AAAA-MM-JJ HH:MM:SS », en heure murale. */
export function horodatageFrappe(instant: Date = new Date()): string {
  return FORMAT.format(instant).replace("T", " ");
}

/**
 * L'instant réel d'un horodatage Frappe, en millisecondes.
 *
 * ⚠️  Le décalage est calculé À CETTE DATE-LÀ, pas aujourd'hui : la France passe
 *     de +1 à +2 en mars. Comparer un pointage de janvier avec le décalage de
 *     juillet le déplacerait d'une heure.
 *
 * ⚠️  La deuxième passe n'est pas une coquetterie : la première suppose l'heure
 *     en UTC pour trouver un décalage, ce qui se trompe d'une heure pour les
 *     horodatages proches d'un changement d'heure. Relire le décalage à
 *     l'instant approché corrige tout, sauf l'heure ambiguë de la nuit du
 *     passage à l'heure d'hiver — où il n'existe simplement pas de bonne
 *     réponse.
 */
export function instantFrappe(horodatage: string): number {
  const [date = "", heure = "00:00:00"] = horodatage.trim().split(" ");
  const [a, m, j] = date.split("-").map(Number);
  const [h, min, s] = heure.split(":").map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(m) || !Number.isFinite(j)) return NaN;

  const suppose = Date.UTC(a, (m || 1) - 1, j || 1, h || 0, min || 0, s || 0);
  const approche = suppose - decalage(suppose);
  return suppose - decalage(approche);
}

/** Le décalage d'Europe/Paris à cet instant, en millisecondes. */
function decalage(instant: number): number {
  const mural = FORMAT.format(new Date(instant)).replace("T", " ");
  const [date = "", heure = "00:00:00"] = mural.split(" ");
  const [a, m, j] = date.split("-").map(Number);
  const [h, min, s] = heure.split(":").map(Number);
  return Date.UTC(a, m - 1, j, h, min, s) - instant;
}

/** « 11:40 » — l'heure seule d'un horodatage Frappe, pour l'afficher. */
export function heureCourte(horodatage: string): string {
  const [, heure = ""] = horodatage.split(" ");
  return heure.slice(0, 5);
}
