import { NextResponse, type NextRequest } from "next/server";
import { getSessionOrNull } from "@/lib/auth/session";
import { enregistrerPouls } from "@/lib/admin/presence-serveur";

export const dynamic = "force-dynamic";

/**
 * POST /api/telemetrie/pouls — un onglet de NØDE OS est ouvert, visible, et
 * quelqu'un s'en sert. Envoyé chaque minute par `components/telemetrie/pouls.tsx`.
 *
 * ── Ce qui est enregistré, et ce qui ne l'est jamais ───────────────────────
 *
 * En base : deux totaux par entreprise et par jour (minutes actives, personnes
 * actives). Pas de nom, pas d'heure. La session sert à savoir de quelle
 * entreprise il s'agit, et à ne pas compter deux fois la même personne — ce
 * second usage reste en mémoire (`lib/admin/presence.ts`).
 */
export async function POST(request: NextRequest) {
  const session = await getSessionOrNull();
  if (!session) return new NextResponse(null, { status: 204 });

  try {
    const corps = (await request.json().catch(() => ({}))) as { actif?: unknown };
    await enregistrerPouls({
      tenantId: session.tenantId,
      utilisateur: session.frappeUser || session.userId,
      actif: corps.actif === true,
    });
  } catch (err) {
    // Silencieux, comme les autres mesures : elle ne doit jamais dégrader l'usage.
    console.error("[telemetrie] pouls non enregistré.", err);
  }

  return new NextResponse(null, { status: 204 });
}
