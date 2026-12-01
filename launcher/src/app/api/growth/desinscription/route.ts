import { NextResponse, type NextRequest } from "next/server";
import { lireJeton } from "@/lib/growth/jeton";
import { desinscrire } from "@/lib/growth/depot";

/**
 * « Ne plus recevoir de messages » — le lien porté par chaque message.
 *
 * ── Aucune authentification, et c'est la règle ─────────────────────────────
 *
 * Le jeton EST l'autorisation : il ne permet que de retirer UNE adresse chez
 * UNE entreprise. Exiger un compte rendrait l'opposition plus difficile que
 * la réception — et la seule sortie restante serait « signaler comme
 * indésirable », qui abîme la réputation de la boîte du client.
 *
 * On ne désinscrit PAS sur un GET : un pré-chargeur de liens ou un antivirus
 * de passerelle désinscrirait des gens qui n'ont rien demandé. Le GET envoie
 * vers la page, qui demande confirmation, et la page appelle le POST.
 */

export const dynamic = "force-dynamic";

async function traiter(request: NextRequest): Promise<NextResponse> {
  const lu = lireJeton(request.nextUrl.searchParams.get("j") ?? "");
  if (lu) {
    try {
      await desinscrire(lu.tenantId, lu.email, null);
    } catch (err) {
      console.error("[growth] désinscription impossible", err);
    }
  }
  // Toujours 200 : un « introuvable » permettrait de tester des jetons.
  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest) {
  return traiter(request);
}

export async function DELETE(request: NextRequest) {
  return traiter(request);
}

export async function GET(request: NextRequest) {
  const j = request.nextUrl.searchParams.get("j") ?? "";
  const url = new URL("/growth/desinscription", request.nextUrl.origin);
  if (j) url.searchParams.set("j", j);
  return NextResponse.redirect(url, 302);
}
