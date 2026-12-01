import { NextResponse, type NextRequest } from "next/server";

import { saisieValide } from "@/lib/agenda/enregistres";
import { enregistrerRendezVous, inscrireLaSource, TropDeRendezVous } from "@/lib/agenda/enregistres-depot";
import { mettreAJourSesAgendas } from "@/lib/agenda/enregistres-miroir";
import { MAX_IMPORT } from "@/lib/agenda/import-ics";
import { requireSession } from "@/lib/auth/session";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/agenda/rendez-vous/import — plusieurs rendez-vous d'un coup, ceux
 * d'un fichier d'agenda (.ics) lu dans le navigateur (`lib/agenda/import-ics.ts`).
 *
 * Corps : `{ rendezVous: SaisieRendezVous[] }`, trois cents au plus.
 *
 * ⚠️  Chaque rendez-vous est RELU ici par `saisieValide`, comme un seul : le
 *     navigateur a déjà lu le fichier, mais rien de ce qu'il envoie n'est cru.
 *     Une saisie fausse est comptée « refusée », sans emporter les autres.
 *
 * ⚠️  Réimporter le même fichier ne double rien : la base reconnaît le même
 *     événement (même origine, même jour, même heure) et le compte « déjà là ».
 *
 * Un seul passage du frein pour tout le lot : c'est UN geste de la personne.
 * L'agenda relié chez Google ou Microsoft est mis à jour une fois, à la fin.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("rendezVousEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => null)) as { rendezVous?: unknown } | null;
  const liste = Array.isArray(corps?.rendezVous) ? corps.rendezVous : null;
  if (!liste || liste.length === 0) {
    return NextResponse.json({ error: "saisie_invalide", message: "Aucun rendez-vous à importer." }, { status: 400 });
  }
  if (liste.length > MAX_IMPORT) {
    return NextResponse.json(
      { error: "trop", message: `Au plus ${MAX_IMPORT} rendez-vous par import.` },
      { status: 400 },
    );
  }

  let ajoutes = 0;
  let deja = 0;
  let refuses = 0;
  try {
    for (const brut of liste) {
      const saisie = saisieValide(brut);
      if (!saisie) {
        refuses += 1;
        continue;
      }
      const r = await enregistrerRendezVous(session.tenantId, session.userId, saisie);
      if (r.deja) deja += 1;
      else ajoutes += 1;
    }
  } catch (err) {
    if (err instanceof TropDeRendezVous) {
      return NextResponse.json({ error: "trop", message: err.message, ajoutes, deja, refuses }, { status: 409 });
    }
    throw err;
  }

  if (ajoutes > 0) {
    const relie = await inscrireLaSource(session.tenantId, session.userId);
    if (relie) mettreAJourSesAgendas(session.tenantId, session.userId);
  }
  return NextResponse.json({ ajoutes, deja, refuses });
}
