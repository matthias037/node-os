import "server-only";

/**
 * Le témoin qui rattache un consentement OAuth au navigateur qui l'a ouvert.
 *
 * ── Pourquoi il doit traverser deux domaines ───────────────────────────────
 *
 * Le consentement part du sous-domaine du client (`client.node-os.fr`) et
 * revient sur le domaine racine (`node-os.fr`), seule adresse de retour que la
 * plateforme accepte. Le cookie est donc posé sur le domaine PARENT, faute de
 * quoi le retour ne le verrait pas et aucune connexion n'aboutirait.
 *
 * Il ne donne accès à rien : c'est une valeur aléatoire dont la base ne garde
 * que l'empreinte, et qui ne vaut qu'une heure — la durée de l'état — pour un
 * seul consentement.
 */

export const NOM_TEMOIN = "fe_consentement";

/** Le chemin le plus étroit possible : le témoin n'accompagne rien d'autre. */
const CHEMIN = "/api/facturation-electronique";

function domaineParent(): string {
  return (process.env.TENANT_DOMAIN ?? "").trim().toLowerCase().split(":")[0];
}

function surHttps(): boolean {
  return (process.env.NODE_OS_PUBLIC_URL ?? "").trim().toLowerCase().startsWith("https://");
}

export function poserTemoin(valeur: string): string {
  const domaine = domaineParent();
  return [
    `${NOM_TEMOIN}=${valeur}`,
    `Path=${CHEMIN}`,
    "Max-Age=3600",
    "HttpOnly",
    "SameSite=Lax",
    ...(domaine ? [`Domain=${domaine}`] : []),
    ...(surHttps() ? ["Secure"] : []),
  ].join("; ");
}

/** Le même cookie, vidé : le témoin ne sert qu'une fois. */
export function retirerTemoin(): string {
  const domaine = domaineParent();
  return [
    `${NOM_TEMOIN}=`,
    `Path=${CHEMIN}`,
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
    ...(domaine ? [`Domain=${domaine}`] : []),
    ...(surHttps() ? ["Secure"] : []),
  ].join("; ");
}
