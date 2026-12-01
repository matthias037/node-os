import { NextResponse, type NextRequest } from "next/server";

import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { noterFactureAchat, receptionParId } from "@/lib/facturation-electronique/depot";
import { exigerDirigeantGestion } from "@/lib/facturation-electronique/garde";
import { creerFactureAchat } from "@/lib/facturation-electronique/synchronisation";

export const dynamic = "force-dynamic";

/**
 * Retente la création de la facture d'achat d'une facture REÇUE — quand la
 * passe de fond a échoué (fournisseur à compléter, compte manquant) et que la
 * cause a été corrigée.
 */
export async function POST(request: NextRequest) {
  const garde = await exigerDirigeantGestion();
  if (!garde.ok) return garde.response;
  const { tenantId } = garde.session;

  let id = "";
  try {
    const corps = (await request.json()) as { id?: unknown };
    id = typeof corps.id === "string" ? corps.id : "";
  } catch {
    /* traité comme absent */
  }
  // La forme exacte d'un uuid : `------…` passait le filtre précédent et
  // faisait rendre 500 par PostgreSQL au lieu d'un refus propre.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  const recue = await receptionParId(tenantId, id);
  if (!recue) return NextResponse.json({ error: "introuvable" }, { status: 404 });
  if (recue.document) return NextResponse.json({ document: recue.document });

  try {
    const target = await resolveTenantTarget(tenantId);
    const document = await creerFactureAchat(target, recue.contenu, recue.idPlateforme, recue.environnement);
    await noterFactureAchat(tenantId, id, { document });
    return NextResponse.json({ document });
  } catch (err) {
    // Le détail va dans les journaux, pas dans le navigateur : un refus de
    // Frappe porte un fragment de trace Python, qui ne dit rien d'utile à la
    // personne et renseigne sur nos entrailles.
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[facturation-electronique] brouillon d'achat refusé (${id}) :`, message);
    await noterFactureAchat(tenantId, id, { erreur: message });
    return NextResponse.json(
      {
        error: "creation_impossible",
        message:
          "La facture d'achat n'a pas pu être créée. Le motif est indiqué sous la facture, dans la liste.",
      },
      { status: 422 },
    );
  }
}
