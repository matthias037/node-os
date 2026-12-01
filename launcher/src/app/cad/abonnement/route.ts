import { NextResponse } from "next/server";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * L'abonnement à NØDE IA est retiré (25/11/2026) : l'ancienne adresse mène à la page de NØDE CAD.
 * L'adresse publique du site, pas `request.nextUrl` : derrière Caddy, celle-ci est l'adresse
 * interne du conteneur (https://0.0.0.0:3000).
 */
function versLaPage() {
  return NextResponse.redirect(new URL("/cad#ia", urlPublique()), 303);
}

export const GET = versLaPage;
export const POST = versLaPage;
