import { NextResponse, type NextRequest } from "next/server";

import { lireConnexion } from "@/lib/facturation-electronique/connexion";
import { factureEmise, listerFactures } from "@/lib/facturation-electronique/depot";
import { exigerGestion } from "@/lib/facturation-electronique/garde";
import { plateformeDisponible } from "@/lib/facturation-electronique/superpdp";

export const dynamic = "force-dynamic";

/**
 * L'état de la facturation électronique de l'espace, et — si `document` est
 * donné — celui d'une facture de vente.
 *
 * Sert à la fiche d'une facture comme à l'écran des paramètres. Ne rend JAMAIS
 * de jeton : `lireConnexion` n'en lit pas.
 */
export async function GET(request: NextRequest) {
  const garde = await exigerGestion();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const connexion = await lireConnexion(session.tenantId);
  const document = (request.nextUrl.searchParams.get("document") ?? "").trim();

  const facture =
    document && connexion
      ? await factureEmise(session.tenantId, connexion.environnement, "Sales Invoice", document)
      : null;

  // ── Les listes sont réservées au Dirigeant ───────────────────────────────
  //
  // `fe_factures` est NOTRE table : les permissions d'ERPNext ne s'y appliquent
  // pas. Sans ce contrôle, n'importe quel salarié lisait les fournisseurs de
  // l'entreprise, les numéros et les montants de leurs factures — ce que l'ERP
  // lui refuse par ailleurs. L'écran, lui, était bien réservé : le masquage
  // n'était donc que visuel.
  const avecListes = request.nextUrl.searchParams.get("listes") === "1" && session.isManager;
  return NextResponse.json({
    configuree: plateformeDisponible(garde.session.tenantId),
    dirigeant: session.isManager,
    connexion,
    facture,
    ...(avecListes
      ? {
          emises: await listerFactures(session.tenantId, "emise"),
          recues: await listerFactures(session.tenantId, "recue"),
        }
      : {}),
  });
}
