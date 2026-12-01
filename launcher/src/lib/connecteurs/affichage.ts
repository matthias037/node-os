/**
 * Ce que l'écran des connecteurs écrit d'une date.
 *
 * ── Une date, pas « il y a deux heures » ────────────────────────────────────
 *
 * ⚠️  L'écran est rendu une première fois sur le serveur, puis repris par le
 *     navigateur. Une durée relative (« il y a 59 minutes ») est calculée deux
 *     fois, à deux instants : il suffit qu'une minute passe entre les deux pour
 *     que les deux textes diffèrent, et React signale alors une page
 *     incohérente. Une date ne change pas d'un rendu à l'autre.
 *
 * ⚠️  Le fuseau est FIXÉ à Paris, comme partout dans le produit : sans lui, le
 *     serveur (en temps universel) et le navigateur (à l'heure du poste)
 *     écriraient deux heures différentes pour le même instant.
 */

const JOUR = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" });
const HEURE = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

/** « le 06/10/2026 à 14:02 », ou `null` si la valeur n'est pas une date. */
export function quand(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `le ${JOUR.format(d)} à ${HEURE.format(d)}`;
}

/**
 * La phrase d'une issue lue dans l'ADRESSE de la page (« ?google=relie »).
 *
 * ⚠️  Ce mot, n'importe qui peut l'écrire dans un lien. On ne suit donc que les
 *     clés qui sont les nôtres : sans cette garde, « ?google=constructor » irait
 *     chercher une propriété que tout objet possède, et l'écran afficherait un
 *     encadré d'erreur vide.
 */
export function phraseDIssue<T>(table: Readonly<Record<string, T>>, issue: string | null | undefined): T | undefined {
  return issue && Object.hasOwn(table, issue) ? table[issue] : undefined;
}
