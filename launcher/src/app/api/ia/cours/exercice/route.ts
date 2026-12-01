import { NextResponse, type NextRequest } from "next/server";

import { courseFor, exercicesDe } from "@/config/courses";
import { requireSession } from "@/lib/auth/session";
import { verifierExercice } from "@/lib/formations/exercices";
import { commencerExercice, marquerFait } from "@/lib/formations/suivi";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/ia/cours/exercice — `{ courseId, exerciceId, action }`.
 *
 *   • « commencer » : l'exercice s'ouvre à l'écran. Son heure est retenue une
 *     fois : c'est à partir d'elle qu'on cherchera ce que la personne a fait ;
 *   • « verifier » : on regarde dans les données. Fait, c'est retenu — et la
 *     formation se valide si l'examen est déjà réussi et que c'était le dernier.
 *
 * ── Rien n'est cru sur parole ───────────────────────────────────────────────
 *
 * Le cours doit être ouvert à cette personne (`courseFor` : son forfait, son
 * rôle), l'exercice doit être un exercice de CE cours, et ce qu'on vérifie est
 * lu dans le cours — jamais dans la requête.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const trop = await enforceRateLimit("audience", `cours-exercice:${session.userId}`);
  if (trop) return trop;

  const corps = (await request.json().catch(() => null)) as { courseId?: unknown; exerciceId?: unknown; action?: unknown } | null;
  const courseId = typeof corps?.courseId === "string" ? corps.courseId : "";
  const exerciceId = typeof corps?.exerciceId === "string" ? corps.exerciceId : "";
  const action = corps?.action;
  if (action !== "commencer" && action !== "verifier") return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  const entree = courseFor(courseId, { plan: session.plan, isManager: session.isManager });
  // 404 : un cours hors forfait n'a pas à voir son existence confirmée.
  if (!entree) return NextResponse.json({ error: "Cours introuvable." }, { status: 404 });
  const exercices = exercicesDe(entree.course);
  const exercice = exercices.find((e) => e.id === exerciceId);
  if (!exercice) return NextResponse.json({ error: "Exercice introuvable." }, { status: 404 });

  try {
    const etat = await commencerExercice(session.tenantId, session.userId, courseId, exerciceId);
    if (action === "commencer" || etat.faitLe) return NextResponse.json({ etat, fait: etat.faitLe !== null });

    const constat = await verifierExercice(
      exercice.verification,
      { tenantId: session.tenantId, userId: session.userId, frappeUser: session.frappeUser },
      new Date(etat.commenceLe),
    );
    if (constat.fait !== true) return NextResponse.json({ etat, fait: constat.fait });

    const { etat: fait, validee } = await marquerFait(
      session.tenantId,
      session.userId,
      courseId,
      exerciceId,
      constat.detail ?? null,
      exercices.map((e) => e.id),
    );
    return NextResponse.json({ etat: fait, fait: true, validee });
  } catch (err) {
    console.error("[formations] exercice", err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
