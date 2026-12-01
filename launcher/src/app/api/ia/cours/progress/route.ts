import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { courseFor, exercicesDe } from "@/config/courses";
import { validerSiComplete } from "@/lib/formations/suivi";

/**
 * Progression dans les cours.
 *
 * ── Pourquoi le serveur, et pas le `localStorage` ───────────────────────────
 *
 * L'avancement vivait dans le navigateur. Un collaborateur qui changeait de
 * poste ou vidait son cache repartait de zéro, et le Dirigeant qui paie la
 * formation de son équipe n'avait aucun moyen de savoir qui avait suivi quoi.
 *
 * ── Le cours est vérifié, pas cru sur parole ────────────────────────────────
 *
 * `courseFor()` refuse un cours hors forfait ou hors rôle. Sans cette
 * vérification, une requête forgée enregistrerait la réussite d'un cours que le
 * client n'a pas — et un futur écran d'équipe afficherait des certifications
 * fantômes.
 */

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const rows = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      course_id: string;
      step_index: number;
      quiz_score: number | null;
      completed_at: Date | null;
    }>(
      `SELECT course_id, step_index, quiz_score, completed_at
         FROM course_progress
        WHERE user_id = $1`,
      [session.userId],
    );
    return rows;
  });

  return NextResponse.json({
    progress: Object.fromEntries(
      rows.map((r) => [
        r.course_id,
        {
          stepIndex: r.step_index,
          quizScore: r.quiz_score,
          completedAt: r.completed_at?.toISOString() ?? null,
        },
      ]),
    ),
  });
}

export async function PUT(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const body = (await request.json().catch(() => ({}))) as {
    courseId?: string;
    stepIndex?: number;
    quizScore?: number;
  };

  const courseId = body.courseId?.trim() ?? "";
  const entry = courseFor(courseId, {
    plan: session.plan,
    isManager: session.isManager,
  });

  // 404 et non 403 : un cours hors forfait n'a pas à voir son existence
  // confirmée par un code d'erreur distinct.
  if (!entry) {
    return NextResponse.json({ error: "Cours introuvable." }, { status: 404 });
  }

  const stepIndex =
    typeof body.stepIndex === "number" && Number.isInteger(body.stepIndex) && body.stepIndex >= 0
      ? body.stepIndex
      : 0;

  const quizScore =
    typeof body.quizScore === "number" &&
    Number.isInteger(body.quizScore) &&
    body.quizScore >= 0 &&
    body.quizScore <= 100
      ? body.quizScore
      : null;

  const validee = await withTenant(session.tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO course_progress
         (tenant_id, user_id, course_id, step_index, quiz_score)
       VALUES ($1, $2, $3, $4, $5::int)
       ON CONFLICT (user_id, course_id) DO UPDATE SET
         -- La progression ne RECULE jamais : rouvrir un cours pour relire une
         -- étape ne doit pas effacer l'avancement déjà obtenu.
         step_index = GREATEST(course_progress.step_index, EXCLUDED.step_index),
         -- Idem pour la note : on garde la meilleure tentative.
         --
         -- NULLIF est indispensable : sans lui, deux notes absentes donneraient
         -- -1, que la contrainte quiz_score BETWEEN 0 AND 100 rejette, et
         -- l'enregistrement d'une simple avancee d'etape echouerait.
         quiz_score = NULLIF(
           GREATEST(
             COALESCE(course_progress.quiz_score, -1),
             COALESCE(EXCLUDED.quiz_score, -1)
           ),
           -1
         ),
         updated_at = now()`,
      [session.tenantId, session.userId, courseId, stepIndex, quizScore],
    );
    // ── Validée : examen réussi ET exercices faits (19/10/2026) ─────────────
    //
    // L'examen seul ne suffit plus : une formation aux logiciels se valide en
    // les ayant utilisés. Sans exercice, l'examen suffit, comme avant.
    return validerSiComplete(tx, session.userId, courseId, exercicesDe(entry.course).map((e) => e.id));
  });

  return NextResponse.json({ success: true, validee });
}
