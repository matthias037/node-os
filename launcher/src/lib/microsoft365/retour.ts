import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import { noterApprobation } from "@/lib/comptes-relies/depot";
import { pageDeRetour } from "@/lib/comptes-relies/page-de-retour";
import { lireEtatDApprobation } from "@/lib/microsoft365/approbation";
import { usagesOuverts } from "@/lib/microsoft365/ouvertures";

/**
 * Le retour de l'ADMINISTRATEUR Microsoft 365 d'une entreprise, après l'écran
 * où il approuve NØDE OS pour toute son organisation.
 *
 * Il arrive à l'adresse de retour de la connexion, comme la liaison d'une
 * personne (`lib/comptes-relies/retour.ts`) ; c'est le préfixe de l'état qui le
 * distingue. Celui qui arrive n'a peut-être aucun compte NØDE OS : la réponse
 * est une page qui ne dépend de rien.
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'administrateur revient de l'écran d'approbation. */
export async function retourDApprobation(request: NextRequest, etat: string): Promise<NextResponse> {
  const q = request.nextUrl.searchParams;
  const tenantId = lireEtatDApprobation(etat, new Date());
  if (!tenantId) {
    return pageDeRetour(
      "Ce lien d'approbation n'est plus valable",
      ["Il a plus de trente jours, ou il a été altéré. Demandez-en un nouveau à la personne qui vous l'a transmis : il se copie depuis NØDE OS, écran « Connecteurs »."],
      410,
    );
  }

  const erreur = q.get("error");
  if (erreur || q.get("admin_consent")?.toLowerCase() !== "true") {
    return pageDeRetour("NØDE OS n'a pas été approuvé", [
      "Microsoft n'a pas enregistré d'approbation : la fenêtre a été refermée, ou le compte utilisé n'est pas administrateur de votre Microsoft 365.",
      "Rien n'a été modifié. Vous pouvez rouvrir le même lien avec un compte administrateur.",
    ]);
  }

  // Ce que le lien demandait : les fonctions ouvertes à cette entreprise.
  const usages = usagesOuverts(tenantId);
  if (usages.length > 0) {
    const annuaire = q.get("tenant");
    try {
      // ⚠️  Une information pour l'écran, jamais une autorisation : ce paramètre
      //     d'adresse n'est pas une preuve, Microsoft le dit lui-même.
      await noterApprobation(tenantId, annuaire && GUID.test(annuaire) ? annuaire.toLowerCase() : null, usages);
    } catch (err) {
      console.error("[microsoft365] approbation non notée", err);
    }
  }

  return pageDeRetour("NØDE OS est approuvé pour votre organisation", [
    "Chaque personne de l'entreprise peut maintenant relier son compte Microsoft 365 depuis NØDE OS, sans rien avoir à approuver.",
    "Vous pouvez retirer cette approbation à tout moment dans le centre d'administration Microsoft Entra, sous « Applications d'entreprise ».",
    "Vous pouvez fermer cette page.",
  ]);
}
