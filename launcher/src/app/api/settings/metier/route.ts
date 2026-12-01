import { NextResponse, type NextRequest } from "next/server";

import { planAllows } from "@/config/plans";
import { estUnMetier } from "@/config/metiers";
import { requireManager } from "@/lib/auth/session";
import { ECRANS_MINIMUM, ecransAffiches, ecransDuMetier, reglageDepuisLesCoches } from "@/lib/metier/composition";
import { enregistrerLeReglage } from "@/lib/metier/depot";

export const dynamic = "force-dynamic";

/**
 * PUT /api/settings/metier — le Dirigeant choisit le métier de l'entreprise et
 * les écrans que son ERP affiche.
 *
 * ── Ce qui arrive, et ce qui en est gardé ───────────────────────────────────
 *
 * `{ metier, ecrans }` : un métier du catalogue, et la liste des écrans COCHÉS
 * tels qu'il les a sous les yeux. Sans liste, ce sont ceux du métier. Tout est
 * relu contre le catalogue (`reglageDepuisLesCoches`) : un métier inconnu est
 * refusé, la clé d'un écran qui n'existe pas est ignorée — on n'enregistre pas
 * un réglage sur un écran qu'aucun menu ne saurait montrer.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * `requireManager()` lit le rôle en base. Le réglage vaut pour TOUTE
 * l'entreprise, lui compris : un salarié n'a pas à décider de ce que l'ERP
 * propose à ses collègues.
 *
 * ⚠️  Ce n'est pas une frontière : ce réglage dit ce que l'interface propose.
 *     Il ne retire aucun droit et ne supprime aucun document.
 */
export async function PUT(request: NextRequest) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Sans ERP au forfait, il n'y a rien à composer — et l'écran n'est pas montré.
  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json({ error: "hors_forfait", message: "L'ERP ne fait pas partie de votre forfait." }, { status: 403 });
  }

  const corps = (await request.json().catch(() => null)) as { metier?: unknown; ecrans?: unknown } | null;
  if (!corps || typeof corps !== "object") {
    return NextResponse.json({ error: "demande_invalide", message: "Demande illisible." }, { status: 400 });
  }
  if (!estUnMetier(corps.metier)) {
    return NextResponse.json({ error: "metier_inconnu", message: "Ce métier n'existe pas." }, { status: 400 });
  }

  const coches = Array.isArray(corps.ecrans)
    ? corps.ecrans.filter((e): e is string => typeof e === "string")
    : ecransDuMetier(corps.metier);
  const reglage = reglageDepuisLesCoches(corps.metier, coches);
  const affiches = ecransAffiches(reglage);
  if (affiches.length < ECRANS_MINIMUM) {
    return NextResponse.json({ error: "aucun_ecran", message: "Gardez au moins un écran." }, { status: 400 });
  }

  try {
    const ecrit = await enregistrerLeReglage(session.tenantId, reglage);
    return NextResponse.json({ reglage: ecrit, affiches });
  } catch (err) {
    console.error(`[metier] tenant ${session.tenantId} — réglage non enregistré`, err);
    return NextResponse.json({ error: "non_enregistre", message: "Le réglage n'a pas pu être enregistré. Réessayez." }, { status: 500 });
  }
}
