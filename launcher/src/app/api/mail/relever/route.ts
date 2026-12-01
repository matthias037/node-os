import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { releverMaintenant } from "@/lib/mail/relever-maintenant";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * POST /api/mail/relever — aller chercher le courrier maintenant.
 *
 * ── Pourquoi une route, et pas un rechargement de la page ───────────────────
 *
 * Recharger `/mail` relit ce que Frappe a DÉJÀ relevé : la page n'a jamais
 * parlé à l'hébergeur du client. Le geste « actualiser » doit donc déclencher
 * une vraie relève IMAP, puis seulement rafraîchir l'écran.
 *
 * ⚠️  La relève est SYNCHRONE chez Frappe et occupe un de ses ouvriers web
 *     pendant quelques secondes (`lib/mail/relever-maintenant.ts` détaille ce
 *     que cela implique, et pourquoi on ne réessaie jamais). D'où la bride par
 *     PERSONNE : douze relèves par tranche de cinq minutes, large pour qui
 *     clique, fermé pour une page qui boucle.
 */

export const dynamic = "force-dynamic";

export async function POST() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;

  const trop = await enforceRateLimit("mailReleve", userId);
  if (trop) return trop;

  try {
    const bilan = await releverMaintenant(tenantId, { userId, isManager });
    return NextResponse.json(bilan);
  } catch (err) {
    // Frappe injoignable, ou le site qui ne répond pas : on le dit. Un échec
    // muet se lirait « aucun nouveau message », ce qui est une autre
    // information — et fausse.
    console.error("[mail-releve] relève impossible", err);
    return NextResponse.json(
      {
        error:
          "La relève n'a pas pu être lancée. Réessayez dans un instant — les messages continuent d'arriver d'eux-mêmes.",
      },
      { status: 502 },
    );
  }
}
