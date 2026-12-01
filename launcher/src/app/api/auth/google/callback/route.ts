import { NextResponse, type NextRequest } from "next/server";
import { exchangeGoogleCode, getGoogleCredentials } from "@/lib/oauth/google";
import { OAUTH_STATE_COOKIE, nonceMatches, parseState } from "@/lib/oauth/state";
import { getRequestOrigin } from "@/lib/request-origin";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import {
  creerTicket,
  identitePour,
  ouvrirSessionFrappe,
  purgerTickets,
} from "@/lib/auth/sso-google";
import { marquerVerifieeParFournisseur } from "@/lib/auth/verification-email";
import { COOKIE_PREUVE, porteurDePreuve, reglagesDuPorteur } from "@/lib/auth/porteur-preuve";
import { motifDeRefusFournisseur, noterRefusInscription } from "@/lib/admin/mesure";
import { fournisseurDeLEtat } from "@/lib/comptes-relies/etats";
import { retourDeLiaison } from "@/lib/comptes-relies/retour";

/**
 * Retour de Google — unique pour tous les clients.
 *
 * ── Deux issues, selon l'intention de départ ────────────────────────────────
 *
 *   • inscription → on repart vers le questionnaire, e-mail et nom pré-remplis.
 *     Rien d'autre : créer un espace demande la raison sociale et le forfait,
 *     que Google ne connaît pas.
 *
 *   • connexion   → on retrouve le tenant, on fait ouvrir une session sur SON
 *     site, et on renvoie le navigateur sur son sous-domaine avec un ticket.
 *
 * ── L'e-mail doit être VÉRIFIÉ, pas seulement présent ───────────────────────
 *
 * Un compte Google peut porter une adresse non vérifiée. L'accepter laisserait
 * quelqu'un déclarer l'adresse d'autrui et prendre son espace. On exige donc
 * `verified_email`, et on refuse sinon.
 */
export const dynamic = "force-dynamic";

async function echec(origine: string, action: string, motif: string): Promise<NextResponse> {
  // ⚠️  JOURNALISÉ, sans l'adresse. Un refus muet ne se diagnostique pas : le
  //     client voit « ça ne marche pas », et les journaux ne disent rien. Le
  //     motif seul suffit à savoir quel maillon a cédé.
  console.warn(`[sso] google refusé — ${motif} (${action})`);
  // Compté aussi pour l'écran d'exploitation quand c'est une INSCRIPTION qui
  // échoue là : c'est un visiteur perdu, pas un client qui se trompe de compte.
  if (action === "inscription") await noterRefusInscription("fournisseur", motifDeRefusFournisseur(motif));
  const retour = new URL(action === "inscription" ? "/register" : "/login", origine);
  retour.searchParams.set("erreur", motif);
  return NextResponse.redirect(retour);
}

