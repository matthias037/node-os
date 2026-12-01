import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { avancerEtude } from "@/lib/marketseek/moteur";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";
/**
 * Une étape peut durer jusqu'à deux minutes et demie : trois recherches, trois
 * pages lues, un appel à un modèle de niveau « fort » sur une longue entrée.
 * La synthèse, sur huit sections, est la plus longue.
 */
export const maxDuration = 240;

/**
 * Exécute UNE étape de l'étude.
 *
 * Appelée par la fiche tant qu'elle est ouverte ; l'ordonnanceur prend le
 * relais sinon. `verrouillee` n'est pas une erreur : quelqu'un d'autre — un
 * second onglet, l'ordonnanceur — y est déjà, et la fiche n'a qu'à relire.
 */
export async function POST(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  const etat = await avancerEtude(guard.session.tenantId, id);
  if (etat.statut === "introuvable") {
    return NextResponse.json({ error: "Étude introuvable." }, { status: 404 });
  }
  return NextResponse.json(etat, { status: etat.statut === "verrouillee" ? 409 : 200 });
}
