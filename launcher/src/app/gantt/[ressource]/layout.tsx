import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

/**
 * Contrôle d'accès par écran.
 *
 * ── Pourquoi ICI, au niveau `[ressource]` ──────────────────────────────────
 *
 * C'est le seul gabarit qui connaît le slug demandé : le gabarit du module ne
 * le voit pas, et les quatre pages filles le répéteraient quatre fois — donc
 * douze fois pour trois modules, avec la certitude qu'une finirait oubliée.
 *
 * Il couvre du même coup la liste, la création, la fiche et la modification :
 * elles sont toutes en dessous.
 *
 * ⚠️  `notFound()` et non une redirection : dire « accès refusé » révèle
 *     qu'il y a quelque chose à refuser. Un salarié à qui l'on a retiré la paie
 *     n'a pas à savoir que l'écran existe.
 *
 * ⚠️  Ce n'est pas une frontière de DONNÉES — voir `lib/tenancy/acces-pages.ts`.
 *     Le verrou réel reste le rôle Frappe.
 */
export const dynamic = "force-dynamic";

export default async function LayoutRessource({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ressource: string }>;
}) {
  const { ressource: slug } = await params;
  const session = await getSessionOrNull();

  // Le Dirigeant n'est jamais restreint : il est celui qui décide des accès, et
  // se verrouiller soi-même hors d'un écran n'aurait aucun sens.
  if (session && !session.isManager) {
    const refusees = await pagesRefusees(session.tenantId, session.userId);
    if (!pageAutorisee(refusees, "gantt", slug)) notFound();
  }

  return <>{children}</>;
}
