import "server-only";

import { NextResponse } from "next/server";

import { requireFeature, type Guard, type ServerSession } from "@/lib/auth/session";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { pageAutorisee, pagesRefusees } from "@/lib/tenancy/acces-pages";

/**
 * La garde commune aux routes des marchés publics.
 *
 * Quatre conditions, dans cet ordre :
 *
 *   1. une session, et le CRM dans le forfait (`requireFeature`) ;
 *   2. la fonction ouverte à cet espace (`MARCHES_PUBLICS_ESPACES`) — sinon
 *      « introuvable », comme la page : un espace à qui elle n'est pas ouverte
 *      n'a pas à apprendre qu'elle existe ;
 *   3. pour un salarié, l'accès aux AFFAIRES : un marché se suit en créant une
 *      affaire, et un salarié à qui le Dirigeant a retiré les affaires ne les
 *      retrouve pas par ici (même règle que la carte avec les pistes) ;
 *   4. pour les réglages, le Dirigeant.
 */
export async function gardeDesMarches(options: { dirigeant?: boolean } = {}): Promise<Guard<ServerSession>> {
  const garde = await requireFeature("crm");
  if (!garde.ok) return garde;
  const { session } = garde;

  const introuvable = (): Guard<ServerSession> => ({ ok: false, response: NextResponse.json({ error: "introuvable" }, { status: 404 }) });
  if (!marchesOuvertsA(session.tenantId)) return introuvable();

  if (!session.isManager) {
    if (options.dirigeant) return { ok: false, response: NextResponse.json({ error: "forbidden_manager_only" }, { status: 403 }) };
    const refusees = await pagesRefusees(session.tenantId, session.userId);
    if (!pageAutorisee(refusees, "crm", "affaires")) return introuvable();
  }
  return garde;
}
