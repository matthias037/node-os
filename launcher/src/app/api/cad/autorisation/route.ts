import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_NODE_CAD, adresseDuTemoin, noterTelechargement } from "@/lib/node-cad/compte";

export const dynamic = "force-dynamic";

/**
 * GET /api/cad/autorisation — la question que Caddy pose avant de servir un
 * installateur de NØDE CAD (`forward_auth`, `Caddyfile.commun`).
 *
 * Caddy recopie ici les en-têtes de la requête d'origine, témoins compris. Un
 * témoin `nodeos_cad` valable : 200, et Caddy sert le fichier depuis le disque
 * sans le faire passer par le launcher. Sinon : un renvoi vers la page, où le
 * compte s'ouvre en deux étapes — plutôt qu'un 401 nu dans un onglet vide.
 *
 * ⚠️  Un téléchargement repris (`Range`) repose la question : il n'est compté
 *     qu'une fois, sur la requête qui ne reprend rien.
 */
export async function GET(request: NextRequest) {
  const email = adresseDuTemoin(request.cookies.get(COOKIE_NODE_CAD)?.value, new Date());
  if (!email) {
    return NextResponse.redirect(new URL("/cad?compte=requis#telecharger", origine(request)), 302);
  }
  if (!request.headers.get("range")) await noterTelechargement(email);
  return new NextResponse(null, { status: 200 });
}

/** L'adresse publique du site : Caddy appelle le launcher en interne, son Host n'est pas celui du visiteur. */
function origine(request: NextRequest): string {
  const hote = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const proto = request.headers.get("x-forwarded-proto") ?? "https";
  return hote ? `${proto}://${hote}` : (process.env.NODE_OS_PUBLIC_URL ?? "https://node-os.fr");
}
