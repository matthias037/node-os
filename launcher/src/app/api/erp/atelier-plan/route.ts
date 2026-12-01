import { NextResponse, type NextRequest } from "next/server";

import { planAllows } from "@/config/plans";
import { requireSession } from "@/lib/auth/session";
import { enregistrerPlan, lirePlanEnregistre } from "@/lib/erp/atelier-plan-depot";
import { lirePlanDAtelier } from "@/lib/erp/plan-atelier";

export const dynamic = "force-dynamic";

/**
 * GET / PUT /api/erp/atelier-plan — le plan de l'atelier en 3D (migration 086).
 *
 * ── Qui ─────────────────────────────────────────────────────────────────────
 *
 * Toute personne de l'entreprise qui a l'ERP au forfait : c'est le chef
 * d'atelier qui dessine son atelier, pas seulement le Dirigeant. Le plan ne
 * porte ni montant, ni donnée de personne, ni droit : la disposition des
 * machines. La RLS cloisonne par entreprise.
 *
 * ── Écritures concurrentes ──────────────────────────────────────────────────
 *
 * `{ plan, version }` : la version LUE. Si quelqu'un a enregistré depuis, 409 —
 * l'écran recharge au lieu d'écraser son travail.
 */
export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  if (!planAllows(garde.session.plan, "erp")) {
    return NextResponse.json({ error: "hors_forfait", message: "L'ERP ne fait pas partie de votre forfait." }, { status: 403 });
  }
  try {
    return NextResponse.json(await lirePlanEnregistre(garde.session.tenantId));
  } catch (err) {
    console.error(`[atelier-plan] tenant ${garde.session.tenantId} — lecture impossible`, err);
    return NextResponse.json({ error: "lecture", message: "Le plan n'a pas pu être lu." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json({ error: "hors_forfait", message: "L'ERP ne fait pas partie de votre forfait." }, { status: 403 });
  }
  const texte = await request.text().catch(() => "");
  // Un plan tient en quelques kilo-octets : au-delà, ce n'en est pas un.
  if (texte.length > 200_000) {
    return NextResponse.json({ error: "trop_grand", message: "Ce plan est trop grand pour être enregistré." }, { status: 413 });
  }
  let corps: { plan?: unknown; version?: unknown } | null = null;
  try {
    corps = JSON.parse(texte) as { plan?: unknown; version?: unknown };
  } catch {
    corps = null;
  }
  const plan = corps ? lirePlanDAtelier(corps.plan) : null;
  const version = Number(corps?.version);
  if (!plan || !Number.isInteger(version) || version < 0) {
    return NextResponse.json({ error: "demande_invalide", message: "Plan illisible." }, { status: 400 });
  }
  try {
    const r = await enregistrerPlan(session.tenantId, plan, version);
    if (!r.ok) {
      return NextResponse.json(
        { error: "conflit", message: "Quelqu'un a enregistré le plan entre-temps : il a été rechargé.", version: r.version },
        { status: 409 },
      );
    }
    return NextResponse.json({ version: r.version });
  } catch (err) {
    console.error(`[atelier-plan] tenant ${session.tenantId} — plan non enregistré`, err);
    return NextResponse.json({ error: "non_enregistre", message: "Le plan n'a pas pu être enregistré. Réessayez." }, { status: 500 });
  }
}
