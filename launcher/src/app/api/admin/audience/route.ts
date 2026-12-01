import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { chargerAudience } from "@/lib/admin/audience";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/audience — fréquentation des pages publiques.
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
          "DATABASE_URL_ADMIN absent : la fréquentation porte sur tout le site et exige le rôle de lecture globale.",
      },
      { status: 503 },
    );
  }

  const brut = Number(request.nextUrl.searchParams.get("jours") ?? 30);
  const fenetre = [7, 30, 90, 365].includes(brut) ? brut : 30;

  try {
    return NextResponse.json(await chargerAudience(fenetre));
  } catch (error) {
    console.error("[admin] audience indisponible", error);
    return NextResponse.json({ error: "audience_indisponible" }, { status: 500 });
  }
}
