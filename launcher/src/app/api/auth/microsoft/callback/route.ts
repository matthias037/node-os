import { NextResponse, type NextRequest } from "next/server";
import {
  TENANT_COMPTES_PERSONNELS,
  echangerCodeMicrosoft,
  getMicrosoftCredentials,
} from "@/lib/oauth/microsoft";
import { OAUTH_STATE_COOKIE, nonceMatches, parseState } from "@/lib/oauth/state";
import { fournisseurDeLEtat } from "@/lib/comptes-relies/etats";
import { retourDeLiaison } from "@/lib/comptes-relies/retour";
import { estUnEtatDApprobation } from "@/lib/microsoft365/approbation";
import { retourDApprobation } from "@/lib/microsoft365/retour";
import { getRequestOrigin } from "@/lib/request-origin";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { marquerVerifieeParFournisseur } from "@/lib/auth/verification-email";
import { COOKIE_PREUVE, porteurDePreuve, reglagesDuPorteur } from "@/lib/auth/porteur-preuve";
import { motifDeRefusFournisseur, noterRefusInscription } from "@/lib/admin/mesure";
import {
  creerTicket,
  identitePour,
  ouvrirSessionFrappe,
  purgerTickets,
} from "@/lib/auth/sso-google";

/**
 * Retour de Microsoft — unique pour tous les clients.
 *
 * Même structure que le retour Google, aux deux différences près décrites
 * ci-dessous. Le point d'arrivée sur le sous-domaine, lui, est PARTAGÉ :
 * `/api/auth/sso/finish` échange le ticket contre le cookie, quel que soit le
 * fournisseur.
 *
 * ── Différence 1 — il n'existe pas de `verified_email` ─────────────────────
 *
 * Google donne un booléen ; Microsoft avertit que sa revendication `email`
 * « n'est pas garantie vérifiée ». Le contrôle équivalent est structurel :
 *
 *   • l'autorité utilisée est `organizations` (cf. `lib/oauth/microsoft.ts`),
 *     qui exclut les comptes personnels ;
 *   • on exige ici un `tid` présent ET différent de l'annuaire des comptes
 *     personnels — ceinture et bretelles, au cas où l'un passerait quand même.
 *
 * Un compte professionnel appartient à un annuaire Entra, et un domaine ne s'y
 * ajoute qu'après preuve de propriété DNS : l'adresse est donc adossée à un
 * domaine vérifié par Microsoft.
 *
 * ── Différence 2 — l'identité vient du JETON, pas d'un appel supplémentaire ─
 *
 * Google impose un second appel à `userinfo` pour obtenir `verified_email`.
 * Microsoft place tout ce qu'il nous faut dans le jeton d'identité : un aller
 * de moins, et aucune portée Graph à demander.
 */
export const dynamic = "force-dynamic";

async function echec(origine: string, action: string, motif: string): Promise<NextResponse> {
  // Compté pour l'écran d'exploitation quand c'est une INSCRIPTION qui échoue
  // là : un visiteur perdu, pas un client qui se trompe de compte.
  if (action === "inscription") await noterRefusInscription("fournisseur", motifDeRefusFournisseur(motif));
  const retour = new URL(action === "inscription" ? "/register" : "/login", origine);
  retour.searchParams.set("erreur", motif);
  return NextResponse.redirect(retour);
}

