import { NextResponse, type NextRequest } from "next/server";
import { buildMicrosoftAuthUrl, getMicrosoftCredentials } from "@/lib/oauth/microsoft";
import { OAUTH_STATE_COOKIE, createState } from "@/lib/oauth/state";
import { departSurLeBonHote, getRequestOrigin } from "@/lib/request-origin";

/**
 * Départ du parcours Microsoft — strictement calqué sur celui de Google.
 *
 * ── Portées minimales ───────────────────────────────────────────────────────
 *
 * `openid email profile` et rien d'autre. On ne demande NI `User.Read`, NI
 * l'accès au calendrier, NI à la boîte mail : se connecter n'exige que de
 * savoir qui l'on est. Les connecteurs Microsoft 365 — s'ils arrivent un jour —
 * demanderont leurs propres portées, à leur propre moment, quand le client
 * saura pourquoi.
 *
 * ⚠️  Le cookie de nonce est PARTAGÉ avec le parcours Google
 *     (`OAUTH_STATE_COOKIE`). C'est sans risque : un seul parcours est en cours
 *     à la fois, et le nonce est comparé en temps constant au retour. Le
 *     fournisseur, lui, est déterminé par l'adresse de retour, pas par le
 *     cookie.
 */
export const dynamic = "force-dynamic";

const PORTEES = ["openid", "email", "profile"];

export async function GET(request: NextRequest) {
  const action =
    request.nextUrl.searchParams.get("action") === "inscription"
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

  const creds = getMicrosoftCredentials();
  if (!creds) {
    // Identifiants absents : on revient avec un motif, plutôt que d'envoyer
    // l'utilisateur sur un écran Microsoft qui échouerait après consentement.
    retour.searchParams.set("erreur", "microsoft_indisponible");
    return NextResponse.redirect(retour);
  }

  const { state, nonce } = createState(`auth:${action}`);

  const url = buildMicrosoftAuthUrl({
    clientId: creds.clientId,
    redirectUri: new URL("/api/auth/microsoft/callback", origine).toString(),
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
