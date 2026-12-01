import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MarchesPublics } from "@/components/crm/marches/marches-publics";
import { getSessionOrNull } from "@/lib/auth/session";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

export const metadata: Metadata = { title: "Marchés publics — NØDE CRM" };

export const dynamic = "force-dynamic";

/**
 * Les marchés publics : les annonces du BOAMP, triées d'après le métier de
 * l'entreprise.
 *
 * ⚠️  Fermée par défaut (`MARCHES_PUBLICS_ESPACES`) : un espace à qui elle
 *     n'est pas ouverte reçoit « introuvable », comme s'il avait tapé une
 *     adresse au hasard.
 *
 * ⚠️  Elle suit l'accès aux AFFAIRES. Un marché se suit en créant une affaire :
 *     un salarié à qui le Dirigeant a retiré les affaires ne doit pas les
 *     retrouver par ici — même règle que la carte avec les pistes, même
 *     réponse. Les routes (`lib/marches/garde.ts`) tiennent la même.
 */
export default async function PageMarchesPublics() {
  const session = await getSessionOrNull();
  if (!session || !marchesOuvertsA(session.tenantId)) notFound();
  if (!session.isManager) {
    const refusees = await pagesRefusees(session.tenantId, session.userId);
    if (!pageAutorisee(refusees, "crm", "affaires")) notFound();
  }
  return <MarchesPublics />;
}