export async function GET(request: NextRequest) {
  const origine = getRequestOrigin(request);

  // Le code est à usage unique, mais rien n'empêche de marteler cette route
  // avec des codes inventés. Même plafond que la connexion.
  const limite = await enforceRateLimit("login", callerIp(request));
  if (limite) return limite;

  const code = request.nextUrl.searchParams.get("code");
  const stateBrut = request.nextUrl.searchParams.get("state");
  const refus = request.nextUrl.searchParams.get("error");

  // ── Un autre parcours revient à la même adresse ───────────────────────────
  //
  // Relier son compte Microsoft 365 (agenda Outlook) et faire approuver NØDE OS
  // par un administrateur repartent chez Microsoft avec la SEULE adresse de
  // retour déclarée dans le portail Entra : celle-ci. C'est l'état qui les
  // distingue — un préfixe que l'état de la connexion, du JSON en base64, ne
  // peut pas porter.
  //
  // ⚠️  AVANT tout le reste, et sans rien partager avec la suite : ce parcours-là
  //     n'ouvre aucune session, et la connexion ne doit jamais accepter un état
  //     qui n'est pas le sien.
  if (stateBrut && estUnEtatDApprobation(stateBrut)) return retourDApprobation(request, stateBrut);
  if (stateBrut && fournisseurDeLEtat(stateBrut) === "microsoft") return retourDeLiaison(request, "microsoft", stateBrut);

  const state = stateBrut ? parseState(stateBrut) : null;
  const action = state?.c === "auth:inscription" ? "inscription" : "connexion";

  // L'utilisateur a annulé sur l'écran Microsoft : ce n'est pas une erreur.
  if (refus) {
    if (action === "inscription") await noterRefusInscription("fournisseur", "annule");
    return NextResponse.redirect(
      new URL(action === "inscription" ? "/register" : "/login", origine),
    );
  }

  if (!code || !state) return echec(origine, action, "microsoft_reponse_invalide");

  // Anti-CSRF : le nonce du state doit correspondre au cookie posé au départ.
  const cookieNonce = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!cookieNonce || !nonceMatches(state.n, cookieNonce)) {
    return echec(origine, action, "microsoft_etat_invalide");
  }

  const creds = getMicrosoftCredentials();
  if (!creds) return echec(origine, action, "microsoft_indisponible");

  let email: string;
  let nomComplet: string | null = null;
  try {
    const identiteMs = await echangerCodeMicrosoft({
      code,
      redirectUri: new URL("/api/auth/microsoft/callback", origine).toString(),
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
    });

    // ⚠️  Le contrôle qui remplace `verified_email`. Ne pas l'assouplir : sans
    //     lui, un compte personnel dont l'adresse n'appartient à personne
    //     pourrait ouvrir la session d'un utilisateur existant.
    if (
      !identiteMs.tenantId ||
      identiteMs.tenantId === TENANT_COMPTES_PERSONNELS
    ) {
      return echec(origine, action, "microsoft_compte_personnel");
    }

    // ⚠️  Microsoft dit lui-même, quand on le lui demande, que le propriétaire
    //     du domaine de cette adresse n'est PAS vérifié : n'importe quel
    //     administrateur d'annuaire peut régler une telle adresse. Elle n'ouvre
    //     ni la session de quelqu'un, ni une inscription à son nom.
    if (identiteMs.domaineVerifie === false) {
      return echec(origine, action, "microsoft_email_non_verifie");
    }

    email = identiteMs.email;
    nomComplet = identiteMs.nomComplet;
  } catch (err) {
    console.error("[sso-microsoft] échange impossible", err);
    return echec(origine, action, "microsoft_echange_impossible");
  }

  // ── Inscription : on pré-remplit, on ne crée rien ─────────────────────────
  if (action === "inscription") {
    // ⚠️  La PREUVE est déposée ici, en base — comme au retour de Google.
    //
    //     Elle manquait (constaté le 11/10/2026) : l'écran affichait « adresse
    //     vérifiée par Microsoft », la personne remplissait son formulaire, et
    //     `/api/auth/register` lui répondait « cette adresse n'a pas été
    //     vérifiée ». Aucune inscription par Microsoft ne pouvait aboutir.
    //
    //     À ce point du code, l'adresse vient d'un compte professionnel (ni
    //     compte personnel, ni domaine que Microsoft dit non vérifié) : c'est le
    //     même degré de preuve que celui qui ouvre déjà une session.
    await marquerVerifieeParFournisseur(email);

    const vers = new URL("/register", origine);
    vers.searchParams.set("email", email);
    if (nomComplet) vers.searchParams.set("nom", nomComplet);
    vers.searchParams.set("via", "microsoft");
    const reponse = NextResponse.redirect(vers);
    reponse.cookies.delete(OAUTH_STATE_COOKIE);
    // Le témoin qui attache la preuve à CE navigateur (`lib/auth/porteur-preuve`).
    const porteur = porteurDePreuve(email, new Date());
    if (porteur) reponse.cookies.set(COOKIE_PREUVE, porteur, reglagesDuPorteur());
    return reponse;
  }

  // ── Connexion : retrouver l'espace, puis y ouvrir la session ─────────────
  const identite = await identitePour(email);
  if (!identite) {
    // Motif générique : un message distinct permettrait d'énumérer les adresses
    // inscrites, et sous quel nom d'entreprise.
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

    // Point d'arrivée GÉNÉRIQUE, partagé avec la connexion par mot de passe.
    // Microsoft n'a pas besoin de sa propre adresse de fin : seule celle du
    // CALLBACK est déclarée dans la console Microsoft.
    const vers = new URL(tenantUrl(identite.frappeSite, "/api/auth/sso/finish"));
    vers.searchParams.set("ticket", ticket);

    const reponse = NextResponse.redirect(vers);
    reponse.cookies.delete(OAUTH_STATE_COOKIE);
    return reponse;
  } catch (err) {
    console.error(
      `[sso-microsoft] ouverture de session impossible pour ${identite.frappeSite}`,
      err,
    );
    return echec(origine, "connexion", "session_impossible");
  }
}
