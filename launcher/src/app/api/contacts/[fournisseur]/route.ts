import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { retirerCarnet } from "@/lib/contacts/depot";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/contacts/<fournisseur> — la personne a fini de relire son carnet,
 * ou n'en veut plus : il est retiré tout de suite, sans attendre son expiration.
 *
 * Volontairement PAS fermé par le réglage d'ouverture : si l'import était
 * refermé à un espace, ses membres doivent pouvoir retirer ce qu'ils ont lu.
 * Ne touche qu'au carnet de la personne connectée.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const trop = await enforceRateLimit("connecteurs", session.userId);
  if (trop) return trop;

  await retirerCarnet(session.tenantId, session.userId, fournisseur);
  return NextResponse.json({ ok: true });
}
