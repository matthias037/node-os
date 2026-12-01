import { NextResponse, type NextRequest } from "next/server";

import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { saisieCreneau } from "@/lib/planning/creneaux";
import { modifierCreneau, retirerCreneau } from "@/lib/planning/depot";
import { salariesActifs } from "@/lib/planning/equipe";
import { gardeDirigeant, suivreDansLesAgendas } from "@/lib/planning/service";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 *   PATCH  { creneau }   modifier un créneau — ou le DÉPLACER : un glisser-déposer
 *                        sur un autre jour ou un autre salarié envoie le créneau
 *                        entier, à sa nouvelle place
 *   DELETE ?serie=1      le retirer, ou retirer sa série à partir de ce jour
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("planningEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const { id } = await params;
  const corps = (await request.json().catch(() => null)) as { creneau?: unknown; ancienSalarie?: unknown } | null;
  const saisie = saisieCreneau(corps?.creneau);
  if (!saisie) return NextResponse.json({ error: "saisie_invalide", message: "Ce créneau n'a pas pu être lu : vérifiez le jour et les heures." }, { status: 400 });

  const salaries = await salariesActifs(await resolveTenantTarget(session.tenantId));
  const salarie = salaries.find((s) => s.id === saisie.salarie);
  if (!salarie) return NextResponse.json({ error: "salarie_inconnu", message: "Ce salarié n'est pas (ou plus) actif dans votre entreprise." }, { status: 400 });

  const creneau = await modifierCreneau(session.tenantId, id, { ...saisie, salarieNom: salarie.nom });
  if (!creneau) return NextResponse.json({ error: "introuvable", message: "Ce créneau a été retiré entre-temps." }, { status: 404 });

  // Déplacé d'un salarié à un autre : les deux agendas changent.
  const avant = typeof corps?.ancienSalarie === "string" ? [corps.ancienSalarie] : [];
  await suivreDansLesAgendas(session.tenantId, [salarie.id, ...avant], salaries);
  return NextResponse.json({ creneau });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const garde = await gardeDirigeant();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("planningEcriture", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const { id } = await params;
  const retires = await retirerCreneau(session.tenantId, id, request.nextUrl.searchParams.get("serie") === "1");
  if (retires.length > 0) {
    const salaries = await salariesActifs(await resolveTenantTarget(session.tenantId)).catch(() => []);
    await suivreDansLesAgendas(session.tenantId, retires.map((r) => r.salarie), salaries);
  }
  return NextResponse.json({ retires: retires.length });
}
