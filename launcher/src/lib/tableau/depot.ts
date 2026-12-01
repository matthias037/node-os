import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { normaliserDisposition, type Disposition } from "@/lib/tableau/disposition";

/** La disposition de cette personne, ou `null` : elle n'a encore rien changé. */
export async function lireDisposition(tenantId: string, userId: string): Promise<Disposition | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ disposition: unknown }>(
      "SELECT disposition FROM tableaux_de_bord WHERE user_id = $1",
      [userId],
    );
    return rows[0] ? normaliserDisposition(rows[0].disposition) : null;
  });
}

export async function enregistrerDisposition(tenantId: string, userId: string, d: Disposition): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tableaux_de_bord (tenant_id, user_id, disposition, maj_le)
       VALUES (app_current_tenant(), $1, $2::jsonb, now())
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET disposition = EXCLUDED.disposition, maj_le = now()`,
      [userId, JSON.stringify(d)],
    );
  });
}

/** « Revenir à l'origine » : la ligne part, l'écran recalcule la disposition d'avant. */
export async function oublierDisposition(tenantId: string, userId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query("DELETE FROM tableaux_de_bord WHERE user_id = $1", [userId]);
  });
}
