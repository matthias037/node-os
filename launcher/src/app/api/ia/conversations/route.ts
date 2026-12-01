import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { lister, creer, reprendre } from "@/lib/ia/conversations";
import { MODULES_IA, type ModuleIA } from "@/config/modules-ia";

/**
 * Les conversations IA d'un module.
 *
 * ⚠️  Le module vient de l'URL, l'AUTEUR de la session. Accepter un identifiant
 *     d'utilisateur du client rendrait tout le cloisonnement décoratif.
 */

// Voir `config/modules-ia` : une liste de plus ici, et un copilote s'est vu
// refuser toutes ses conversations sans que rien ne le signale.
const MODULES = new Set<ModuleIA>(MODULES_IA);

function moduleDe(request: NextRequest): ModuleIA | null {
  const m = request.nextUrl.searchParams.get("module") as ModuleIA | null;
  return m && MODULES.has(m) ? m : null;
}

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  // ⚠️  `moduleIa` et non `module` : dans un fichier compilé en CommonJS,
  //     `module` est une variable du module lui-même, et l'écraser est refusé
  //     par Next (`no-assign-module-variable`). Le nom paraissait naturel, il
  //     était piégé.
  const moduleIa = moduleDe(request);
  if (!moduleIa) return NextResponse.json({ error: "Module inconnu." }, { status: 400 });

  try {
    return NextResponse.json({
      conversations: await lister(
        { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager },
        moduleIa,
      ),
    });
  } catch (err) {
    console.error("[ia] lecture des conversations impossible", err);
    return NextResponse.json({ error: "Historique indisponible." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const moduleIa = moduleDe(request);
  if (!moduleIa) return NextResponse.json({ error: "Module inconnu." }, { status: 400 });

  const appelant = {
    tenantId: session.tenantId,
    userId: session.userId,
    isManager: session.isManager,
  };

  let corps: { reprise?: unknown } = {};
  try {
    corps = (await request.json()) as { reprise?: unknown };
  } catch {
    /* corps vide : création simple */
  }

  try {
    // Reprise d'un historique laissé dans le navigateur — un geste explicite de
    // la personne, jamais automatique. Voir `reprendre()`.
    if (Array.isArray(corps.reprise)) {
      const reprises = await reprendre(
        appelant,
        moduleIa,
        corps.reprise as Parameters<typeof reprendre>[2],
      );
      return NextResponse.json({ reprises });
    }
    return NextResponse.json({ id: await creer(appelant, moduleIa) }, { status: 201 });
  } catch (err) {
    console.error("[ia] création de conversation impossible", err);
    return NextResponse.json({ error: "La conversation n'a pas pu être ouverte." }, { status: 500 });
  }
}
