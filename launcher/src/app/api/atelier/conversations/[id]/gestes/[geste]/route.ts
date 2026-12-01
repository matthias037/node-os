import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { cadreDeConversation, conversationDe, filDeConversation, retoucherGeste } from "@/lib/atelier/depot";
import { outilParNom } from "@/lib/atelier/outils";
import { champsModifiables, retoucher } from "@/lib/atelier/registre";
import { planAllows } from "@/config/plans";
import { estOrigine, featureDe } from "@/lib/atelier/logiciels";
import { detailDePrudence, type DetailGeste } from "@/lib/atelier/fil";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

/**
 * Retoucher À LA MAIN un geste qui attend un accord — l'objet et le texte d'un
 * e-mail, avant de l'accepter (sa demande du 17/10/2026).
 *
 * ── Ce qui se retouche, et ce qui ne se retouche pas ──────────────────────
 *
 * Seuls les champs que l'outil déclare (`Outil.modifiables`). Un destinataire,
 * une boîte d'envoi, un montant ne se changent pas ici : ce sont eux que les
 * gardes de l'outil établissent. Pour cela, la personne ÉCRIT à l'assistant, qui
 * refait le geste — contrôlé — et le propose sur une nouvelle carte.
 *
 * ⚠️  La réponse rend ce qui est ENREGISTRÉ — aperçu, détail, champs —, et c'est
 *     cela que la carte affiche. L'accord, lui, ne porte toujours que des
 *     identifiants : ce qui part est relu en base, donc exactement la version
 *     retouchée que la personne a sous les yeux.
 *
 * ⚠️  Rien n'est exécuté, rien n'est facturé : aucun modèle n'est appelé.
 */
export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string; geste: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id, geste } = await ctx.params;

  if (!UUID.test(id) || !UUID.test(geste)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }
  const cadre = await cadreDeConversation(session.tenantId, id);
  const origine = cadre && estOrigine(cadre.origine) ? cadre.origine : "atelier";
  if (!planAllows(session.plan, featureDe(origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: { valeurs?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }
  const valeurs =
    corps.valeurs && typeof corps.valeurs === "object" && !Array.isArray(corps.valeurs)
      ? (corps.valeurs as Record<string, unknown>)
      : {};

  // Le geste, relu dans CETTE conversation : un identifiant d'ailleurs ne résout rien.
  const m = (await filDeConversation(session.tenantId, id)).find((x) => x.id === geste && x.role === "outil");
  if (!m || m.outilStatut !== "en_attente") {
    return NextResponse.json({ error: "Ce geste n'attend plus votre accord." }, { status: 409 });
  }
  const outil = outilParNom(m.outilNom ?? "");
  const r = retoucher(outil, m.outilParams ?? {}, valeurs);
  if ("refus" in r) return NextResponse.json({ error: r.refus }, { status: 400 });

  if (!(await retoucherGeste(session.tenantId, id, geste, r.params))) {
    return NextResponse.json({ error: "Ce geste n'attend plus votre accord." }, { status: 409 });
  }

  let details: DetailGeste[] = [];
  try {
    details = (await outil?.details?.(r.params, { tenantId: session.tenantId, conversationId: id })) ?? [];
  } catch {
    details = [];
  }
  const prudence = detailDePrudence((m.outilResultat as { accord_demande?: unknown } | null)?.accord_demande);
  return NextResponse.json({
    apercu: outil ? outil.apercu(r.params) : (m.outilNom ?? ""),
    details: prudence ? [prudence, ...details] : details,
    modifiables: champsModifiables(outil, r.params),
  });
}
