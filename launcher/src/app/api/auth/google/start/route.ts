import { NextResponse, type NextRequest } from "next/server";
import { buildGoogleAuthUrl, getGoogleCredentials } from "@/lib/oauth/google";
import { OAUTH_STATE_COOKIE, createState } from "@/lib/oauth/state";
import { departSurLeBonHote, getRequestOrigin } from "@/lib/request-origin";

/**
 * Départ de l'identification par compte Google.
 *
 * ── Une seule adresse de retour, quel que soit le nombre de clients ─────────
 *
 * Google exige que chaque adresse de retour soit déclarée dans sa console, et
 * refuse les jokers. Avec un sous-domaine par client, en déclarer une par
 * client serait ingérable au-delà de quelques dizaines.
 *
 * Le retour se fait donc TOUJOURS sur l'adresse principale, qui redirige
 * ensuite l'utilisateur vers son espace. Une seule ligne à déclarer :
 *
 *     https://<NODE_OS_DOMAIN>/api/auth/google/callback
 *
 * ── Les portées demandées, et pourquoi si peu ───────────────────────────────
 *
 * `openid`, `email`, `profile` : de quoi savoir QUI se présente, rien de plus.
 * L'accès à l'agenda ou aux messages relève des connecteurs, qui demandent leur
 * propre consentement au moment où le client les active — mêler les deux ferait
 * accepter des accès dont il n'a pas besoin pour se connecter.
 */
export const dynamic = "force-dynamic";

const PORTEES = ["openid", "email", "profile"];

export async function GET(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action") === "inscription"
    ? "inscription"
    : "connexion";

  const origine = getRequestOrigin(request);

  // ⚠️  Le cookie d'état appartient à l'hôte qui l'émet, et l'adresse de retour
  //     déclarée chez le fournisseur est celle du domaine principal. Partir
  //     d'un sous-domaine posait donc le cookie au mauvais endroit, et le
  //     retour était refusé sans un mot. On repart du bon hôte.
  const bonHote = departSurLeBonHote(request, origine);
  if (bonHote) {
    return NextResponse.redirect(
      new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, `https://${bonHote}`),
    );
  }
  const retour = new URL(
    action === "inscription" ? "/register" : "/login",
    origine,
  );

  const creds = await getGoogleCredentials();
  if (!creds) {
    // Identifiants absents : on revient à la page d'origine avec un motif, au
    // lieu d'envoyer l'utilisateur sur un écran Google qui échouerait.
    retour.searchParams.set("erreur", "google_indisponible");
    return NextResponse.redirect(retour);
  }

  // `createState` porte le nonce anti-CSRF ; on y range aussi l'intention, pour
  // savoir au retour s'il s'agit d'une connexion ou d'une inscription.
  const { state, nonce } = createState(`auth:${action}`);

  const url = buildGoogleAuthUrl({
    clientId: creds.clientId,
    redirectUri: new URL("/api/auth/google/callback", origine).toString(),
    scopes: PORTEES,
    state,
  });

  const response = NextResponse.redirect(url);
  response.cookies.set(OAUTH_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: 600, // 10 min : le temps de choisir un compte
  });
  return response;
}
