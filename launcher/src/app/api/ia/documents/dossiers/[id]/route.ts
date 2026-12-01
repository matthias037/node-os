import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { RefusDeDocument, modifierDossier, supprimerDossier } from "@/lib/documents-entreprise/service";

/**
 * PATCH  /api/ia/documents/dossiers/:id — `{ nom? , parentId?, restreint?, acces? }` :
 *        le renommer, le déplacer (`parentId: null` : la racine), régler qui y accède.
 * DELETE /api/ia/documents/dossiers/:id — le supprimer, s'il est vide.
 *
 * Le Dirigeant seul (`lib/documents-entreprise/service.ts`, migration 095).
 */

const UUID = /^[0-9a-f-]{36}$/i;

const refus = (err: unknown) => {
  if (err instanceof RefusDeDocument) {
    return NextResponse.json({ error: "dossier_refuse", message: err.message }, { status: err.status });
  }
  throw err;
};

const introuvable = () => NextResponse.json({ error: "dossier_refuse", message: "Ce dossier n'existe plus." }, { status: 404 });

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return introuvable();
  const corps = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!corps) return NextResponse.json({ error: "dossier_refuse", message: "Rien à modifier." }, { status: 400 });

  const modif: Parameters<typeof modifierDossier>[2] = {};
  if ("nom" in corps) modif.nom = corps.nom;
  if ("parentId" in corps) {
    if (corps.parentId !== null && (typeof corps.parentId !== "string" || !UUID.test(corps.parentId))) {
      return NextResponse.json({ error: "dossier_refuse", message: "Dossier de destination inconnu." }, { status: 400 });
    }
    modif.parentId = corps.parentId as string | null;
  }
  if ("restreint" in corps) {
    if (typeof corps.restreint !== "boolean") {
      return NextResponse.json({ error: "dossier_refuse", message: "Dites si le dossier est réservé." }, { status: 400 });
    }
    modif.restreint = corps.restreint;
    modif.acces = Array.isArray(corps.acces) ? corps.acces.filter((x): x is string => typeof x === "string") : [];
  }
  try {
    await modifierDossier(guard.session, id, modif);
    return NextResponse.json({ success: true });
  } catch (err) {
    return refus(err);
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return introuvable();
  try {
    await supprimerDossier(guard.session, id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return refus(err);
  }
}
