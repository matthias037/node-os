import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { lireSession, renommerLocuteurs } from "@/lib/sessions/depot";

/**
 * Nommer les locuteurs d'une session.
 *
 * Voxtral rend « speaker_1 », « speaker_2 » : personne ne relit un compte-rendu
 * écrit comme cela. L'utilisateur nomme une fois, et la prochaine analyse
 * emploie les vrais noms (cf. `nomsLocuteurs` dans la route de traitement).
 */
export const dynamic = "force-dynamic";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  // Qui demande, et à quel titre. Lu EN BASE par `requireFeature`, jamais
  // accepté du corps de la requête.
  const acces = {
    userId: guard.session.userId,
    isManager: guard.session.isManager,
  };
  const { id } = await params;

  const session = await lireSession(guard.session.tenantId, acces, id);
  if (!session) {
    return NextResponse.json({ error: "Session introuvable." }, { status: 404 });
  }

  let corps: { noms?: Record<string, string> };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const connus = new Set(session.locuteurs.map((l) => l.id));
  const noms: Record<string, string> = {};
  for (const [cle, valeur] of Object.entries(corps.noms ?? {})) {
    // Un identifiant absent de la session n'a rien à faire ici : le corps vient
    // du navigateur, et une clé arbitraire polluerait le JSONB indéfiniment.
    if (!connus.has(cle)) continue;
    if (typeof valeur !== "string") continue;
    noms[cle] = valeur.trim().slice(0, 80);
  }

  await renommerLocuteurs(guard.session.tenantId, acces, id, noms);
  const maj = await lireSession(guard.session.tenantId, acces, id);
  return NextResponse.json({ session: maj });
}
