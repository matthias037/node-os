import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { fil, ajouter, supprimer, accessible, estAuteur, epingler } from "@/lib/ia/conversations";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const a = { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager };
  if (!(await accessible(a, id))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }
  return NextResponse.json({ messages: await fil(session.tenantId, id) });
}

/** Ajoute au fil. Réservé à l'auteur, même quand la lecture est partagée. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const a = { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager };
  if (!(await estAuteur(a, id))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }

  let corps: { messages?: unknown };
  try {
    corps = (await request.json()) as { messages?: unknown };
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const bruts = Array.isArray(corps.messages) ? corps.messages : [];
  const messages = bruts
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      // ⚠️  Borné. Le contenu vient du navigateur : sans plafond, une page
      //     trafiquée remplirait la base d'un client avec le texte de son choix.
      contenu: String(m.contenu ?? "").slice(0, 100_000),
      meta: (m.meta as Record<string, unknown>) ?? undefined,
    }))
    .slice(0, 20);

  if (messages.length === 0) {
    return NextResponse.json({ error: "Aucun message à enregistrer." }, { status: 400 });
  }

  try {
    await ajouter(session.tenantId, id, messages);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[ia] enregistrement impossible", err);
    return NextResponse.json({ error: "Le message n'a pas pu être enregistré." }, { status: 500 });
  }
}

export async function DELETE(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const fait = await supprimer(
    { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager },
    id,
  );
  if (!fait) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  return NextResponse.json({ success: true });
}

/** Épingle ou désépingle. Écriture, donc réservée à l'auteur. */
export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  let corps: { epingle?: unknown };
  try {
    corps = (await request.json()) as { epingle?: unknown };
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const fait = await epingler(
    { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager },
    id,
    corps.epingle === true,
  );
  if (!fait) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  return NextResponse.json({ success: true });
}
