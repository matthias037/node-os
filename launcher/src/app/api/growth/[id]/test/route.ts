import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { ExpediteurIntrouvableError } from "@/lib/autopilot/expediteur";
import { CompteMailError } from "@/lib/mail/comptes";
import { lireSequence } from "@/lib/growth/depot";
import { envoyerTest } from "@/lib/growth/moteur";

/**
 * « M'envoyer ce message » : l'étape choisie, à la personne connectée, avec
 * des données d'exemple — depuis la boîte de la séquence. Rien d'autre ne
 * change : aucun inscrit, aucun crédit.
 */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  let corps: { etape?: number };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    corps = {};
  }

  const s = await lireSequence(session.tenantId, id);
  if (!s) return NextResponse.json({ error: "Séquence introuvable." }, { status: 404 });

  try {
    const r = await envoyerTest({
      tenantId: session.tenantId,
      tenantNom: session.tenantName,
      userId: session.userId,
      email: session.email,
      sequence: s,
      etapeIndex: Math.max(0, Math.round(Number(corps.etape ?? 0))),
    });
    return NextResponse.json({ success: true, destinataire: session.email, expediteur: r.expediteur });
  } catch (err) {
    if (err instanceof ExpediteurIntrouvableError || err instanceof CompteMailError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    console.error("[growth] message de test impossible", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Le message de test n'est pas parti." }, { status: 502 });
  }
}
