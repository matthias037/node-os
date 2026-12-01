import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { requireSession } from "@/lib/auth/session";
import { currentRequestSite } from "@/lib/frappe-server";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { lecteurDeSession, LectureFrappeError } from "@/lib/growth/frappe";
import { SERIES, type CleSerie } from "@/lib/tableau/disposition";
import { lireSerie, SerieIndisponible } from "@/lib/tableau/series";

/** Une série de graphique du tableau de bord, lue avec la session de la personne. */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const cle = request.nextUrl.searchParams.get("cle") as CleSerie | null;
  if (!cle || !SERIES.includes(cle)) return NextResponse.json({ error: "Série inconnue." }, { status: 400 });

  const sid = (await cookies()).get("sid")?.value ?? "";
  if (!sid) return NextResponse.json({ error: "Votre session a expiré : reconnectez-vous." }, { status: 401 });

  try {
    const serie = await lireSerie({
      lecteur: lecteurDeSession(frappeBaseUrl(), await currentRequestSite(), sid),
      cle,
      plan: session.plan,
      dirigeant: session.isManager,
      utilisateurFrappe: session.frappeUser,
    });
    return NextResponse.json({ serie }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof SerieIndisponible) return NextResponse.json({ error: err.message }, { status: 403 });
    if (err instanceof LectureFrappeError) return NextResponse.json({ error: "Vos données n'ont pas pu être lues pour le moment." }, { status: 502 });
    throw err;
  }
}
