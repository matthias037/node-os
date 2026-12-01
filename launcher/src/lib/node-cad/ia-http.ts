import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { compteDuJeton, type CompteNodeCad } from "@/lib/node-cad/compte";
import { accesIa, consoDuMois, depassement, type Formule } from "@/lib/node-cad/ia";
import { enforceRateLimit } from "@/lib/rate-limit";
import { enregistrerActiviteCad } from "@/lib/admin/presence-serveur";

/**
 * Ce que les routes `/api/cad/ia/…` partagent : l'erreur au format que
 * l'application lit (`{ error: { message, code } }`, celui des API compatibles
 * OpenAI), et les trois contrôles d'une requête — le jeton, l'abonnement ou
 * l'essai, le plafond du mois.
 */
export function erreurIa(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { message, code, type: code } }, { status });
}

/** Le compte du jeton, ou la réponse 401 à rendre. */
export async function exigerCompte(request: NextRequest): Promise<CompteNodeCad | NextResponse> {
  const compte = await compteDuJeton(request.headers.get("authorization"), new Date());
  if (!compte) {
    return erreurIa(
      401,
      "connexion_requise",
      "Connectez NØDE CAD à votre compte NØDE (Préférences > IA) pour utiliser NØDE IA.",
    );
  }
  // Le « NØDE CAD en ce moment » de /admin : en mémoire seulement.
  enregistrerActiviteCad(compte.id);
  return compte;
}

/**
 * Le compte, s'il a droit à NØDE IA et qu'il lui reste de quoi répondre — ou
 * la réponse à rendre (401, 402, 429). `ocr` : la requête lit un document.
 */
export async function exigerAcces(
  request: NextRequest,
  ocr = false,
): Promise<{ compte: CompteNodeCad; formule: Formule } | NextResponse> {
  const compte = await exigerCompte(request);
  if (compte instanceof NextResponse) return compte;
  // Une boucle d'outils fait plusieurs appels par question : le seau `ai`
  // (60 par minute) laisse travailler et arrête un script qui s'emballe.
  const limite = await enforceRateLimit("ai", `node-cad:${compte.id}`);
  if (limite) return erreurIa(429, "trop_rapide", "Trop de demandes à la suite. Réessayez dans une minute.");
  const maintenant = new Date();
  const acces = accesIa(compte, maintenant);
  if (!acces.ouvert || !acces.formule) {
    return erreurIa(402, "abonnement_requis", acces.raison ?? "NØDE IA demande un abonnement.");
  }
  const plein = depassement(await consoDuMois(compte.id, maintenant), acces.formule, ocr);
  if (plein) return erreurIa(402, "plafond_atteint", plein);
  return { compte, formule: acces.formule };
}
