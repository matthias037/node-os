import { NextResponse, type NextRequest } from "next/server";
import { enregistrerInstantaneDuJour } from "@/lib/admin/instantanes";
import { isAdminDbConfigured } from "@/lib/db/admin";

export const dynamic = "force-dynamic";

/**
 * POST /api/internal/instantanes — photographier les abonnements du jour.
 *
 * ── Pourquoi une tâche, et pourquoi quotidienne ─────────────────────────────
 *
 * `tenants` n'a pas de mémoire : un changement de forfait ou un départ y écrase
 * l'état précédent. Cette photo quotidienne EST l'historique dont dépendent Net
 * New MRR, Quick Ratio, churn, NRR et GRR.
 *
 * ⚠️  Elle ne se rattrape pas. Rejouer le même jour réécrit la même ligne (c'est
 *     idempotent, et c'est voulu), mais un jour révolu sans photo est un trou
 *     définitif. D'où un déclenchement fréquent plutôt que « une fois par
 *     jour » : quatre tentatives valent mieux qu'une, et les trois dernières ne
 *     coûtent rien.
 *
 * ── Sécurité ────────────────────────────────────────────────────────────────
 *
 * Même garde que `/api/internal/frappe-sync` : jeton interne obligatoire, et
 * REFUS (503) s'il n'est pas configuré — jamais une route ouverte. Caddy rend
 * déjà 404 sur `/api/internal/*` venu de l'extérieur ; c'est la seconde barrière.
 *
 * Déclenchement, depuis l'hôte :
 *   curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
 *     http://localhost:8899/api/internal/instantanes
 */

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function POST(request: NextRequest) {
  const expected = process.env.INTERNAL_TASK_TOKEN ?? "";
  if (!expected) {
    console.error(
      "[instantanes] INTERNAL_TASK_TOKEN absent : la tâche est refusée. " +
        "Définir la variable pour l'activer.",
    );
    return NextResponse.json({ error: "task_token_not_configured" }, { status: 503 });
  }

  const provided = request.headers.get("x-internal-token") ?? "";
  if (!constantTimeEquals(provided, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (!isAdminDbConfigured()) {
    // Explicite, et non un succès silencieux : sans le rôle d'exploitation,
    // aucune photo n'est prise et l'historique se troue sans que rien ne le dise.
    console.error(
      "[instantanes] DATABASE_URL_ADMIN absent : aucun instantané n'est écrit.",
    );
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  try {
    const clients = await enregistrerInstantaneDuJour();
    return NextResponse.json({ clients });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[instantanes] échec de l'instantané", err);
    // 500 : le planificateur doit pouvoir alerter. Un jour manqué ne se
    // rattrape pas, donc l'échec ne doit surtout pas passer pour un succès.
    return NextResponse.json({ error: "snapshot_failed", message }, { status: 500 });
  }
}
