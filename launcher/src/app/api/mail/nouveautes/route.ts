import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { nouveautesDesBoites } from "@/lib/mail/vus";

/**
 * GET /api/mail/nouveautes — la PASTILLE : combien de messages sont arrivés
 * depuis le dernier passage de cette personne, et dans quelle boîte.
 *
 * ── Elle compte, et ne retient rien ─────────────────────────────────────────
 *
 * C'est l'écran `/mail` qui fait avancer le repère, en affichant la liste.
 * Compter n'est pas lire : si cette route posait le repère, la tuile du
 * launcher éteindrait la pastille sans que personne n'ait ouvert un message.
 *
 * (Elle pose en revanche le repère MANQUANT d'une boîte jamais vue, à l'heure
 * courante : c'est ce qui fait qu'une boîte découverte annonce zéro et non
 * « 854 nouveaux ». Voir `lib/mail/vus.ts`.)
 *
 * ── Une panne ne se montre pas ──────────────────────────────────────────────
 *
 * 503, et l'écran garde sa dernière valeur. Rendre `{total: 0}` dirait « rien
 * de nouveau » — une affirmation — alors qu'on ne sait pas. Même règle que la
 * pastille des marchés publics.
 *
 * Non bridée, comme elle : l'écran l'appelle à l'ouverture puis au plus une
 * fois par minute tant qu'il est SOUS LES YEUX, et le coût est une requête en
 * base plus un `get_count` par boîte — rien qui touche l'hébergeur du client.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;

  try {
    return NextResponse.json(await nouveautesDesBoites(tenantId, { userId, isManager }));
  } catch (err) {
    console.error("[mail-nouveautes] décompte indisponible", err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
