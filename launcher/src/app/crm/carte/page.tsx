import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CartePistes } from "@/components/crm/carte-pistes";
import { getSessionOrNull } from "@/lib/auth/session";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

export const metadata: Metadata = { title: "Carte — NØDE CRM" };

export const dynamic = "force-dynamic";

/**
 * La carte des pistes.
 *
 * ⚠️  Elle suit l'accès aux PISTES. La carte n'est pas une ressource du
 *     registre — `[ressource]/layout.tsx`, qui tient l'accès par écran, ne la
 *     voit pas. Un salarié à qui le Dirigeant a retiré les pistes ne doit pas
 *     les retrouver par ici : même règle, même réponse (introuvable).
 *
 *     Comme là-bas, ce n'est pas une frontière de données : la carte lit les
 *     pistes chez Frappe avec les droits de la personne.
 */
export default async function PageCarteCrm() {
  const session = await getSessionOrNull();
  if (session && !session.isManager) {
    const refusees = await pagesRefusees(session.tenantId, session.userId);
    if (!pageAutorisee(refusees, "crm", "pistes")) notFound();
  }
  return <CartePistes />;
}
