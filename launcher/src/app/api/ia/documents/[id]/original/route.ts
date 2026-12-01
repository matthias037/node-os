import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { RefusDeDocument, original } from "@/lib/documents-entreprise/service";
import { dispositionPieceJointe } from "@/lib/mail/piece-jointe";

/**
 * GET /api/ia/documents/:id/original — retélécharge l'original déposé.
 *
 * ⚠️  Servi en `application/octet-stream`, téléchargé et jamais affiché : un
 *     fichier déposé pourrait être un HTML ou un SVG porteur de script, qui
 *     s'exécuterait sinon sur notre domaine, avec la session de qui l'ouvre.
 */
export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "document_refuse", message: "Ce document n'existe plus." }, { status: 404 });
  }
  try {
    const f = await original(guard.session, id);
    return new Response(new Uint8Array(f.octets), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": dispositionPieceJointe(f.nom),
        "Content-Length": String(f.octets.length),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        // Privé : la réponse dépend de la session.
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof RefusDeDocument) {
      return NextResponse.json({ error: "document_refuse", message: err.message }, { status: err.status });
    }
    throw err;
  }
}
