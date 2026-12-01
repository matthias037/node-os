import { NextResponse } from "next/server";

import { ConnexionAbsente } from "@/lib/facturation-electronique/connexion";
import { exigerDirigeantGestion } from "@/lib/facturation-electronique/garde";
import { ErreurPlateforme } from "@/lib/facturation-electronique/superpdp";
import { synchroniserMaintenant } from "@/lib/facturation-electronique/synchronisation";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** La passe de fond, pour cette entreprise, tout de suite. */
export async function POST() {
  const garde = await exigerDirigeantGestion();
  if (!garde.ok) return garde.response;

  // La relève tourne seule toutes les cinq minutes : ce bouton n'existe que
  // pour ne pas attendre. Le brider évite qu'un clic répété n'occupe la
  // plateforme et la file de travail pour rien.
  const trop = await enforceRateLimit("facturationSynchro", garde.session.tenantId);
  if (trop) return trop;
  try {
    return NextResponse.json(await synchroniserMaintenant(garde.session.tenantId));
  } catch (err) {
    if (err instanceof ConnexionAbsente) {
      return NextResponse.json({ error: "non_connecte", message: err.message }, { status: 409 });
    }
    const message =
      err instanceof ErreurPlateforme ? err.message : "La synchronisation n'a pas abouti.";
    console.error("[facturation-electronique] synchronisation impossible", err);
    return NextResponse.json({ error: "synchronisation", message }, { status: 502 });
  }
}
