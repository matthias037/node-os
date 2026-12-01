import { NextResponse, type NextRequest } from "next/server";

import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { joursDeLaRepetition, minutesPointees, repetitionValide, saisieCreneau } from "@/lib/planning/creneaux";
import { creneauxEntre, PlanningPlein, poserCreneaux } from "@/lib/planning/depot";
import { absencesEntre, pointagesEntre, salariesActifs } from "@/lib/planning/equipe";
import { gardeDirigeant, periode, suivreDansLesAgendas } from "@/lib/planning/service";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * Le planning d'équipe (`lib/planning/`), pour le Dirigeant.
 *
 *   GET  ?du=AAAA-MM-JJ&au=AAAA-MM-JJ   les salariés, leurs créneaux, leurs congés
 *                                       et leurs heures pointées sur la période
 *   POST { creneau, repetition? }       poser un créneau, et sa répétition
 *
 * ⚠️  Le salarié d'un créneau est vérifié chez Frappe : une fiche active de
 *     CETTE entreprise. Son nom affiché vient de la fiche, pas du navigateur.
 */
export async function GET(request: NextRequest) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const p = periode(request.nextUrl.searchParams);
  if (!p) return NextResponse.json({ error: "periode_invalide" }, { status: 400 });

  try {
    const cible = await resolveTenantTarget(session.tenantId);
    const [salaries, creneaux, absences, pointages] = await Promise.all([
      salariesActifs(cible),
      creneauxEntre(session.tenantId, p.du, p.au),
      absencesEntre(cible, p.du, p.au),
      pointagesEntre(cible, p.du, p.au),
    ]);
    const pointes = [...minutesPointees(pointages)].map(([cle, v]) => {
      const [salarie, jour] = cle.split("|");
      return { salarie, jour, ...v };
    });
    return NextResponse.json({ salaries, creneaux, absences, pointes }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[planning] lecture impossible", err);
    return NextResponse.json({ error: "frappe_injoignable", message: "Le planning n'a pas pu être lu. Réessayez dans un instant." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("planningEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => null)) as { creneau?: unknown; repetition?: unknown } | null;
  const saisie = saisieCreneau(corps?.creneau);
  if (!saisie) return NextResponse.json({ error: "saisie_invalide", message: "Ce créneau n'a pas pu être lu : vérifiez le jour et les heures." }, { status: 400 });
  const repetition = corps?.repetition ? repetitionValide(corps.repetition) : null;
  if (corps?.repetition && !repetition) return NextResponse.json({ error: "repetition_invalide", message: "La répétition n'a pas pu être lue." }, { status: 400 });
  const jours = joursDeLaRepetition(saisie.jour, repetition);
  if (!jours) {
    return NextResponse.json({ error: "trop", message: "Une répétition va jusqu'à trois mois et 120 créneaux au plus." }, { status: 400 });
  }

  const cible = await resolveTenantTarget(session.tenantId);
  const salaries = await salariesActifs(cible);
  const salarie = salaries.find((s) => s.id === saisie.salarie);
  if (!salarie) return NextResponse.json({ error: "salarie_inconnu", message: "Ce salarié n'est pas (ou plus) actif dans votre entreprise." }, { status: 400 });

  try {
    const poses = await poserCreneaux(
      session.tenantId,
      session.userId,
      jours.map((jour) => ({ ...saisie, salarieNom: salarie.nom, jour })),
      true,
    );
    await suivreDansLesAgendas(session.tenantId, [salarie.id], salaries);
    return NextResponse.json({ creneaux: poses });
  } catch (err) {
    if (err instanceof PlanningPlein) return NextResponse.json({ error: "plein", message: err.message }, { status: 409 });
    throw err;
  }
}
