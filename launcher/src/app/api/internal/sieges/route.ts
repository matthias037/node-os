import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { rattraperSieges } from "@/lib/billing/sieges";

/**
 * POST /api/internal/sieges — recale les abonnements sur les sièges occupés.
 *
 * ── Pourquoi ce filet n'est pas de la prudence, mais une nécessité ─────────
 *
 * `realignerSieges` est appelée après chaque geste — acceptation d'invitation,
 * retrait, réintégration — et elle NE LÈVE JAMAIS. C'est indispensable : un
 * retrait ne doit pas échouer parce que Stripe ne répond pas, sans quoi
 * quelqu'un garderait son accès à cause d'un incident de paiement.
 *
 * ⚠️  Mais ce choix laisse une conséquence en l'air : un échec silencieux laisse
 *     l'abonnement DÉCALÉ, indéfiniment. Le client continue de payer un siège
 *     qu'il a libéré, ou d'en occuper un qui n'est pas facturé, et personne ne
 *     s'en aperçoit — ni lui, ni nous.
 *
 *     Cette route est ce qui rattrape. L'écart maximal devient la cadence de
 *     l'ordonnanceur (six heures) sur une facturation mensuelle : négligeable,
 *     et surtout BORNÉ.
 *
 * ── Elle ne parle qu'à Stripe ──────────────────────────────────────────────
 *
 * La lecture passe par `nodeos_admin`, qui porte BYPASSRLS mais UNIQUEMENT le
 * SELECT. Ce rattrapage ne peut donc modifier aucune donnée de client : son
 * incapacité à écrire est ce qui garantit qu'un défaut ici ne mélangera jamais
 * deux entreprises.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  if (!isAdminDbConfigured()) {
    // Explicite, jamais un succès silencieux : sans le rôle d'exploitation, la
    // liste des abonnements est illisible et RIEN n'est recalé — un écart de
    // facturation resterait alors en place sans que personne ne le sache.
    console.error(
      "[sieges] DATABASE_URL_ADMIN absent : aucun abonnement n'est recalé.",
    );
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  try {
    const bilan = await rattraperSieges();
    return NextResponse.json(bilan);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[sieges] rattrapage impossible", err);
    return NextResponse.json({ error: "seats_sync_failed", message }, { status: 500 });
  }
}
