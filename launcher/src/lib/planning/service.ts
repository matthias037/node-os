import "server-only";

import { NextResponse } from "next/server";

import { mettreAJourSesAgendas } from "@/lib/agenda/enregistres-miroir";
import { requireSession, type ServerSession } from "@/lib/auth/session";
import { inscrirePlanning } from "@/lib/planning/depot";
import type { Salarie } from "@/lib/planning/equipe";
import { planAllows } from "@/config/plans";

/**
 * Ce que partagent les routes du planning d'équipe.
 *
 * ── Qui fait quoi ───────────────────────────────────────────────────────────
 *
 *   • le DIRIGEANT voit le planning de toute l'équipe, et l'écrit ;
 *   • chaque salarié voit SES créneaux — dans sa vue Semaine, et dans son agenda
 *     Google ou Outlook s'il en a relié un (source « Mon planning »).
 *
 * ⚠️  Le planning de l'équipe montre les congés de chacun (sans motif) : c'est
 *     ce que la source « Les absences de l'équipe » réserve déjà au Dirigeant.
 *     Un salarié ne lit donc pas le planning des autres.
 */

/** La session du Dirigeant, avec le module Projets dans le forfait — ou la réponse qui refuse. */
export async function gardeDirigeant(): Promise<{ ok: true; session: ServerSession } | { ok: false; response: NextResponse }> {
  const garde = await requireSession();
  if (!garde.ok) return garde;
  if (!planAllows(garde.session.plan, "gantt")) {
    return { ok: false, response: NextResponse.json({ error: "forfait", message: "Le planning fait partie du module Projets." }, { status: 403 }) };
  }
  if (!garde.session.isManager) {
    return { ok: false, response: NextResponse.json({ error: "dirigeant", message: "Seul le Dirigeant organise le planning de l'équipe." }, { status: 403 }) };
  }
  return garde;
}

const estJour = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

/** La période demandée (`?du=…&au=…`), six semaines au plus. */
export function periode(params: URLSearchParams): { du: string; au: string } | null {
  const du = params.get("du");
  const au = params.get("au");
  if (!estJour(du) || !estJour(au) || au < du) return null;
  if ((Date.parse(`${au}T00:00:00Z`) - Date.parse(`${du}T00:00:00Z`)) / 86_400_000 > 42) return null;
  return { du, au };
}

/**
 * Après une écriture : « Mon planning » entre dans l'agenda des salariés
 * touchés, et leur agenda relié (Google, Outlook) est mis à jour tout de suite.
 */
export async function suivreDansLesAgendas(tenantId: string, touches: Iterable<string>, salaries: readonly Salarie[]): Promise<void> {
  const ids = new Set(touches);
  const courriels = salaries.filter((s) => ids.has(s.id) && s.courriel).map((s) => s.courriel!);
  try {
    for (const userId of await inscrirePlanning(tenantId, courriels)) mettreAJourSesAgendas(tenantId, userId);
  } catch (err) {
    // Le créneau est posé : un agenda qui ne suit pas tout de suite se rattrape à la passe suivante.
    console.error("[planning] agendas des salariés non mis à jour", err);
  }
}
