import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { consumeRateLimit } from "@/lib/rate-limit";
import { positionsDe } from "@/lib/crm/positions";
import { ADRESSES_PAR_APPEL, type AdresseDePiste } from "@/lib/crm/position";

export const dynamic = "force-dynamic";

const LONGUEUR_MAX = 200;
const texte = (v: unknown): string => (typeof v === "string" ? v.slice(0, LONGUEUR_MAX) : "");

/**
 * POST /api/crm/positions — `{ adresses: [{ adresse, codePostal, ville }] }` :
 * rend, dans le même ordre, le point de chaque adresse sur la carte.
 *
 * Ne lit ni n'écrit aucune piste : l'écran envoie les adresses des pistes qu'il
 * a le droit de voir, et reçoit des points. Ce qui est déjà connu vient de la
 * base ; le reste est demandé au service de l'IGN par NOTRE serveur — ni
 * l'adresse IP de la personne, ni le nom de la piste n'y arrivent.
 *
 * ── Jamais de 429 ───────────────────────────────────────────────────────────
 *
 * La carte appelle cette route à chaque ouverture. Un refus 429 y ferait bannir
 * l'adresse d'une personne qui travaille normalement (voir `/api/visites`). La
 * bride ne porte donc que sur les appels qui interrogent l'IGN, et son effet
 * est de RENDRE « reportée » — avec `plusTard` — pas de refuser : ce qui est
 * déjà connu s'affiche toujours.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { tenantId } = garde.session;

  const corps = (await request.json().catch(() => null)) as { adresses?: unknown } | null;
  if (!corps || !Array.isArray(corps.adresses) || corps.adresses.length === 0 || corps.adresses.length > ADRESSES_PAR_APPEL) {
    return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  }

  const adresses: AdresseDePiste[] = corps.adresses.map((a) => {
    const o = (a ?? {}) as Record<string, unknown>;
    return { adresse: texte(o.adresse), codePostal: texte(o.codePostal), ville: texte(o.ville) };
  });

  let plusTard = false;
  try {
    const { positions, reportees } = await positionsDe(tenantId, adresses, async () => {
      const bride = await consumeRateLimit("geocodage", tenantId);
      plusTard = !bride.allowed;
      return bride.allowed;
    });
    return NextResponse.json({ positions, reportees, plusTard });
  } catch (err) {
    console.error(`[crm] tenant ${tenantId} — positions indisponibles`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
