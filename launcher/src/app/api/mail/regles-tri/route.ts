import { after, NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { reglesVisibles, supprimerRegle } from "@/lib/mail/tri";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * Les règles de tri posées par les personnes : les lire, en retirer une.
 *
 * Il n'y a pas de POST : une règle se pose depuis la liste des messages
 * (« Ranger dans… », case « faire de même pour cet expéditeur »), là où l'on
 * voit le message qui la motive. Un formulaire « ajouter une règle » à froid
 * ferait taper des adresses de mémoire, avec les fautes que cela implique.
 *
 * Le droit est celui de LIRE la boîte, décidé dans `lib/mail/tri.ts` à partir
 * des comptes autorisés — le même filtre que la liste des messages.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  return NextResponse.json({ regles: await reglesVisibles(tenantId, { userId, isManager }) });
}

export async function DELETE(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }
  const compteFrappe = typeof corps.compteFrappe === "string" ? corps.compteFrappe.trim().slice(0, 140) : "";
  const expediteur = typeof corps.expediteur === "string" ? corps.expediteur.trim().slice(0, 320) : "";
  if (!compteFrappe || !expediteur) {
    return NextResponse.json({ error: "Règle non désignée." }, { status: 400 });
  }

  // Même seau que le rangement : retirer une règle relance une passe entière.
  const trop = await enforceRateLimit("mailTri", userId);
  if (trop) return trop;

  const r = await supprimerRegle(tenantId, { userId, isManager }, compteFrappe, expediteur);
  // `false` = hors de ses boîtes OU inexistante. On ne distingue pas : dire
  // « cette règle existe mais pas pour vous » renseignerait sur le courrier
  // d'un collègue.
  if (!r) return NextResponse.json({ error: "Règle introuvable." }, { status: 404 });

  // Les messages de cet expéditeur reviennent au tri automatique APRÈS la
  // réponse : deux cents étiquettes à retirer ne font pas attendre le clic.
  after(() => r.suite().catch((err) => console.error("[mail-tri] retour au tri automatique interrompu", err)));
  return NextResponse.json({ ok: true });
}
