import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { chargerLogiciels, FENETRES_LOGICIELS } from "@/lib/admin/logiciels";

/**
 * GET /api/admin/logiciels?jours=30 — les statistiques de chaque logiciel,
 * et de NØDE CAD avec ses comptes (25/10/2026).
 *
 * Réservée au super-administrateur : un 404 pour tout autre, comme les
 * autres routes de `/api/admin`. ⚠️ Elle rend les ADRESSES des comptes NØDE
 * CAD : rien ne doit l'ouvrir à un autre rôle.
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
          "DATABASE_URL_ADMIN absent : ces statistiques portent sur toutes les entreprises et exigent le rôle de lecture globale.",
      },
      { status: 503 },
    );
  }

  const brut = Number(request.nextUrl.searchParams.get("jours") ?? 30);
  const fenetre = (FENETRES_LOGICIELS as readonly number[]).includes(brut) ? brut : 30;

  try {
    return NextResponse.json(await chargerLogiciels(fenetre), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[admin] statistiques des logiciels indisponibles", error);
    return NextResponse.json({ error: "logiciels_indisponibles" }, { status: 500 });
  }
}
