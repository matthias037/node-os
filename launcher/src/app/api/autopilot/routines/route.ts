import { NextResponse, type NextRequest } from "next/server";
import { requireManager, requireSession } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { ROUTINES, routineDeTache, routineParCle, type RoutineCle } from "@/config/autopilot-routines";
import { bilanTrenteJours, creerTache, listerTaches, TacheInvalideError } from "@/lib/autopilot/depot";
import { ParametresInvalidesError } from "@/lib/autopilot/actions";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { CleImpossibleError } from "@/lib/autopilot/identite";

/**
 * Les routines d'Autopilot : où en est chacune (GET), et en activer une (POST).
 *
 * Activer = créer la tâche de la routine avec la personne connectée pour
 * destinataire, par `creerTache` — les mêmes contrôles qu'une automatisation
 * faite au formulaire (forfait, récurrence, clé d'exécution). Une routine déjà
 * remplie par une tâche existante n'en crée jamais une seconde.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  if (!planAllows(session.plan, "autopilot")) return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });

  const [taches, bilan, boites] = await Promise.all([
    listerTaches(session.tenantId),
    bilanTrenteJours(session.tenantId),
    boitesProposables(session.tenantId, session.userId),
  ]);
  const parRoutine = new Map<RoutineCle, (typeof taches)[number]>();
  for (const t of taches) {
    const r = routineDeTache(t);
    if (r && !parRoutine.has(r)) parRoutine.set(r, t);
  }

  return NextResponse.json(
    {
      routines: ROUTINES.filter((r) => planAllows(session.plan, r.feature)).map((r) => {
        const t = parRoutine.get(r.cle);
        return {
          cle: r.cle,
          tache: t
            ? {
                id: t.id, statut: t.statut, prochaineExecution: t.prochaineExecution, derniere: t.derniere, createurNom: t.createurNom,
                boite: typeof t.parametres.boite === "string" ? t.parametres.boite : null,
                destinataires: Array.isArray(t.parametres.destinataires) ? t.parametres.destinataires.map(String) : [],
              }
            : null,
        };
      }),
      bilan,
      peutCreer: session.isManager,
      boites,
      email: session.email,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  if (!planAllows(session.plan, "autopilot")) return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });

  let corps: { routine?: string; boite?: string };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    corps = {};
  }
  const r = routineParCle(String(corps.routine ?? ""));
  if (!r || !planAllows(session.plan, r.feature)) {
    return NextResponse.json({ error: "Cette routine n'est pas comprise dans votre forfait." }, { status: 404 });
  }

  const existante = (await listerTaches(session.tenantId)).find((t) => routineDeTache(t) === r.cle);
  if (existante) return NextResponse.json({ id: existante.id, deja: true });

  const boites = await boitesProposables(session.tenantId, session.userId);
  if (boites.length === 0) {
    return NextResponse.json(
      { error: "Raccordez d'abord votre boîte mail (Réglages → Boîtes mail) : c'est d'elle que partent les messages." },
      { status: 409 },
    );
  }
  const boite = corps.boite && boites.some((b) => b.id === corps.boite) ? corps.boite : boites.length === 1 ? boites[0].id : null;
  if (!boite) return NextResponse.json({ error: "Choisissez la boîte d'où partiront les messages.", choix: boites }, { status: 409 });

  try {
    const { id } = await creerTache(session, {
      nom: r.nomTache,
      action: r.action,
      parametres: { ...r.parametres, destinataires: [session.email], boite },
      cron: r.cron,
      fuseau: "Europe/Paris",
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    if (err instanceof TacheInvalideError || err instanceof ParametresInvalidesError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof CleImpossibleError) return NextResponse.json({ error: err.message }, { status: 502 });
    console.error("[autopilot] routine impossible", err);
    return NextResponse.json({ error: "La routine n'a pas pu être activée." }, { status: 500 });
  }
}
