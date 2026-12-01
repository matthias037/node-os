import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { masqueParConformite } from "@/config/ressources";
import { FicheCrm } from "@/components/crm/fiche";
import { ressourceParSlug } from "@/config/ressources";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { marchesOuvertsA } from "@/lib/marches/ouverture";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `${decodeURIComponent(id)} — NØDE CRM` };
}

export default async function PageDocumentCrm({
  params,
}: {
  params: Promise<{ ressource: string; id: string }>;
}) {
  const { ressource: slug, id } = await params;
  const r = ressourceParSlug(slug);
  if (!r || r.base !== "crm") notFound();
  // Réserve réglementaire : une ressource masquée doit être introuvable
  // PAR SON URL aussi, sinon un lien mis en favori la rouvre alors que la
  // barre latérale ne la propose plus.
  if (masqueParConformite(slug)) notFound();

  // Ce que le forfait permet, lu ICI : « Écrire » ouvre la messagerie interne
  // si le client l'a, sinon son logiciel de courrier ; « Créer un devis » n'a
  // de sens qu'avec la gestion.
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;
  // Les marchés publics — et « Compléter », livré avec eux — sont ouverts espace par espace.
  const ouvert = session ? marchesOuvertsA(session.tenantId) : false;
  return (
    <FicheCrm
      slug={slug}
      nom={decodeURIComponent(id)}
      messagerie={planAllows(plan, "mail")}
      erp={planAllows(plan, "erp")}
      // La fiche d'une affaire ne demande d'où elle vient que là où les marchés sont ouverts.
      marches={ouvert}
      registre={ouvert}
    />
  );
}
