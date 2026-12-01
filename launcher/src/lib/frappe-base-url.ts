/**
 * Adresse interne de Frappe, résolue en un seul endroit.
 *
 * ── Le défaut que ce module supprime ────────────────────────────────────────
 *
 * Six modules répétaient la même expression :
 *
 *     process.env.FRAPPE_SERVER_URL ?? process.env.FRAPPE_INTERNAL_URL ?? ""
 *
 * `??` ne se rabat que sur `undefined` ou `null`. Or docker-compose déclare la
 * surcharge en `FRAPPE_SERVER_URL: ${FRAPPE_SERVER_URL:-}` : quand elle n'est
 * pas fournie, la variable existe et vaut **la chaîne vide**. L'expression
 * renvoyait donc `""` au lieu de l'URL de repli, et le launcher perdait
 * silencieusement sa connexion à Frappe — vérifié en direct :
 * `/api/health` répondait « FRAPPE_INTERNAL_URL absent » alors que la variable
 * était bien renseignée.
 *
 * Une chaîne vide n'est pas une URL : le repli doit se faire sur toute valeur
 * VIDE, pas seulement sur une valeur absente. C'est ce que fait `firstNonEmpty`.
 *
 * ── Pourquoi une fonction et non une constante ──────────────────────────────
 *
 * Une constante de module fige la valeur au premier import. Les tests, et le
 * runner de migrations qui importe ces modules sans les mêmes variables, en
 * dépendraient dans un ordre imprévisible.
 */

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

/**
 * URL de base de Frappe, sans barre oblique finale.
 *
 * `FRAPPE_SERVER_URL` est une surcharge ponctuelle (diagnostic, bascule vers un
 * second serveur) ; `FRAPPE_INTERNAL_URL` est la valeur normale d'exploitation.
 * Chaîne vide si aucune des deux n'est renseignée — les appelants le traitent
 * comme « Frappe injoignable » plutôt que de construire une URL bancale.
 */
export function frappeBaseUrl(): string {
  return firstNonEmpty(
    process.env.FRAPPE_SERVER_URL,
    process.env.FRAPPE_INTERNAL_URL,
  ).replace(/\/$/, "");
}
