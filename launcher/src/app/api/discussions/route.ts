import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { etatInitial } from "@/lib/discussions/depot";
import { acteurDe, repondreErreur } from "@/lib/discussions/http";

/**
 * GET /api/discussions — ce qu'il faut pour ouvrir l'écran : les salons que la
 * personne voit, ses droits dans chacun, les rôles, l'équipe, et le numéro à
 * partir duquel la passerelle reprend.
 *
 * La première ouverture d'une entreprise crée son espace (#general et le rôle
 * « tout le monde ») — voir `assurerEspace`.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;

  try {
    return NextResponse.json(await etatInitial(acteurDe(guard.session)));
  } catch (err) {
    return repondreErreur(err, "état initial");
  }
}
