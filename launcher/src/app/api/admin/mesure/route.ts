import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { chargerMesureProduit } from "@/lib/admin/mesure";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/mesure — tunnel d'inscription et usage des écrans.
 *
 * Même garde que le reste de /admin : refus par 404, jamais par 403, et
 * inexistante sur un sous-domaine d'entreprise.
 */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  if (!isAdminDbConfigured()) {
    return NextResponse.json(
      {
        error: "admin_db_unavailable",
        message:
          "DATABASE_URL_ADMIN absent : la mesure porte sur toutes les entreprises et exige le rôle de lecture globale.",
      },
      { status: 503 },
    );
  }

  // 7, 30 ou 90 jours. Une fenêtre libre inviterait à balayer l'historique
  // jour par jour, ce que l'agrégation quotidienne ne cherche pas à servir.
  const brut = Number(request.nextUrl.searchParams.get("jours") ?? 30);
  const fenetre = [7, 30, 90].includes(brut) ? brut : 30;

  try {
    return NextResponse.json(await chargerMesureProduit(fenetre));
  } catch (error) {
    console.error("[admin] mesure indisponible", error);
    return NextResponse.json({ error: "mesure_indisponible" }, { status: 500 });
  }
}
