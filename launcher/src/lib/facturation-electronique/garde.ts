import "server-only";

import { NextResponse } from "next/server";

import { planOf } from "@/config/plans";
import { requireManager, requireSession, type Guard, type ServerSession } from "@/lib/auth/session";
import { decisionAcces } from "@/lib/facturation-electronique/ouverture";

/**
 * La garde de toutes les routes de la facturation électronique.
 *
 * ── Les espaces Freemium n'y ont pas accès ──────────────────────────────────
 *
 * Ce n'est pas une restriction commerciale ajoutée par-dessus : un espace
 * Freemium n'a PAS d'ERPNext. Il n'a ni factures de vente à envoyer, ni
 * factures d'achat où ranger ce qu'il recevrait. La garde porte donc sur la
 * fonctionnalité `erp`, celle-là même qui décide de l'installation d'ERPNext —
 * et elle est posée sur CHAQUE route, parce qu'une route s'appelle sans l'écran.
 */
function refusForfait(session: ServerSession): NextResponse {
  return NextResponse.json(
    {
      error: "plan_upgrade_required",
      feature: "erp",
      currentPlan: session.plan,
      currentPlanLabel: planOf(session.plan).labelFr,
      message:
        "La facturation électronique fait partie du module de gestion, absent de votre forfait.",
    },
    { status: 403 },
  );
}

/**
 * L'ouverture progressive (`SUPERPDP_ESPACES`) : un espace hors liste reçoit le
 * même 403 qu'une fonction absente, et ses écrans ne montrent rien.
 */
function refusOuverture(): NextResponse {
  return NextResponse.json(
    { error: "not_available", message: "La facturation électronique n'est pas encore ouverte à votre espace." },
    { status: 403 },
  );
}

function verifier(garde: Guard<ServerSession>): Guard<ServerSession> {
  if (!garde.ok) return garde;
  const decision = decisionAcces(garde.session.plan, garde.session.tenantId);
  if (decision === "forfait") return { ok: false, response: refusForfait(garde.session) };
  if (decision === "ferme") return { ok: false, response: refusOuverture() };
  return garde;
}

/** Toute personne de l'entreprise, si le forfait inclut la gestion. */
export async function exigerGestion(): Promise<Guard<ServerSession>> {
  return verifier(await requireSession());
}

/** Le Dirigeant seul : connecter, déconnecter, relancer. */
export async function exigerDirigeantGestion(): Promise<Guard<ServerSession>> {
  return verifier(await requireManager());
}
