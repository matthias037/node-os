import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { conversationDe } from "@/lib/atelier/depot";
import { arreterTravail } from "@/lib/atelier/arret";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Le bouton « Arrêter » : arrête le travail en cours de cette conversation.
 *
 * Rien ne s'exécute ici. Le signal est donné (`arret.ts`) ; la boucle s'arrête
 * à son prochain point d'arrêt — l'outil en cours va au bout, l'appel au modèle
 * est coupé et son tour rendu — puis le flux encore ouvert dit « arrêté ».
 *
 * `{ arrete: false }` : aucun travail de cette conversation ne tourne ici —
 * déjà fini, ou servi par un autre processus. Le navigateur coupe alors sa
 * propre connexion, ce qui arrête aussi la boucle.
 */

export const dynamic = "force-dynamic";

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }

  return NextResponse.json({ arrete: arreterTravail(session.tenantId, id) });
}
