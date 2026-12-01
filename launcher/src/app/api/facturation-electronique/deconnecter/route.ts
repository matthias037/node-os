import { NextResponse } from "next/server";

import { deconnecter } from "@/lib/facturation-electronique/connexion";
import { exigerDirigeantGestion } from "@/lib/facturation-electronique/garde";

export const dynamic = "force-dynamic";

/**
 * Coupe la connexion : le jeton est révoqué chez la plateforme, la ligne est
 * supprimée ici. Le registre des factures, lui, reste — c'est un historique.
 *
 * ⚠️  Cela ne retire PAS l'entreprise de l'annuaire : ses fournisseurs continuent
 *     de lui adresser leurs factures chez la plateforme. L'écran le dit.
 */
export async function POST() {
  const garde = await exigerDirigeantGestion();
  if (!garde.ok) return garde.response;
  await deconnecter(garde.session.tenantId);
  return NextResponse.json({ ok: true });
}
