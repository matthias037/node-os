import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { loadAdminOverview } from "@/lib/admin/overview";

/**
 * GET /api/admin/overview — vision globale de l'exploitation.
 *
 * ⚠️  Seul endpoint du launcher qui lise au-delà d'un client. La garde est donc
 *     la PREMIÈRE instruction, avant toute lecture : une inversion de l'ordre
 *     ferait fuiter la réponse à qui n'y a pas droit.
 *
 * Elle refuse par un 404, jamais par un 403 : un 403 confirmerait l'existence de
 * la route à qui la sonde.
 */
export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  if (!isAdminDbConfigured()) {
    return NextResponse.json(
      {
        error: "admin_db_unavailable",
        message:
          "DATABASE_URL_ADMIN absent : le tableau de bord ne peut pas lire " +
          "au-delà d'un seul client. Voir .env.example.",
      },
      { status: 503 },
    );
  }

  try {
    const overview = await loadAdminOverview();
    return NextResponse.json(overview, {
      // Ces chiffres changent en permanence : un cache donnerait une photo
      // périmée sans le dire.
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[admin] agrégation impossible", err);
    return NextResponse.json(
      {
        error: "overview_failed",
        message: "Les indicateurs n'ont pas pu être calculés.",
      },
      { status: 500 },
    );
  }
}
