import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { lireEtude, supprimerEtude } from "@/lib/marketseek/depot";

/** Forme d'un UUID, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }
  const etude = await lireEtude(guard.session.tenantId, id);
  if (!etude) return NextResponse.json({ error: "Étude introuvable." }, { status: 404 });
  return NextResponse.json({ etude }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Supprime — l'auteur, ou le Dirigeant.
 *
 * ⚠️  Pas de remboursement à la suppression : l'étude a été produite, ou elle
 *     est en échec et déjà remboursée. Supprimer une étude en cours l'arrête
 *     sans rembourser — le formulaire le dit avant le clic.
 */
export async function DELETE(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("marketseek");
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }
  const fait = await supprimerEtude(guard.session.tenantId, id, {
    userId: guard.session.userId,
    isManager: guard.session.isManager,
  });
  if (!fait) return NextResponse.json({ error: "Étude introuvable." }, { status: 404 });
  return NextResponse.json({ success: true });
}
