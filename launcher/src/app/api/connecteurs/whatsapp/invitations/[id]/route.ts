import { NextResponse, type NextRequest } from "next/server";

import { requireManager } from "@/lib/auth/session";
import { canauxDe } from "@/lib/connecteurs/depot";
import { annulerInvitation, invitationDe } from "@/lib/connecteurs/whatsapp/depot";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const introuvable = () => NextResponse.json({ error: "invitation_introuvable", message: "Cette invitation n'existe plus." }, { status: 404 });

type Contexte = { params: Promise<{ id: string }> };

/**
 * GET — où en est une invitation ? L'écran le demande toutes les quelques
 * secondes pendant que la personne ouvre WhatsApp.
 *
 * ⚠️  AUCUN frein ici, à dessein. Un écran resté ouvert un quart d'heure pose
 *     deux cents fois la question ; un frein finirait par répondre 429, et le
 *     pare-feu du serveur bannit une adresse qui en reçoit quelques-uns — toute
 *     l'entreprise, si elle sort par la même. La route ne lit qu'une ligne.
 */
export async function GET(_request: NextRequest, { params }: Contexte) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { id } = await params;
  if (!UUID.test(id)) return introuvable();

  const invitation = await invitationDe(garde.session.tenantId, id);
  if (!invitation) return introuvable();

  if (invitation.accepteeLe) {
    const canal = invitation.canalId ? ((await canauxDe(garde.session.tenantId)).find((c) => c.id === invitation.canalId) ?? null) : null;
    return NextResponse.json({ etat: "acceptee", canal });
  }
  const echue = new Date(invitation.expireLe).getTime() <= Date.now();
  return NextResponse.json({ etat: echue ? "expiree" : "attente", detail: invitation.detail });
}

/** DELETE — retirer une invitation qui n'a pas servi : son code ne vaut plus rien. */
export async function DELETE(_request: NextRequest, { params }: Contexte) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { id } = await params;
  if (!UUID.test(id)) return introuvable();

  await annulerInvitation(garde.session.tenantId, id);
  return NextResponse.json({ ok: true });
}
