import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { lireExercices } from "@/lib/formations/suivi";
import { courseFor } from "@/config/courses";
import { CoursePlayer } from "@/components/ia/cours/course-player";

/**
 * Un cours.
 *
 * ── La garde est ici, pas seulement dans le catalogue ───────────────────────
 *
 * Masquer un cours du catalogue ne suffit pas : l'adresse `/ia/cours/…` reste
 * devinable. `courseFor()` applique le forfait ET le rôle, et un cours refusé
 * donne un 404 — jamais un 403, qui confirmerait son existence.
 */

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const session = await getSessionOrNull();
  if (!session) return { title: "Formations" };
  const entry = courseFor(id, { plan: session.plan, isManager: session.isManager });
  return { title: entry ? entry.title : "Formations" };
}

export default async function CourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /** `?etape=3` : revenir d'un exercice à l'étape qui l'a lancé. */
  searchParams: Promise<{ etape?: string }>;
}) {
  const { id } = await params;
  const { etape } = await searchParams;
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const entry = courseFor(id, { plan: session.plan, isManager: session.isManager });
  if (!entry) notFound();

  // Progression relue côté serveur : le lecteur s'ouvre directement à la bonne
  // étape, sans clignotement ni requête depuis le navigateur.
  const [saved, exercices] = await Promise.all([
    withTenant(session.tenantId, async (tx) => {
      const { rows } = await tx.query<{ step_index: number; quiz_score: number | null; completed_at: Date | null }>(
        "SELECT step_index, quiz_score, completed_at FROM course_progress WHERE user_id = $1 AND course_id = $2",
        [session.userId, entry.id],
      );
      return rows[0] ?? null;
    }),
    lireExercices(session.tenantId, session.userId, entry.id),
  ]);
  const demandee = Number(etape);

  // Les prérequis sont dits, jamais bloquants : on ne retient personne.
  const prerequis = (entry.course.prerequisiteIds ?? [])
    .map((p) => courseFor(p, { plan: session.plan, isManager: session.isManager }))
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .map((p) => ({ id: p.id, title: p.title }));

  return (
    <CoursePlayer
      course={entry.course}
      initialStep={Number.isInteger(demandee) && demandee >= 0 ? demandee : (saved?.step_index ?? 0)}
      initialScore={saved?.quiz_score ?? null}
      initialValidee={Boolean(saved?.completed_at)}
      initialExercices={exercices}
      prerequis={prerequis}
    />
  );
}
