import type { NextRequest } from "next/server";
import { terminerSso } from "@/lib/auth/finish-sso";

/**
 * Fin du trajet SSO Google — s'exécute sur le SOUS-DOMAINE du client.
 *
 * Toute la logique vit dans `lib/auth/finish-sso.ts` : elle n'a rien de propre à
 * Google, et la connexion par mot de passe depuis l'adresse principale s'en sert
 * aussi (cf. `/api/auth/sso/finish`).
 *
 * Cette adresse est CONSERVÉE telle quelle : elle est déjà déclarée dans la
 * console Google et référencée dans le runbook.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return terminerSso(request);
}
