import { NextResponse, type NextRequest } from "next/server";
import { runSyncOnce } from "@/lib/frappe-sync/worker";

/**
 * POST /api/internal/frappe-sync — exécute un passage du worker de retry.
 *
 * ── Pourquoi un endpoint et pas un setInterval ───────────────────────────────
 *
 * Un `setInterval` dans un process Next.js se duplique à chaque instance, meurt
 * sans trace au redéploiement, et n'est pas observable. Un endpoint appelé de
 * l'extérieur est visible dans les logs d'accès, testable au `curl`, et son
 * absence d'exécution se détecte (cf. `/api/health`).
 *
 * ── Authentification ────────────────────────────────────────────────────────
 *
 * Par jeton partagé `INTERNAL_TASK_TOKEN`, comparé en temps constant. Ce n'est
 * pas une route utilisateur : elle ne doit pas être atteignable depuis le
 * navigateur d'un client.
 *
 * ⚠️  Si le jeton n'est pas configuré, la route est REFUSÉE (503) et non ouverte.
 *     Une tâche de fond joignable par tout Internet permettrait de marteler
 *     l'API Frappe.
 *
 * Déclenchement recommandé (toutes les minutes), depuis l'hôte :
 *   curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
 *     http://localhost:8899/api/internal/frappe-sync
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
      "[frappe-sync] INTERNAL_TASK_TOKEN absent : la tâche de fond est refusée. " +
        "Définir la variable pour l'activer.",
    );
    return NextResponse.json({ error: "task_token_not_configured" }, { status: 503 });
  }

  const provided = request.headers.get("x-internal-token") ?? "";
  if (!constantTimeEquals(provided, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const report = await runSyncOnce();
  // 200 même quand des lignes ont échoué : le passage du worker s'est bien
  // déroulé. Le détail est dans le corps, et les abandons définitifs sont
  // journalisés en ALERTE par le worker.
  return NextResponse.json(report);
}
