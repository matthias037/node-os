import { NextResponse, type NextRequest } from "next/server";

import { saisieValide } from "@/lib/agenda/enregistres";
import { enregistrerRendezVous, inscrireLaSource, rendezVousEntre, TropDeRendezVous } from "@/lib/agenda/enregistres-depot";
import { mettreAJourSesAgendas } from "@/lib/agenda/enregistres-miroir";
import { requireSession } from "@/lib/auth/session";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Les rendez-vous enregistrés dans NØDE OS — ceux de la personne connectée, et
 * d'elle seule : l'identité vient de la session, jamais du corps de la requête.
 *
 *   GET  ?du=AAAA-MM-JJ&au=AAAA-MM-JJ   ceux qui touchent la période (le calendrier de Projets)
 *   POST { titre, jour, … }             en enregistrer un (la carte de NØDE Mail)
 *
 * Après un enregistrement, l'agenda « NØDE OS » de la personne chez Google ou
 * Microsoft est mis à jour dans la foulée, sans attendre la passe des cinq
 * minutes — comme quand elle change ses cases (`api/connecteurs/agenda`).
 */

const estJour = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const du = request.nextUrl.searchParams.get("du");
  const au = request.nextUrl.searchParams.get("au");
  if (!estJour(du) || !estJour(au) || au < du) return NextResponse.json({ error: "periode_invalide" }, { status: 400 });

  const rendezVous = await rendezVousEntre(session.tenantId, session.userId, du, au);
  return NextResponse.json({ rendezVous }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("rendezVousEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const saisie = saisieValide(await request.json().catch(() => null));
  if (!saisie) return NextResponse.json({ error: "saisie_invalide", message: "Ce rendez-vous n'a pas pu être lu." }, { status: 400 });

  try {
    const { rendezVous, deja } = await enregistrerRendezVous(session.tenantId, session.userId, saisie);
    const relie = await inscrireLaSource(session.tenantId, session.userId);
    if (relie && !deja) mettreAJourSesAgendas(session.tenantId, session.userId);
    return NextResponse.json({ rendezVous, deja, relie });
  } catch (err) {
    if (err instanceof TropDeRendezVous) return NextResponse.json({ error: "trop", message: err.message }, { status: 409 });
    throw err;
  }
}
