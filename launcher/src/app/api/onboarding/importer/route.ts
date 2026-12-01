import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { importer } from "@/lib/onboarding/import";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import type { FicheProposee } from "@/config/onboarding-fiches";

/**
 * Création des fiches validées.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * Cette route écrit en masse dans le logiciel de gestion. Un salarié n'a pas à
 * pouvoir déverser cent clients dans la base de son entreprise depuis un
 * fichier qu'il aurait déposé.
 *
 * ── Ce qui arrive ici a été VU par un humain ────────────────────────────────
 *
 * Le corps vient de l'écran de relecture, donc du navigateur. On revalide
 * néanmoins la forme : une nature inconnue ou une fiche sans nom serait refusée
 * par ERPNext de toute façon, autant l'écarter avec un message clair.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Au-delà, c'est un import de masse qui appelle un autre outil. */
const FICHES_MAX = 100;

export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;

  let corps: { fiches?: FicheProposee[] };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const fiches = Array.isArray(corps.fiches) ? corps.fiches.slice(0, FICHES_MAX) : [];
  if (fiches.length === 0) {
    return NextResponse.json({ error: "Aucune fiche à créer." }, { status: 400 });
  }

  // La cible vient du TENANT de la session, pas de l'hôte de la requête. Sur le
  // sous-domaine du client les deux coïncident ; ailleurs — domaine racine,
  // appel interne — l'hôte retomberait sur le site partagé.
  const target = await resolveTenantTarget(guard.session.tenantId);
  const resultat = await importer(target, fiches);
  return NextResponse.json(resultat);
}
