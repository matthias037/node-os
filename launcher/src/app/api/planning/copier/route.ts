import { NextResponse, type NextRequest } from "next/server";

import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { copierCreneaux } from "@/lib/planning/creneaux";
import { creneauxEntre, PlanningPlein, poserCreneaux } from "@/lib/planning/depot";
import { absencesEntre, salariesActifs } from "@/lib/planning/equipe";
import { gardeDirigeant, suivreDansLesAgendas } from "@/lib/planning/service";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

const estLundi = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).getUTCDay() === 1;

const decaler = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * POST { de: lundi, vers: lundi } — « Copier la semaine précédente ».
 *
 * Les créneaux de la semaine `de` sont posés à l'identique dans la semaine
 * `vers`, sauf pour un salarié parti (fiche inactive) ou en congé ce jour-là :
 * comptés, et dits à l'écran.
 *
 * ⚠️  La semaine d'arrivée doit être VIDE : copier deux fois doublerait tout, et
 *     fusionner deux semaines n'a pas de règle évidente. Une semaine déjà
 *     commencée se complète créneau par créneau.
 */
export async function POST(request: NextRequest) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("planningEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => null)) as { de?: unknown; vers?: unknown } | null;
  if (!estLundi(corps?.de) || !estLundi(corps?.vers) || corps.de === corps.vers) {
    return NextResponse.json({ error: "saisie_invalide", message: "Choisissez deux semaines différentes." }, { status: 400 });
  }
  const de = corps.de;
  const vers = corps.vers;

  const deja = await creneauxEntre(session.tenantId, vers, decaler(vers, 6));
  if (deja.length > 0) {
    return NextResponse.json(
      { error: "semaine_occupee", message: `Cette semaine compte déjà ${deja.length} créneau${deja.length > 1 ? "x" : ""} : la copie la doublerait.` },
      { status: 409 },
    );
  }

  const cible = await resolveTenantTarget(session.tenantId);
  const [source, salaries, absences] = await Promise.all([
    creneauxEntre(session.tenantId, de, decaler(de, 6)),
    salariesActifs(cible),
    absencesEntre(cible, vers, decaler(vers, 6)),
  ]);
  const actifs = new Map(salaries.map((s) => [s.id, s]));
  const encorePresents = source.filter((c) => actifs.has(c.salarie));
  const partis = source.length - encorePresents.length;
  const decalage = Math.round((Date.parse(`${vers}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
  const { creneaux, ecartes } = copierCreneaux(encorePresents, decalage, absences);

  try {
    const poses = await poserCreneaux(
      session.tenantId,
      session.userId,
      creneaux.map((c) => ({ ...c, salarieNom: actifs.get(c.salarie)!.nom })),
      false,
    );
    await suivreDansLesAgendas(session.tenantId, new Set(poses.map((c) => c.salarie)), salaries);
    return NextResponse.json({ copies: poses.length, conges: ecartes, partis });
  } catch (err) {
    if (err instanceof PlanningPlein) return NextResponse.json({ error: "plein", message: err.message }, { status: 409 });
    throw err;
  }
}
