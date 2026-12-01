import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { RefusDeDocument, marquerTiers, rangerDocument, retirer } from "@/lib/documents-entreprise/service";

const introuvable = () => NextResponse.json({ error: "document_refuse", message: "Ce document n'existe plus." }, { status: 404 });

const refus = (err: unknown) => {
  if (err instanceof RefusDeDocument) {
    return NextResponse.json({ error: "document_refuse", message: err.message }, { status: err.status });
  }
  throw err;
};

/** DELETE /api/ia/documents/:id — retire un document, ses passages et son original. */
export async function DELETE(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  // Un identifiant mal formé ferait lever Postgres (22P02) : c'est un « introuvable ».
  if (!/^[0-9a-f-]{36}$/i.test(id)) return introuvable();
  try {
    await retirer(guard.session, id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return refus(err);
  }
}

/**
 * PATCH /api/ia/documents/:id — `{ tiers: boolean }` : écrit par un tiers, ou
 * non ; `{ dossierId: string | null }` : le ranger dans un dossier (095).
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return introuvable();
  const corps = (await request.json().catch(() => null)) as { tiers?: unknown; dossierId?: unknown } | null;
  if (corps && "dossierId" in corps) {
    const cible = corps.dossierId;
    if (cible !== null && (typeof cible !== "string" || !/^[0-9a-f-]{36}$/i.test(cible))) {
      return NextResponse.json({ error: "document_refuse", message: "Dossier inconnu." }, { status: 400 });
    }
    try {
      await rangerDocument(guard.session, id, cible as string | null);
      return NextResponse.json({ success: true });
    } catch (err) {
      return refus(err);
    }
  }
  if (typeof corps?.tiers !== "boolean") {
    return NextResponse.json({ error: "document_refuse", message: "Dites si le document est écrit par un tiers." }, { status: 400 });
  }
  try {
    await marquerTiers(guard.session, id, corps.tiers);
    return NextResponse.json({ success: true });
  } catch (err) {
    return refus(err);
  }
}
