import { NextResponse, type NextRequest } from "next/server";

import { retirerRendezVous } from "@/lib/agenda/enregistres-depot";
import { mettreAJourSesAgendas } from "@/lib/agenda/enregistres-miroir";
import { requireSession } from "@/lib/auth/session";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * DELETE — retire un rendez-vous enregistré. Seulement l'un des SIENS : un
 * identifiant d'un autre ne retire rien et répond 404, comme un identifiant
 * qui n'existe pas.
 *
 * Retirer, c'est supprimer : l'agenda « NØDE OS » le perd à la passe du miroir
 * qui suit — lancée ici même.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("rendezVousEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const { id } = await params;
  if (!(await retirerRendezVous(session.tenantId, session.userId, id))) {
    return NextResponse.json({ error: "introuvable" }, { status: 404 });
  }
  mettreAJourSesAgendas(session.tenantId, session.userId);
  return NextResponse.json({ ok: true });
}
