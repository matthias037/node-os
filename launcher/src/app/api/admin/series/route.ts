import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { chargerSeries, FENETRES_SERIES } from "@/lib/admin/series";

/**
 * GET /api/admin/series?jours=30 — les séries par jour de l'exploitation
 * (inscriptions, revenu photographié, coût IA, écrans ouverts, tickets).
 *
 * Réservée au super-administrateur : un 404 pour tout autre, comme les
 * autres routes de `/api/admin`.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  if (!isAdminDbConfigured()) {
    return NextResponse.json(
      {
        error: "admin_db_unavailable",
        message:
          "DATABASE_URL_ADMIN absent : ces séries portent sur toutes les entreprises et exigent le rôle de lecture globale.",
      },
      { status: 503 },
    );
  }

  const brut = Number(request.nextUrl.searchParams.get("jours") ?? 30);
  const fenetre = (FENETRES_SERIES as readonly number[]).includes(brut) ? brut : 30;

  try {
    return NextResponse.json(await chargerSeries(fenetre), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[admin] séries indisponibles", error);
    return NextResponse.json({ error: "series_indisponibles" }, { status: 500 });
  }
}
