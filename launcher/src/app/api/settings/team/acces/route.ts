import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { apercuAcces, remplacerRefus } from "@/lib/tenancy/acces-pages";
import { TOUTES_RESSOURCES } from "@/config/ressources";

/**
 * Accès par écran des membres de l'équipe.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * `requireManager()` lit le rôle EN BASE, jamais dans le corps de la requête :
 * la route précédente de gestion des rôles se contournait précisément par là.
 *
 * ── Ce que la route refuse d'écrire ─────────────────────────────────────────
 *
 * Un slug inconnu des registres. Le corps vient du navigateur : sans ce filtre,
 * on stockerait des restrictions sur des écrans qui n'existent pas, invisibles
 * et impossibles à retirer depuis l'interface.
 *
 * Et les restrictions visant un DIRIGEANT : il est celui qui décide des accès,
 * l'enfermer hors d'un écran n'a pas de sens et créerait un verrouillage sans
 * porte de sortie.
 */
export const dynamic = "force-dynamic";

/** Écrans connus, comme clés « base/slug ». */
const ECRANS = new Set(TOUTES_RESSOURCES.map((r) => `${r.base}/${r.slug}`));

export async function GET() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  return NextResponse.json(await apercuAcces(guard.session.tenantId));
}

export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { tenantId, userId } = guard.session;

  let corps: { userId?: string; refus?: string[] };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const cible = (corps.userId ?? "").trim();
  if (!cible) {
    return NextResponse.json({ error: "Utilisateur non précisé." }, { status: 400 });
  }

  // Appartenance au tenant ET rôle de la cible, lus en base.
  const membre = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ role: string }>(
      `SELECT role FROM users WHERE id = $1 AND deactivated_at IS NULL`,
      [cible],
    );
    return rows[0] ?? null;
  });

  if (!membre) {
    return NextResponse.json({ error: "Membre introuvable." }, { status: 404 });
  }
  if (membre.role === "manager") {
    return NextResponse.json(
      { error: "Un dirigeant ne peut pas être restreint." },
      { status: 409 },
    );
  }

  const demandes = Array.isArray(corps.refus) ? corps.refus : [];
  const inconnus = demandes.filter((c) => !ECRANS.has(c));
  if (inconnus.length > 0) {
    return NextResponse.json(
      { error: `Écran inconnu : ${inconnus[0]}` },
      { status: 400 },
    );
  }

  const refus = demandes.map((c) => {
    const [base, ...reste] = c.split("/");
    return { base, slug: reste.join("/") };
  });

  await remplacerRefus(tenantId, cible, refus, userId);
  return NextResponse.json({ ok: true, retires: refus.length });
}
