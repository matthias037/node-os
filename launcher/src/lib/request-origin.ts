// ⚠️  `import type` et non `import { type … }` : la première forme disparaît
//     entièrement à la compilation, la seconde laisse un import de module que
//     Node charge réellement. Hors de Next — dans les tests — `next/server` ne
//     se résout pas, et ce fichier devenait intestable.
import type { NextRequest } from "next/server";

/**
 * Normalise l'origine de la requête entrante.
 * Si GOOGLE_OAUTH_REDIRECT_URI ou APP_URL est défini, il est utilisé comme origine prioritaire.
 * Sinon, déduit l'origine depuis les en-têtes Host / X-Forwarded-Host et remplace 0.0.0.0 par localhost.
 */
export function getRequestOrigin(request: NextRequest): string {
  const customRedirect = process.env.GOOGLE_OAUTH_REDIRECT_URI || process.env.APP_URL;
  if (customRedirect) {
    try {
      const u = new URL(customRedirect);
      return u.origin;
    } catch {
      // Fallback si URL mal formée
    }
  }

  const hostHeader =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host ||
    "localhost:8899";

  const protoHeader =
    request.headers.get("x-forwarded-proto") ||
    request.nextUrl.protocol.replace(":", "") ||
    "http";

  const cleanHost = hostHeader.replace(/^0\.0\.0\.0/, "localhost");

  return `${protoHeader}://${cleanHost}`;
}

/**
 * Faut-il d'abord repartir depuis le domaine principal ?
 *
 * ── Le défaut que ce contrôle referme ───────────────────────────────────────
 *
 * Le cookie d'état anti-CSRF est posé SANS attribut `Domain` : il appartient
 * donc à l'hôte qui l'émet, et à lui seul. Or l'adresse de retour déclarée chez
 * Google est unique — celle du domaine principal. Une personne qui cliquait sur
 * « Continuer avec Google » depuis SON sous-domaine posait donc le cookie sur
 * `client.node-os.fr`, revenait sur `node-os.fr`, où le cookie n'existe pas :
 * l'état était jugé invalide et le navigateur repartait vers la page de
 * connexion, inchangée. Vu de l'utilisateur, le bouton « ne fait rien ».
 *
 * ⚠️  On ne corrige PAS en élargissant le cookie à `.node-os.fr` : il serait
 *     alors transmis à tous les sous-domaines de tous les clients, et n'importe
 *     lequel pourrait en fixer la valeur. Un jeton anti-CSRF doit rester sur
 *     l'hôte qui l'utilise. On déplace donc le DÉPART, pas la portée du cookie.
 *
 * Rend `null` quand il n'y a rien à faire — même hôte, ou pas d'adresse de
 * retour configurée (développement local).
 */
export function departSurLeBonHote(
  request: { headers: Headers; nextUrl: URL },
  origine: string,
): string | null {
  let hoteAttendu: string;
  try {
    hoteAttendu = new URL(origine).host;
  } catch {
    return null;
  }
  const hoteVisite =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;
  if (!hoteVisite || hoteVisite === hoteAttendu) return null;
  return hoteAttendu;
}
