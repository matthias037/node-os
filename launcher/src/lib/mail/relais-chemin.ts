/**
 * Préfixe des adresses du relais d'images — le même dans la CSP du cadre
 * (`corps-message.tsx`, chargé aussi dans le navigateur) et dans la route.
 *
 * Seul dans son fichier : `images-relais.ts` importe `node:net`, qui n'a rien à
 * faire dans le paquet du navigateur.
 */
export const CHEMIN_RELAIS = "/api/mail/image/";

/**
 * Une origine sûre à recopier dans une CSP (`https://hote[:port]`), ou `null`.
 * Elle vient de l'en-tête `Host` : on n'y laisse passer ni espace ni `;`.
 */
export function origineValide(origine: string | null | undefined): string | null {
  if (!origine) return null;
  return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origine) ? origine.toLowerCase() : null;
}
