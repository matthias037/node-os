import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { conversationDe, gestesEnAttente } from "@/lib/atelier/depot";
import { fluxDeReprise } from "@/lib/atelier/flux";
import { planAllows } from "@/config/plans";
import { featureDe } from "@/lib/atelier/logiciels";
import { contexteDeTravail } from "@/lib/atelier/contexte";
import { accordSur } from "@/lib/atelier/fil";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Trancher les gestes en attente, puis reprendre le travail.
 *
 * ── Ce que le navigateur envoie, et rien d'autre ──────────────────────────
 *
 * ⚠️  « Oui » ou « non », et — pour un lot — LES IDENTIFIANTS des gestes
 *     retenus. Jamais le nom d'un outil, jamais ses paramètres : ceux-ci sont
 *     relus EN BASE, tels qu'ils ont été enregistrés au moment où la question a
 *     été posée.
 *
 *     Les accepter du client serait la faute qui vide la validation de son
 *     sens : l'écran montrerait « Envoyer un devis à Dupont », et la requête
 *     pourrait porter tout autre chose. Ce qui est validé doit être exactement
 *     ce qui a été montré.
 *
 *     Un identifiant qui ne désigne pas un geste EN ATTENTE DE CETTE
 *     CONVERSATION est simplement ignoré : il ne peut ni exécuter le geste
 *     d'une autre conversation, ni rejouer un geste déjà fait.
 *
 * ── Un geste, une seule fois ──────────────────────────────────────────────
 *
 * L'exécution vit dans `reprendreApresAccord` : chaque geste y est RÉSERVÉ par
 * une écriture conditionnelle avant d'être exécuté. Deux clics — ou deux
 * onglets — ne peuvent donc pas envoyer le même message deux fois.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }

  const travail = await contexteDeTravail(session, id);
  if (!travail) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  if (!planAllows(session.plan, featureDe(travail.origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: { accord?: unknown; gestes?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }
  const accord = corps.accord === true;

  const enAttente = await gestesEnAttente(session.tenantId, id);
  if (enAttente.length === 0) {
    return NextResponse.json({ error: "Aucun geste n'attend votre accord." }, { status: 409 });
  }

  // Les gestes retenus : uniquement des identifiants RÉELLEMENT en attente ici.
  let gestes: string[] | undefined;
  // Les gestes de la carte sur laquelle la personne a cliqué — pour un refus aussi.
  const designes = accordSur(enAttente.map((g) => g.id), corps.gestes);
  if (designes && "perime" in designes) {
    // Une carte REMPLACÉE par une correction, tranchée depuis un onglet resté
    // ouvert : rien de ce qu'elle montrait ne part, et la nouvelle carte n'est
    // ni accordée ni refusée à sa place.
    return NextResponse.json(
      { error: "Cette proposition a été remplacée par votre correction : relisez la nouvelle carte." },
      { status: 409 },
    );
  }
  if (accord && designes) {
    gestes = designes.gestes;
    // « Oui » sans rien de coché n'est pas un accord : c'est un refus.
    if (gestes.length === 0) return fluxDeReprise(travail.ctx, { accord: false });
  }

  return fluxDeReprise(travail.ctx, { accord, gestes });
}
