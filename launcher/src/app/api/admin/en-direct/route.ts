import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { enDirect } from "@/lib/admin/presence-serveur";

/**
 * GET /api/admin/en-direct — ce qui se passe en ce moment : personnes avec un
 * onglet de NØDE OS ouvert, et activité du site public. Lu en mémoire, sans
 * base de données ; l'écran le relit toutes les quinze secondes.
 *
 * Réservée au super-administrateur : un 404 pour tout autre, comme les autres
 * routes de `/api/admin`.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  return NextResponse.json(enDirect(), { headers: { "Cache-Control": "no-store" } });
}