export async function GET(request: NextRequest) {
  const origine = getRequestOrigin(request);

  // Le code d'autorisation est à usage unique, mais rien n'empêche de marteler
  // cette route avec des codes inventés. Même plafond que la connexion.
  const limite = await enforceRateLimit("login", callerIp(request));
  if (limite) return limite;

  const code = request.nextUrl.searchParams.get("code");
  const stateBrut = request.nextUrl.searchParams.get("state");
  const refus = request.nextUrl.searchParams.get("error");

  // ── Un autre parcours revient à la même adresse ───────────────────────────
  //
  // Relier son compte Google (pour y écrire ses échéances) repart chez Google
  // avec la SEULE adresse de retour déclarée dans sa console : celle-ci. C'est
  // l'état qui distingue les deux parcours — un préfixe que l'état de la
  // connexion, du JSON en base64, ne peut pas porter.
  //
  // ⚠️  AVANT tout le reste, et sans rien partager avec la suite : ce parcours-là
  //     n'ouvre aucune session, et la connexion ne doit jamais accepter un état
  //     qui n'est pas le sien.
  if (stateBrut && fournisseurDeLEtat(stateBrut) === "google") return retourDeLiaison(request, "google", stateBrut);

  const state = stateBrut ? parseState(stateBrut) : null;
  const action = state?.c === "auth:inscription" ? "inscription" : "connexion";

  // L'utilisateur a cliqué « Annuler » sur l'écran Google : ce n'est pas une
  // erreur, on le ramène simplement d'où il vient.
  if (refus) {
    if (action === "inscription") await noterRefusInscription("fournisseur", "annule");
    return NextResponse.redirect(
      new URL(action === "inscription" ? "/register" : "/login", origine),
    );
  }

  if (!code || !state) return echec(origine, action, "google_reponse_invalide");

  // Anti-CSRF : le nonce du state doit correspondre au cookie posé au départ.
  const cookieNonce = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!cookieNonce || !nonceMatches(state.n, cookieNonce)) {
    return echec(origine, action, "google_etat_invalide");
  }

  const creds = await getGoogleCredentials();
  if (!creds) return echec(origine, action, "google_indisponible");

  let email: string;
  let nomComplet: string | null = null;
  try {
    const jetons = await exchangeGoogleCode({
      code,
      redirectUri: new URL("/api/auth/google/callback", origine).toString(),
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
    });

    // `exchangeGoogleCode` ne rend que l'e-mail : on redemande le profil pour
    // obtenir `verified_email` et le nom, que le questionnaire pré-remplit.
    const profil = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${jetons.accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const p = (await profil.json().catch(() => null)) as {
      email?: string;
      verified_email?: boolean;
      name?: string;
    } | null;

    if (!p?.email || p.verified_email !== true) {
      return echec(origine, action, "google_email_non_verifie");
    }
    email = p.email.trim().toLowerCase();
    nomComplet = p.name?.trim() || null;
  } catch (err) {
    console.error("[sso] échange Google impossible", err);
    return echec(origine, action, "google_echange_impossible");
  }

  // ── Inscription : on pré-remplit, on ne crée rien ─────────────────────────
  if (action === "inscription") {
    // ⚠️  La PREUVE est déposée ici, en base, et pas dans l'URL.
    //
    //     L'adresse voyage ensuite en paramètre pour pré-remplir le formulaire —
    //     c'est un confort d'affichage, et rien de plus. Tant que la preuve
    //     n'était pas côté serveur, ouvrir `/register?via=google&email=…`
    //     suffisait à obtenir le badge « vérifiée par Google » et l'inscription
    //     qui va avec, pour une adresse qu'on ne possède pas.
    //
    //     À ce point du code, Google a confirmé `verified_email: true` (contrôlé
    //     plus haut) : l'adresse est réellement prouvée.
    await marquerVerifieeParFournisseur(email);

    const vers = new URL("/register", origine);
    vers.searchParams.set("email", email);
    if (nomComplet) vers.searchParams.set("nom", nomComplet);
    vers.searchParams.set("via", "google");
    const reponse = NextResponse.redirect(vers);
    reponse.cookies.delete(OAUTH_STATE_COOKIE);
    // La preuve vaut pour l'adresse ; ce témoin dit dans QUEL navigateur elle a
    // été obtenue, et l'inscription l'exige (`lib/auth/porteur-preuve`).
    const porteur = porteurDePreuve(email, new Date());
    if (porteur) reponse.cookies.set(COOKIE_PREUVE, porteur, reglagesDuPorteur());
    return reponse;
  }

  // ── Connexion : retrouver l'espace, puis y ouvrir la session ─────────────
  const identite = await identitePour(email);
  if (!identite) {
    // Compte inconnu. On ne le dit pas autrement que par un motif générique :
    // un message distinct permettrait d'énumérer les adresses inscrites.
    return echec(origine, "connexion", "compte_inconnu");
  }

  try {
    const { sid } = await ouvrirSessionFrappe(identite, email);
    await purgerTickets();
    const ticket = await creerTicket({
      tenantId: identite.tenantId,
      frappeSite: identite.frappeSite,
      sid,
      email,
    });

    const vers = new URL(
      tenantUrl(identite.frappeSite, "/api/auth/google/finish"),
    );
    vers.searchParams.set("ticket", ticket);

    const reponse = NextResponse.redirect(vers);
    reponse.cookies.delete(OAUTH_STATE_COOKIE);
    return reponse;
  } catch (err) {
    console.error(`[sso] ouverture de session impossible pour ${identite.frappeSite}`, err);
    return echec(origine, "connexion", "session_impossible");
  }
}
