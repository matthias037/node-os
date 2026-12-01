import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { materialiser } from "@/lib/autopilot/moteur";

/**
 * POST /api/internal/autopilot — pose les occurrences dues.
 *
 * ── Pourquoi la matérialisation vit ICI, et pas dans le worker ─────────────
 *
 * ⚠️  `GRANT SELECT, UPDATE ON frappe_sync_queue TO nodeos_worker` : le worker
 *     n'a PAS le droit d'insérer. Une conception qui le ferait replanifier à la
 *     fin de chaque exécution échouerait en « permission denied », et seulement
 *     une fois déployée en production.
 *
 * Cette route tourne sous le rôle applicatif, qui peut écrire. Le worker
 * exécute et rend compte ; il ne planifie jamais.
 *
 * ── Aucun second ordonnanceur ─────────────────────────────────────────────
 *
 * Elle est appelée par la boucle d'exploitation existante, au même titre que la
 * synchronisation Frappe. Le dépôt a déjà tranché contre un mécanisme de tâches
 * planifiées concurrent : « un second endroit où une panne passe inaperçue ».
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  if (!isAdminDbConfigured()) {
    // Explicite, jamais un succès silencieux : sans le rôle d'exploitation, la
    // passe ne voit AUCUNE planification et rien ne se déclencherait — un
    // module entier resterait muet sans que personne ne le sache.
    console.error(
      "[autopilot] DATABASE_URL_ADMIN absent : aucune occurrence n'est posée.",
    );
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  try {
    return NextResponse.json(await materialiser());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[autopilot] matérialisation impossible", err);
    return NextResponse.json({ error: "autopilot_failed", message }, { status: 500 });
  }
}
