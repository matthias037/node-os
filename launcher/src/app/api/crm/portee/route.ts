import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { createurQuiGarde, porteeCrm, type MaPortee } from "@/lib/crm/commercial";
import { withTenant } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/portee — ce que la personne connectée voit du CRM, et qui
 * devient le commercial de ce qu'elle crée (`lib/crm/commercial.ts`).
 *
 * L'écran s'en sert pour trois choses : poser le commercial d'une piste ou
 * d'une affaire à sa création, le montrer prérempli dans le formulaire, et
 * dire à un Commercial dont la liste est vide POURQUOI elle l'est.
 *
 * ── Rien ne vient du navigateur ─────────────────────────────────────────────
 *
 * La personne et son entreprise viennent de la session ; son rôle sur le CRM
 * est lu en base, sous le cloisonnement de l'entreprise. Aucun paramètre n'est
 * lu : on ne demande pas la portée d'un collègue.
 *
 * ── Sans bride, comme `/api/crm/champs` ─────────────────────────────────────
 *
 * Appelée à l'ouverture d'un formulaire du CRM ; un 429 y ferait bannir
 * l'adresse d'une personne qui travaille normalement. Elle coûte une lecture
 * indexée, et le Dirigeant n'en coûte aucune.
 *
 * ⚠️  Ce n'est PAS une frontière : elle décrit ce que Frappe applique, elle ne
 *     l'applique pas. Un navigateur qui mentirait sur sa réponse n'y gagnerait
 *     rien — c'est le rôle Frappe qui ouvre ou refuse une piste.
 */
export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  try {
    const roleCrm = session.isManager
      ? null
      : await withTenant(session.tenantId, async (tx) => {
          const lu = await tx.query<{ frappe_role: string }>(
            "SELECT frappe_role FROM user_app_roles WHERE user_id = $1 AND app_key = 'crm'",
            [session.userId],
          );
          return lu.rows[0]?.frappe_role ?? null;
        });

    const reponse: MaPortee = {
      createur: createurQuiGarde({ dirigeant: session.isManager, adresse: session.frappeUser }),
      portee: porteeCrm(session.isManager, roleCrm),
    };
    return NextResponse.json(reponse);
  } catch (err) {
    // Un échec se DIT : l'écran refuse alors de créer une piste qu'un
    // Commercial perdrait de vue, plutôt que de la créer sans commercial.
    console.error(`[crm] tenant ${session.tenantId} — portée illisible`, err);
    return NextResponse.json({ error: "portee_illisible" }, { status: 503 });
  }
}
