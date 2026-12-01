import { RACCORDS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * À qui la liaison d'un compte (Microsoft 365, Google) est ouverte.
 *
 * ── Fermée par défaut, et c'est le point ───────────────────────────────────
 *
 * Un réglage par fournisseur (`MICROSOFT365_ESPACES`, `GOOGLE_AGENDA_ESPACES`).
 * Vide = personne. Chaque liaison a été écrite contre la documentation du
 * fournisseur et éprouvée contre un double : tant qu'elle n'a pas tenu sur un
 * VRAI compte, aucun client ne doit trouver le bouton. C'est l'ancien écran des
 * connecteurs qui a fixé cette règle — sept cartes affichées, aucune qui
 * pouvait fonctionner.
 *
 *   • vide            fermée à tous ;
 *   • `id, id, …`     ouverte à ces entreprises (leur identifiant, comme
 *                     `SUPERPDP_ESPACES`) : l'espace de l'exploitant d'abord ;
 *   • `*`             ouverte à tous, le jour où elle a fait ses preuves.
 *
 * ⚠️  L'inverse de `SUPERPDP_ESPACES`, où vide veut dire « tous ». Ce n'est pas
 *     une incohérence : la facturation électronique est ouverte, celles-ci ne
 *     le sont pas encore, et l'oubli d'un réglage doit donner l'état le plus sûr.
 */

const liste = (reglage: string | undefined) =>
  (reglage ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

const reglageDe = (fournisseur: Fournisseur) => process.env[RACCORDS[fournisseur].reglage];

export function espaceOuvert(tenantId: string, reglage: string | undefined): boolean {
  const espaces = liste(reglage);
  return espaces.includes("*") || espaces.includes(tenantId.toLowerCase());
}

/**
 * L'espace est-il de ceux où la liaison est encore À L'ESSAI — nommé dans le
 * réglage, et non simplement couvert par l'étoile ?
 *
 * C'est à ces espaces-là, et à eux seuls, que l'écran propose l'essai technique
 * de la liaison (`lib/agenda/sonde.ts`) : l'outil de qui éprouve la fonction
 * avant de l'ouvrir, pas un bouton pour un client.
 */
export function espaceEnEssai(tenantId: string, reglage: string | undefined): boolean {
  return liste(reglage).includes(tenantId.toLowerCase());
}

/** L'ouverture de CE fournisseur à CET espace, lue dans le réglage du serveur. */
export const liaisonOuverteA = (fournisseur: Fournisseur, tenantId: string) => espaceOuvert(tenantId, reglageDe(fournisseur));
export const liaisonEnEssai = (fournisseur: Fournisseur, tenantId: string) => espaceEnEssai(tenantId, reglageDe(fournisseur));
