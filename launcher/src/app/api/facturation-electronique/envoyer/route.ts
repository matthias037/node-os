import { NextResponse, type NextRequest } from "next/server";

import { ConnexionAbsente } from "@/lib/facturation-electronique/connexion";
import { FactureIncomplete, FactureRefusee, envoyerFacture } from "@/lib/facturation-electronique/emission";
import { exigerGestion } from "@/lib/facturation-electronique/garde";
import { ErreurPlateforme } from "@/lib/facturation-electronique/superpdp";
import { FrappeServerError } from "@/lib/frappe-server";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const garde = await exigerGestion();
  if (!garde.ok) return garde.response;

  // Chaque dépôt est facturé à l'éditeur, et une facture refusée peut être
  // reproposée en boucle : le contrôle et la conversion, eux, sont consommés à
  // chaque fois, bien AVANT que l'idempotence n'entre en jeu.
  const trop = await enforceRateLimit("facturationEnvoi", garde.session.tenantId);
  if (trop) return trop;

  let facture = "";
  try {
    const corps = (await request.json()) as { facture?: unknown };
    facture = typeof corps.facture === "string" ? corps.facture.trim() : "";
  } catch {
    /* corps illisible : traité comme absent */
  }
  if (!facture || facture.length > 140) {
    return NextResponse.json({ error: "facture_manquante", message: "Quelle facture envoyer ?" }, { status: 400 });
  }

  try {
    return NextResponse.json(await envoyerFacture(garde.session, facture));
  } catch (err) {
    if (err instanceof ConnexionAbsente) {
      return NextResponse.json({ error: "non_connecte", message: err.message }, { status: 409 });
    }
    if (err instanceof FactureIncomplete) {
      return NextResponse.json(
        { error: "facture_incomplete", message: err.message, problemes: err.problemes },
        { status: 422 },
      );
    }
    if (err instanceof FactureRefusee) {
      return NextResponse.json(
        { error: "facture_refusee", message: err.message, problemes: err.remarques },
        { status: 422 },
      );
    }
    if (err instanceof FrappeServerError) {
      // 403/404 d'ERPNext : la personne n'a pas accès à cette facture.
      const refus = err.status === 403 || err.status === 404;
      return NextResponse.json(
        {
          error: refus ? "facture_inaccessible" : "erp_injoignable",
          message: refus
            ? "Cette facture est introuvable, ou vous n'y avez pas accès."
            : "Votre espace de gestion ne répond pas. Réessayez dans un instant.",
        },
        { status: refus ? 404 : 502 },
      );
    }
    if (err instanceof ErreurPlateforme) {
      return NextResponse.json({ error: "plateforme", message: err.message }, { status: 502 });
    }
    console.error("[facturation-electronique] envoi impossible", err);
    return NextResponse.json(
      { error: "envoi_impossible", message: "L'envoi n'a pas abouti. Rien n'est parti." },
      { status: 500 },
    );
  }
}
