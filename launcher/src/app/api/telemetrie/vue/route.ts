import { NextResponse, type NextRequest } from "next/server";
import { getSessionOrNull } from "@/lib/auth/session";
import { noterVueEcran } from "@/lib/admin/mesure";

export const dynamic = "force-dynamic";

/**
 * POST /api/telemetrie/vue — un écran a été ouvert.
 *
 * ── Ce qui est enregistré, et ce qui ne l'est jamais ───────────────────────
 *
 * Le tenant, le jour, l'application et l'écran. PAS l'utilisateur, pas l'heure.
 * La session sert uniquement à savoir de quelle entreprise il s'agit — son
 * identité n'est ni transmise ni stockée.
 *
 * C'est ce qui sépare une mesure d'usage d'un journal de surveillance des
 * salariés de nos clients. La différence n'est pas dans l'intention : elle est
 * dans le schéma, qui rend l'autre usage impossible.
 */
export async function POST(request: NextRequest) {
  const session = await getSessionOrNull();
  if (!session) return new NextResponse(null, { status: 204 });

  try {
    const corps = (await request.json().catch(() => ({}))) as {
      application?: string;
      ecran?: string;
    };
    const application = (corps.application ?? "").trim().toLowerCase();
    const ecran = (corps.ecran ?? "").trim().toLowerCase();

    // Jeu fermé de caractères : le chemin vient du navigateur, et un écran
    // nommé librement remplirait la table de valeurs fabriquées.
    if (!/^[a-z0-9-]{1,32}$/.test(application)) return new NextResponse(null, { status: 204 });
    if (!/^[a-z0-9/-]{1,64}$/.test(ecran)) return new NextResponse(null, { status: 204 });

    await noterVueEcran({ tenantId: session.tenantId, application, ecran });
  } catch (err) {
    // Silencieux, comme la télémétrie d'inscription : la mesure ne doit jamais
    // dégrader l'usage.
    console.error("[telemetrie] vue non enregistrée.", err);
  }

  return new NextResponse(null, { status: 204 });
}
