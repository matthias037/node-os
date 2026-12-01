import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { currentRequestSite } from "@/lib/frappe-server";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { loadDashboard } from "@/lib/dashboard/metrics";

/**
 * GET /api/dashboard — indicateurs réels de l'espace.
 *
 * ── Pourquoi le forfait et le rôle sont résolus ICI ─────────────────────────
 *
 * `requireSession()` les lit en base, côté serveur. Les recevoir du client
 * permettrait à n'importe qui d'annoncer « je suis Dirigeant en Pro Business »
 * et d'obtenir les chiffres correspondants — c'est exactement l'inversion que
 * l'audit avait relevée sur les anciennes routes.
 *
 * Les lectures Frappe portent la session de l'appelant : un employé ne compte
 * que ce que ses permissions lui laissent voir, sans qu'aucun filtre applicatif
 * n'ait à le garantir.
 */
export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  const sid = (await cookies()).get("sid")?.value ?? "";
  if (!sid) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const payload = await loadDashboard(
      guard.session,
      frappeBaseUrl(),
      await currentRequestSite(),
      sid,
    );
    return NextResponse.json(payload, {
      // Ces chiffres changent en continu : un cache donnerait une photo périmée
      // sans le dire.
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[dashboard] calcul impossible", err);
    return NextResponse.json(
      { error: "dashboard_failed", message: "Indicateurs indisponibles." },
      { status: 500 },
    );
  }
}
