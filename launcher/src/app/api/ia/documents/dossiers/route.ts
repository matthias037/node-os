import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { RefusDeDocument, creerDossier } from "@/lib/documents-entreprise/service";

/**
 * POST /api/ia/documents/dossiers — crée un dossier : `{ nom, parentId? }`
 * (`parentId` absent ou `null` : à la racine). Le Dirigeant seul (migration 095).
 */
export async function POST(request: Request) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const corps = (await request.json().catch(() => null)) as { nom?: unknown; parentId?: unknown } | null;
  const parentId = typeof corps?.parentId === "string" && /^[0-9a-f-]{36}$/i.test(corps.parentId) ? corps.parentId : null;
  try {
    const id = await creerDossier(guard.session, { nom: corps?.nom, parentId });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    if (err instanceof RefusDeDocument) {
      return NextResponse.json({ error: "dossier_refuse", message: err.message }, { status: err.status });
    }
    throw err;
  }
}
