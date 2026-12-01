import { NextResponse, type NextRequest } from "next/server";

import { oublierLaDeduction } from "@/lib/marches/deduction";
import { gardeDesMarches } from "@/lib/marches/garde";
import { normaliserProfil, profilExploitable } from "@/lib/marches/profil";
import { enregistrerProfil, oublierProfil } from "@/lib/marches/suivis";

export const dynamic = "force-dynamic";

/**
 * PUT /api/crm/marches/profil — le Dirigeant règle le tri : ses métiers, sa
 * zone, les genres de marchés.
 *
 * Ce qui arrive est relu contre le référentiel du BOAMP (`normaliserProfil`) :
 * un code inconnu est ignoré, pas enregistré. Un profil sans métier est refusé
 * — il ne trierait rien, et l'écran montrerait une liste vide sans dire
 * pourquoi.
 */
export async function PUT(request: NextRequest) {
  const garde = await gardeDesMarches({ dirigeant: true });
  if (!garde.ok) return garde.response;

  const corps = (await request.json().catch(() => null)) as unknown;
  if (!corps || typeof corps !== "object") return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  const profil = normaliserProfil(corps);
  if (!profilExploitable(profil)) {
    return NextResponse.json({ error: "sans_metier", message: "Choisissez au moins un métier." }, { status: 400 });
  }
  return NextResponse.json({ profil: await enregistrerProfil(garde.session.tenantId, profil) });
}

/** DELETE — revenir au tri déduit : le réglage est retiré, rien d'autre. */
export async function DELETE() {
  const garde = await gardeDesMarches({ dirigeant: true });
  if (!garde.ok) return garde.response;
  await oublierProfil(garde.session.tenantId);
  // La déduction gardée en mémoire date peut-être d'avant un changement de SIREN : on la refait.
  oublierLaDeduction(garde.session.tenantId);
  return NextResponse.json({ ok: true });
}
