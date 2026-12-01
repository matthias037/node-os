import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { reglagesVisibilite } from "@/lib/sessions/depot";

/**
 * Les personnes de l'espace, pour désigner le SUJET d'un entretien.
 *
 * ── Pourquoi cette route existe, et ce qu'elle ne rend pas ──────────────────
 *
 * Un entretien a besoin de dire DE QUI il parle : c'est ce qui distingue le
 * salarié qui enregistre son propre entretien annuel — document qui lui reste
 * réservé, y compris vis-à-vis de la direction — du manager qui enregistre
 * celui d'un subordonné.
 *
 * Elle rend le nom et l'identifiant, rien d'autre. Ni l'adresse, ni le rôle : un
 * sélecteur n'a besoin que de cela, et une route qui rend plus que nécessaire
 * finit par servir à autre chose.
 *
 * Le cloisonnement est celui de la RLS — `withTenant` limite à l'entreprise de
 * l'appelant, comme partout ailleurs dans le produit.
 */
export async function GET() {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;

  const membres = await withTenant(guard.session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; full_name: string }>(
      `SELECT id, full_name
         FROM users
        WHERE deactivated_at IS NULL
        ORDER BY full_name ASC`,
    );
    return rows;
  });

  // ── Les réglages EFFECTIFS, dits au salarié ──────────────────────────────
  //
  // Ce n'est pas une fuite, c'est l'inverse : la personne qui enregistre doit
  // savoir qui lira ce qu'elle enregistre. Le taire produisait une fausse
  // promesse — elle cliquait « Moi seul », l'écran le lui confirmait, et la
  // séance partait en « entreprise » parce que le Dirigeant avait imposé la
  // règle.
  const reglages = await reglagesVisibilite(guard.session.tenantId);

  return NextResponse.json({
    collegues: membres.map((m) => ({ id: m.id, nom: m.full_name })),
    reglages: { parType: reglages.parType, imposee: reglages.imposee },
  });
}
