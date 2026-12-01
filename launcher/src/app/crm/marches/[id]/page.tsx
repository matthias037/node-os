import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DossierDuMarche } from "@/components/crm/marches/dossier-du-marche";
import { planAllows, type PlanId } from "@/config/plans";
import { getSessionOrNull } from "@/lib/auth/session";
import { identifiantValide } from "@/lib/marches/annonce";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Marché n° ${decodeURIComponent(id)} — NØDE CRM` };
}

/**
 * Le dossier d'un marché public : tout ce que l'avis dit, et les étapes de la
 * réponse.
 *
 * ⚠️  Les mêmes portes que la liste (`../page.tsx`) : fermée par défaut
 *     (`MARCHES_PUBLICS_ESPACES`), et elle suit l'accès aux AFFAIRES. Un numéro
 *     qui n'a pas la forme d'un avis est « introuvable » avant tout appel.
 */
export default async function PageDossierDuMarche({ params }: { params: Promise<{ id: string }> }) {
  const { id: brut } = await params;
  const id = decodeURIComponent(brut);
  const session = await getSessionOrNull();
  if (!session || !marchesOuvertsA(session.tenantId) || !identifiantValide(id)) notFound();
  if (!session.isManager) {
    const refusees = await pagesRefusees(session.tenantId, session.userId);
    if (!pageAutorisee(refusees, "crm", "affaires")) notFound();
  }
  return <DossierDuMarche id={id} messagerie={planAllows((session.plan ?? "en_attente") as PlanId, "mail")} />;
}
