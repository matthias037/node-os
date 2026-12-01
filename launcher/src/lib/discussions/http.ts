import "server-only";

import { NextResponse } from "next/server";
import type { ServerSession } from "@/lib/auth/session";
import { DiscussionRefusee, type Acteur } from "@/lib/discussions/depot";

/**
 * Ce que partagent les routes de NØDE Discussions.
 *
 * Un refus du dépôt (`DiscussionRefusee`) porte déjà son statut et un message
 * écrit pour la personne : il traverse tel quel. Tout le reste est une panne,
 * journalisée ici et jamais détaillée au navigateur.
 */

export function acteurDe(session: ServerSession): Acteur {
  return { tenantId: session.tenantId, userId: session.userId, isManager: session.isManager };
}

export function repondreErreur(err: unknown, contexte: string): NextResponse {
  if (err instanceof DiscussionRefusee) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: err.statut });
  }
  console.error(`[discussions] ${contexte}`, err);
  return NextResponse.json(
    { error: "erreur_interne", message: "L'opération n'a pas abouti. Réessayez dans un instant." },
    { status: 500 },
  );
}

/** Le corps JSON, toujours un objet — un corps absent ou malformé vaut `{}`. */
export async function lireCorps(request: Request): Promise<Record<string, unknown>> {
  const corps: unknown = await request.json().catch(() => null);
  return typeof corps === "object" && corps !== null && !Array.isArray(corps)
    ? (corps as Record<string, unknown>)
    : {};
}
