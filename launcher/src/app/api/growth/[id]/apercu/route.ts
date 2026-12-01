import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { currentRequestSite } from "@/lib/frappe-server";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { lireSequence } from "@/lib/growth/depot";
import { lecteurDeSession, LectureFrappeError } from "@/lib/growth/frappe";
import { apercuAudience, apercuMessage } from "@/lib/growth/moteur";

/**
 * L'audience telle qu'elle est maintenant, et les messages tels qu'ils
 * partiront — avec les droits de la personne qui regarde.
 *
 * ⚠️  UN APERÇU N'INSCRIT PERSONNE ET N'ENVOIE RIEN. Il se déclenche à chaque
 *     ouverture de la fiche ; le moindre effet de bord s'y répéterait.
 */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  const s = await lireSequence(session.tenantId, id);
  if (!s) return NextResponse.json({ error: "Séquence introuvable." }, { status: 404 });

  const sid = (await cookies()).get("sid")?.value ?? "";
  if (!sid) return NextResponse.json({ error: "Votre session Frappe est absente : reconnectez-vous." }, { status: 401 });

  const boites = await boitesProposables(session.tenantId, s.createur ?? session.userId);
  const adresse = (s.boite ? boites.find((b) => b.id === s.boite) : boites.length === 1 ? boites[0] : null)?.adresse ?? "votre boîte";
  const messages = s.etapes.map((_, i) => apercuMessage(s, i, session.tenantName, adresse));

  try {
    const lecteur = lecteurDeSession(frappeBaseUrl(), await currentRequestSite(), sid);
    const audience = await apercuAudience(lecteur, s);
    return NextResponse.json({ audience, messages, adresse }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof LectureFrappeError) {
      return NextResponse.json({ error: `L'audience n'a pas pu être lue : ${err.message}`, messages, adresse }, { status: 502 });
    }
    throw err;
  }
}
