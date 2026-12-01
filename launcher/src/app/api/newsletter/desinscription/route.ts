import { NextResponse, type NextRequest } from "next/server";
import { desinscrire } from "@/lib/newsletter/depot";

/**
 * Désinscription par jeton — l'adresse déclarée dans `List-Unsubscribe`.
 *
 * ── Pourquoi une route à part, et pourquoi elle accepte POST ────────────────
 *
 * ⚠️  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` fait envoyer à Gmail
 *     un POST vers l'adresse de l'en-tête, sans ouvrir de navigateur. Si cette
 *     adresse pointait vers une PAGE, Next répondrait 405 : le bouton natif
 *     échouerait silencieusement, et le destinataire n'aurait plus que
 *     « Signaler comme spam ».
 *
 *     Cette route est donc la cible de l'en-tête, et la page humaine
 *     (`/newsletter/desinscription`) l'appelle de son côté.
 *
 * ── Aucune authentification, et c'est la règle ─────────────────────────────
 *
 * Le jeton EST l'autorisation. Exiger un compte rendrait le retrait du
 * consentement plus difficile que son recueil — précisément ce qui est interdit.
 * Et le jeton ne donne accès à rien d'autre : il ne permet ni de lire l'adresse,
 * ni de savoir si elle est inscrite.
 */

export const dynamic = "force-dynamic";

async function traiter(request: NextRequest): Promise<NextResponse> {
  await desinscrire(request.nextUrl.searchParams.get("jeton") ?? "");
  // Toujours 200, même pour un jeton inconnu : un « introuvable » permettrait
  // de tester des jetons, et ferait croire à quelqu'un qui clique sur un lien
  // périmé qu'il recevra encore des messages.
  return NextResponse.json({ ok: true });
}

/** Le clic natif de Gmail et d'Outlook. */
export async function POST(request: NextRequest) {
  return traiter(request);
}

/** L'appel de la page humaine. */
export async function DELETE(request: NextRequest) {
  return traiter(request);
}

/**
 * Quelqu'un a ouvert l'adresse de l'en-tête dans son navigateur.
 *
 * On ne désinscrit PAS sur un GET : un pré-chargeur de liens, un antivirus de
 * passerelle ou une prévisualisation de sécurité désinscriraient alors des gens
 * qui n'ont rien demandé. On les envoie vers la page, qui demande confirmation.
 */
export async function GET(request: NextRequest) {
  const jeton = request.nextUrl.searchParams.get("jeton") ?? "";
  const url = new URL("/newsletter/desinscription", request.nextUrl.origin);
  if (jeton) url.searchParams.set("jeton", jeton);
  return NextResponse.redirect(url, 302);
}
