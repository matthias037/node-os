import "server-only";

import { PASSING_SCORE } from "@/config/courses";
import { withTenant, type TenantTx } from "@/lib/db/tenant";

/**
 * Les exercices des formations, en base (`cours_exercices`, migration 091).
 *
 * ── La personne, pas l'entreprise ───────────────────────────────────────────
 *
 * La politique de la table cloisonne par ENTREPRISE ; chaque requête, ici, s'en
 * tient à la personne connectée : deux collègues font chacun leurs exercices.
 */

export interface EtatExercice {
  /** Ouvert : on cherche ce que la personne a fait depuis cette heure-là. */
  commenceLe: string;
  faitLe: string | null;
  detail: string | null;
}

type Ligne = { exercice_id: string; commence_le: Date; fait_le: Date | null; detail: string | null };

const etat = (l: Ligne): EtatExercice => ({
  commenceLe: l.commence_le.toISOString(),
  faitLe: l.fait_le?.toISOString() ?? null,
  detail: l.detail,
});

export async function lireExercices(tenantId: string, userId: string, courseId: string): Promise<Record<string, EtatExercice>> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      "SELECT exercice_id, commence_le, fait_le, detail FROM cours_exercices WHERE user_id = $1 AND course_id = $2",
      [userId, courseId],
    );
    return Object.fromEntries(rows.map((l) => [l.exercice_id, etat(l)]));
  });
}

/** Ouvre l'exercice — une seule fois : rouvrir ne repousse pas son heure. */
export async function commencerExercice(tenantId: string, userId: string, courseId: string, exerciceId: string): Promise<EtatExercice> {
  return withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO cours_exercices (tenant_id, user_id, course_id, exercice_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, course_id, exercice_id) DO NOTHING`,
      [tenantId, userId, courseId, exerciceId],
    );
    const { rows } = await tx.query<Ligne>(
      "SELECT exercice_id, commence_le, fait_le, detail FROM cours_exercices WHERE user_id = $1 AND course_id = $2 AND exercice_id = $3",
      [userId, courseId, exerciceId],
    );
    return etat(rows[0]);
  });
}

/**
 * La formation est-elle complète ? Examen réussi ET tous ses exercices faits :
 * alors, et alors seulement, elle est validée (`completed_at`). Une validation
 * déjà acquise ne se reprend jamais.
 */
export async function validerSiComplete(
  tx: TenantTx,
  userId: string,
  courseId: string,
  exerciceIds: readonly string[],
): Promise<boolean> {
  const { rows } = await tx.query<{ completed_at: Date }>(
    `UPDATE course_progress SET completed_at = now(), updated_at = now()
      WHERE user_id = $1 AND course_id = $2 AND completed_at IS NULL AND quiz_score >= $3
        AND (SELECT count(*) FROM cours_exercices
              WHERE user_id = $1 AND course_id = $2 AND fait_le IS NOT NULL
                AND exercice_id = ANY($4::text[])) = cardinality($4::text[])
      RETURNING completed_at`,
    [userId, courseId, PASSING_SCORE, [...exerciceIds]],
  );
  return rows.length > 0;
}

/** Constaté fait : on le retient, et la formation se valide si c'était le dernier. */
export async function marquerFait(
  tenantId: string,
  userId: string,
  courseId: string,
  exerciceId: string,
  detail: string | null,
  exerciceIds: readonly string[],
): Promise<{ etat: EtatExercice; validee: boolean }> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `UPDATE cours_exercices SET fait_le = COALESCE(fait_le, now()), detail = COALESCE(detail, $4)
        WHERE user_id = $1 AND course_id = $2 AND exercice_id = $3
        RETURNING exercice_id, commence_le, fait_le, detail`,
      [userId, courseId, exerciceId, detail?.slice(0, 120) ?? null],
    );
    const validee = await validerSiComplete(tx, userId, courseId, exerciceIds);
    return { etat: etat(rows[0]), validee };
  });
}
