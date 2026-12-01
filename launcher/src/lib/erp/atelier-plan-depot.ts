import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { ecrirePlanDAtelier, lirePlanDAtelier, type PlanDAtelier } from "@/lib/erp/plan-atelier";

/**
 * Le plan de l'atelier en 3D, en base (`atelier_plans`, migration 086).
 *
 * Une ligne par entreprise qui a enregistré un plan ; aucune pour les autres,
 * qui voient un plan par défaut. Tout ce qui entre ou sort est relu par
 * `lirePlanDAtelier` : borné, jamais refusé pour une valeur absurde.
 */

export interface PlanEnregistre {
  plan: PlanDAtelier | null;
  version: number;
}

export async function lirePlanEnregistre(tenantId: string): Promise<PlanEnregistre> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: unknown; version: number }>(
      `SELECT plan, version FROM atelier_plans WHERE tenant_id = $1`,
      [tenantId],
    );
    const r = rows[0];
    return r ? { plan: lirePlanDAtelier(r.plan), version: r.version } : { plan: null, version: 0 };
  });
}

/**
 * Enregistre le plan SI la version lue est toujours la bonne : un plan
 * enregistré entre-temps par quelqu'un d'autre n'est pas écrasé (`conflit`).
 */
export async function enregistrerPlan(
  tenantId: string,
  plan: PlanDAtelier,
  versionLue: number,
): Promise<{ ok: true; version: number } | { ok: false; conflit: true; version: number }> {
  const propre = lirePlanDAtelier(plan)!;
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ version: number }>(`SELECT version FROM atelier_plans WHERE tenant_id = $1 FOR UPDATE`, [tenantId]);
    const actuelle = rows[0]?.version ?? 0;
    if (actuelle !== versionLue) return { ok: false as const, conflit: true as const, version: actuelle };
    const suivante = actuelle + 1;
    await tx.query(
      `INSERT INTO atelier_plans (tenant_id, plan, version, modifie_le)
       VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (tenant_id) DO UPDATE SET plan = EXCLUDED.plan, version = EXCLUDED.version, modifie_le = now()`,
      [tenantId, ecrirePlanDAtelier(propre), suivante],
    );
    return { ok: true as const, version: suivante };
  });
}
