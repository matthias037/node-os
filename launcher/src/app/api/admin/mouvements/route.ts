import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { calculerMouvements, couvertureHistorique } from "@/lib/admin/instantanes";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/mouvements — Net New MRR, churn, NRR, GRR.
 *
 * Même garde que le reste de /admin : refus par 404, jamais par 403, et
 * inexistante sur un sous-domaine d'entreprise.
 *
 * ── La couverture est rendue MÊME quand le calcul échoue ────────────────────
 *
 * Un historique de trois jours ne permet pas de parler d'un mois. L'écran doit
 * pouvoir dire « je ne sais pas encore » plutôt que d'afficher des zéros, qui se
 * lisent comme « aucun churn » — la plus flatteuse des erreurs.
 */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  if (!isAdminDbConfigured()) {
    return NextResponse.json(
      {
        error: "admin_db_unavailable",
        message:
          "DATABASE_URL_ADMIN absent : ces indicateurs portent sur toutes les entreprises et exigent le rôle de lecture globale.",
      },
      { status: 503 },
    );
  }

  const brut = Number(request.nextUrl.searchParams.get("jours") ?? 30);
  const fenetre = [7, 30, 90].includes(brut) ? brut : 30;

  try {
    const couverture = await couvertureHistorique();
    if (!couverture.dernierJour) {
      return NextResponse.json({ couverture, fenetre, mouvements: null });
    }

    // On compare la DERNIÈRE photo à celle d'il y a `fenetre` jours. Prendre la
    // date du jour comme borne haute rendrait un écran vide tant que la photo du
    // jour n'a pas été prise.
    const fin = couverture.dernierJour;
    const debut = new Date(Date.parse(`${fin}T00:00:00Z`) - fenetre * 86_400_000)
      .toISOString()
      .slice(0, 10);

    // Le début demandé peut précéder le premier jour photographié : on le borne,
    // sinon la comparaison partirait d'un ensemble vide et TOUS les clients
    // apparaîtraient comme des nouveautés.
    const debutReel =
      couverture.premierJour && debut < couverture.premierJour
        ? couverture.premierJour
        : debut;

    return NextResponse.json({
      couverture,
      fenetre,
      /** Vrai quand l'historique ne couvre pas encore la fenêtre demandée. */
      tronquee: debutReel !== debut,
      mouvements: await calculerMouvements(debutReel, fin),
    });
  } catch (error) {
    console.error("[admin] mouvements indisponibles", error);
    return NextResponse.json({ error: "mouvements_indisponibles" }, { status: 500 });
  }
}
