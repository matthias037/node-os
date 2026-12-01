import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import {
  basculerStatut,
  archiverTache,
  modifierTache,
  TacheInvalideError,
} from "@/lib/autopilot/depot";
import { ParametresInvalidesError } from "@/lib/autopilot/actions";
import { planAllows } from "@/config/plans";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

/**
 * Modifie une automatisation enregistrée.
 *
 * ⚠️  MÊMES CONTRÔLES QU'À LA CRÉATION, sans exception. Une route de
 *     modification qui se contenterait d'un `UPDATE` serait la porte de service
 *     de toutes les règles posées ailleurs : le forfait, la fréquence minimale
 *     de quinze minutes, la validation des destinataires, le refus d'une boîte
 *     d'envoi tapée à la main. Ce qu'on ne peut pas créer, on ne doit pas
 *     pouvoir l'obtenir en corrigeant.
 */
export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "autopilot")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  try {
    const fait = await modifierTache(session, id, {
      nom: String(corps.nom ?? ""),
      description: corps.description ? String(corps.description) : undefined,
      action: String(corps.action ?? ""),
      parametres: (corps.parametres as Record<string, unknown>) ?? {},
      cron: String(corps.cron ?? ""),
      fuseau: String(corps.fuseau ?? "Europe/Paris"),
      plafondCreditsJour: corps.plafondCreditsJour
        ? Number(corps.plafondCreditsJour)
        : undefined,
    });
    if (!fait) {
      return NextResponse.json({ error: "Automatisation introuvable." }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof TacheInvalideError || err instanceof ParametresInvalidesError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[autopilot] modification impossible", err);
    return NextResponse.json(
      { error: "La modification n'a pas pu être enregistrée." },
      { status: 500 },
    );
  }
}

/** Bascule actif ↔ pause. */
export async function POST(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  const r = await basculerStatut(guard.session.tenantId, id);
  if (!r) return NextResponse.json({ error: "Automatisation introuvable." }, { status: 404 });
  return NextResponse.json({ success: true, ...r });
}

/**
 * Archive.
 *
 * ⚠️  JAMAIS de suppression : l'historique d'exécution doit rester lisible. Un
 *     client qui se demande pourquoi un e-mail est parti la nuit dernière doit
 *     pouvoir le retrouver, même s'il a arrêté l'automatisation depuis.
 */
export async function DELETE(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  const fait = await archiverTache(guard.session.tenantId, id);
  if (!fait) return NextResponse.json({ error: "Automatisation introuvable." }, { status: 404 });
  return NextResponse.json({ success: true });
}
