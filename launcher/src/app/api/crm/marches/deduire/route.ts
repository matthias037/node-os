import { NextResponse, type NextRequest } from "next/server";

import { sirenValide } from "@/lib/facturation-electronique/identifiants";
import { profilDepuisSiren } from "@/lib/marches/deduction";
import { gardeDesMarches } from "@/lib/marches/garde";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/marches/deduire — `{ siren }` : le tri qu'on proposerait à
 * cette entreprise d'après son SIREN.
 *
 * Rien n'est enregistré : la réponse remplit le panneau de réglage, et c'est
 * le Dirigeant qui enregistre — ou corrige d'abord.
 *
 * Le SIREN part au registre public des entreprises (`recherche-entreprises.
 * api.gouv.fr`) depuis NOTRE serveur ; il n'est gardé nulle part ici. Bridé :
 * c'est un geste, pas une ouverture de page, et il appelle un service de l'État.
 */
export async function POST(request: NextRequest) {
  const garde = await gardeDesMarches({ dirigeant: true });
  if (!garde.ok) return garde.response;

  const limite = await enforceRateLimit("connecteurs", garde.session.tenantId);
  if (limite) return limite;

  const corps = (await request.json().catch(() => null)) as { siren?: unknown } | null;
  const siren = typeof corps?.siren === "string" ? corps.siren.replace(/\s/g, "") : "";
  if (!sirenValide(siren)) {
    return NextResponse.json({ error: "siren_invalide", message: "Un SIREN compte neuf chiffres." }, { status: 400 });
  }

  const trouve = await profilDepuisSiren(siren, garde.session.tenantName);
  if (!trouve) {
    return NextResponse.json({ error: "siren_inconnu", message: "Le registre des entreprises ne connaît pas ce SIREN, ou ne répond pas." }, { status: 404 });
  }
  return NextResponse.json({
    profil: trouve.deduit.profil,
    metiersDApres: trouve.deduit.metiersDApres,
    // `nom` est vide quand l'entreprise s'est opposée à la diffusion de son nom : l'écran dit alors « votre entreprise ».
    entreprise: { nom: trouve.fiche.nom, naf: trouve.fiche.naf, departement: trouve.deduit.departementDuSiege },
  });
}
