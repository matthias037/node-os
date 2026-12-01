import { NextResponse } from "next/server";

import { sourcesOuvertes } from "@/config/connecteurs";
import { SOURCES_DU_CALENDRIER, versEcheance, type Echeance } from "@/lib/agenda/echeances";
import { lireAgenda } from "@/lib/agenda/lecture";
import { requireSession } from "@/lib/auth/session";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * GET /api/agenda/echeances — les relances du CRM et les congés de la personne
 * connectée, pour le calendrier de Projets (`lib/agenda/echeances.ts`).
 *
 * La lecture est CELLE de l'agenda relié (`lireAgenda`) : un mois en arrière,
 * treize en avant, filtrée sur la personne. Les droits sont recalculés ici,
 * comme à chaque lecture du lien : forfait, rôle, écrans retirés. Les absences
 * de l'équipe restent au Dirigeant.
 *
 * ⚠️  Une source que Frappe refuse (doctype absent, droit manquant) est écartée
 *     sans emporter les autres ; une panne de Frappe répond 502, et le
 *     calendrier garde ses tâches et ses rendez-vous — ce sont d'autres lectures.
 */
export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  try {
    const retires = await ecransRetiresPour(session);
    const ouvertes = new Set(
      sourcesOuvertes({ plan: session.plan, estDirigeant: session.isManager, ecransRetires: retires }).map((s) => s.cle),
    );
    const sources = SOURCES_DU_CALENDRIER.filter((s) => ouvertes.has(s));
    if (sources.length === 0) return NextResponse.json({ echeances: [] });

    const cible = await resolveTenantTarget(session.tenantId);
    const { elements } = await lireAgenda({
      lire: (doctype, params) => listDocsOnTarget(cible, doctype, params),
      courriel: session.email,
      sources,
      // Des chemins relatifs : on est DANS l'espace, le lien reste dans l'onglet.
      contexte: { domaine: "node-os", lienDe: (chemin) => chemin },
      aujourdhui: horodatageFrappe().slice(0, 10),
    });
    const echeances = elements.map(versEcheance).filter((e): e is Echeance => e !== null);
    return NextResponse.json({ echeances }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[agenda] échéances du calendrier illisibles", err);
    return NextResponse.json({ error: "frappe_injoignable" }, { status: 502 });
  }
}
