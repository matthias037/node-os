import { NextResponse, type NextRequest } from "next/server";

import { LONGUEUR_DU_METIER, metierEnClairPropre } from "@/lib/marches/fiche";
import { ecrireLeMetier } from "@/lib/marches/fiches-depot";
import { gardeDesMarches } from "@/lib/marches/garde";
import { tableauOuvertA } from "@/lib/marches/ouverture";

export const dynamic = "force-dynamic";

/**
 * PUT /api/crm/marches/metier — le Dirigeant dit son métier en une phrase :
 * c'est d'après elle que l'assistant juge si un marché est « son métier ».
 *
 * Une phrase vide efface le réglage : l'assistant juge alors d'après les
 * métiers du tri. Les avis déjà rendus ne sont pas effacés ici — ils portent
 * l'empreinte de l'ancien métier, ne se montrent plus, et sont rejugés à la
 * prochaine ouverture de la liste.
 *
 * ⚠️  Ce qui est écrit ici PART au modèle, avec les fiches à juger. Le bouclier
 *     du point de sortie masque une adresse ou un téléphone qui s'y seraient
 *     glissés ; la phrase est bornée à quatre cents caractères, sur une ligne.
 */
export async function PUT(request: NextRequest) {
  const garde = await gardeDesMarches({ dirigeant: true });
  if (!garde.ok) return garde.response;
  const { tenantId } = garde.session;
  // Sans tableau de bord, pas d'assistant : la route n'existe pas pour cet espace.
  if (!tableauOuvertA(tenantId)) return NextResponse.json({ error: "introuvable" }, { status: 404 });

  const corps = (await request.json().catch(() => null)) as { metier?: unknown } | null;
  if (!corps || typeof corps !== "object" || typeof corps.metier !== "string") return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  if (corps.metier.length > LONGUEUR_DU_METIER * 2) return NextResponse.json({ error: "trop_long", message: `Votre métier tient en ${LONGUEUR_DU_METIER} caractères.` }, { status: 400 });

  return NextResponse.json({ metier: await ecrireLeMetier(tenantId, metierEnClairPropre(corps.metier)) });
}
