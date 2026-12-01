import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { consommerTicket } from "@/lib/auth/sso-google";
import { currentRequestSite } from "@/lib/frappe-server";

/**
 * Pose la session sur le SOUS-DOMAINE du client, contre un ticket.
 *
 * ── Pourquoi ce détour existe ───────────────────────────────────────────────
 *
 * Le cookie `sid` de Frappe est posé sans attribut `Domain` : il est donc propre
 * à l'hôte qui l'a émis. Une session ouverte depuis l'adresse principale ne
 * serait jamais renvoyée à `<entreprise>.<domaine>`, et l'utilisateur se
 * retrouverait déconnecté au premier écran.
 *
 * Il faut donc un porteur qui traverse la frontière d'hôte sans être un cookie :
 * c'est le ticket. Il vit 60 s, ne sert qu'une fois, et son échange détruit la
 * ligne dans la même requête SQL.
 *
 * ── Deux parcours, un seul point d'arrivée ──────────────────────────────────
 *
 * Cette fonction était écrite dans la route du retour Google. Elle n'a pourtant
 * rien de propre à Google : elle échange un ticket contre un cookie. La
 * connexion par mot de passe depuis l'adresse principale en a exactement le même
 * besoin — le mot de passe est vérifié sur le site du client, mais la session
 * obtenue ne peut pas être posée depuis l'hôte racine.
 *
 * Elle vit donc ici, et les deux routes l'appellent.
 */

/**
 * Origine PUBLIQUE de la requête.
 *
 * Ni `request.nextUrl.origin` — qui vaut `http://0.0.0.0:3000`, l'adresse
 * interne du conteneur, et enverrait le client dans le vide — ni
 * `getRequestOrigin`, qui privilégie l'URL configurée de l'application, donc
 * l'adresse PRINCIPALE. Ici on est sur le sous-domaine du client, et c'est
 * exactement là qu'il faut le renvoyer.
 */
export function originePublique(request: NextRequest): string {
  const hote =
    request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const protocole =
    request.headers.get("x-forwarded-proto") ||
    request.nextUrl.protocol.replace(":", "");
  return hote ? `${protocole}://${hote}` : request.nextUrl.origin;
}

export async function terminerSso(request: NextRequest): Promise<NextResponse> {
  const ticket = request.nextUrl.searchParams.get("ticket") ?? "";
  const origine = originePublique(request);
  const accueil = new URL("/apps", origine);
  const connexion = new URL("/login", origine);

  const echange = await consommerTicket(ticket);
  if (!echange) {
    // Expiré, déjà utilisé, ou inventé. Un seul message : distinguer les cas
    // renseignerait qui cherche à en deviner un.
    connexion.searchParams.set("erreur", "sso_expire");
    return NextResponse.redirect(connexion);
  }

  // ── Le ticket est vérifié contre l'hôte ───────────────────────────────────
  //
  // Un ticket émis pour `client-a` présenté sur `client-b` est refusé. Le cookie
  // n'y vaudrait rien de toute façon, mais l'échec doit être franc et non
  // silencieux.
  const siteDemande = await currentRequestSite();
  if (siteDemande && siteDemande !== echange.frappeSite) {
    console.warn(
      `[sso] ticket de ${echange.frappeSite} présenté sur ${siteDemande}`,
    );
    connexion.searchParams.set("erreur", "sso_hote_invalide");
    return NextResponse.redirect(connexion);
  }

  const reponse = NextResponse.redirect(accueil);
  // Mêmes attributs que le cookie posé par Frappe lors d'une connexion par mot
  // de passe : pas de `Domain`, pour qu'il reste propre à ce sous-domaine.
  reponse.cookies.set("sid", echange.sid, {
    httpOnly: true,
    secure: origine.startsWith("https:"),
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 3600,
  });
  return reponse;
}
