import type { NextRequest } from "next/server";
import { terminerSso } from "@/lib/auth/finish-sso";

/**
 * Fin d'une connexion par MOT DE PASSE ouverte depuis l'adresse principale.
 *
 * Quelqu'un se connecte sur `http://<domaine>/login` avec les identifiants de
 * son entreprise. Son mot de passe est vérifié — sur le site de SON entreprise,
 * pas ailleurs — mais la session obtenue ne peut pas être posée depuis l'hôte
 * racine : le cookie `sid` est propre à l'hôte.
 *
 * On le renvoie donc ici, sur le sous-domaine de son espace, avec un ticket à
 * usage unique. Il n'a pas à retaper son mot de passe.
 *
 * ⚠️  Aucun secret ne circule dans l'URL : le ticket n'est pas la session. Il
 *     vit 60 s, ne vaut que sur l'hôte pour lequel il a été émis, et son échange
 *     le détruit dans la même requête SQL.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return terminerSso(request);
}
