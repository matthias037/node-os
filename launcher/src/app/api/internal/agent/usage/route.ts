import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { recordLlmUsage } from "@/lib/llm/usage-recorder";
import { refundCredits } from "@/lib/credits/credits-service";
import { agentOf } from "@/config/agents";

/**
 * POST /api/internal/agent/usage
 *
 * Ce que la sollicitation a réellement coûté — et, si elle a échoué, le
 * remboursement.
 *
 * ── Pourquoi les plateformes d'agents DOIVENT appeler ici ───────────────────
 *
 * Elles paient le fournisseur en jetons ; le client, lui, paie en crédits. Les
 * deux n'ont aucun rapport mécanique : une même sollicitation à 3 crédits peut
 * coûter dix fois plus selon la longueur du contexte envoyé au modèle.
 *
 * `NODE-ai-agent-platform` collectait déjà ces jetons dans son `usage_tracker`,
 * mais ne les transmettait à personne : la dépense n'apparaissait NULLE PART.
 * Le tableau de bord d'exploitation affichait donc une marge fausse — il ne
 * comptait que la conversation du launcher.
 *
 * ── Échec et remboursement ──────────────────────────────────────────────────
 *
 * `succeeded: false` rembourse le débit référencé par `ref`. Le remboursement
 * est idempotent : le rejeu d'un rapport ne crédite pas deux fois.
 *
 * ⚠️  On enregistre la consommation MÊME en cas d'échec, et c'est voulu : les
 *     jetons envoyés avant l'erreur ont bel et bien été facturés par le
 *     fournisseur. Ne compter que les réussites sous-estimerait la dépense
 *     exactement quand elle dérape.
 */
export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => ({}))) as {
    tenantId?: string;
    userId?: string | null;
    agentId?: string;
    ref?: string;
    succeeded?: boolean;
    provider?: string;
    model?: string;
    promptTokens?: number;
    completionTokens?: number;
    latencyMs?: number | null;
    failureReason?: string;
  };

  const tenantId = body.tenantId?.trim() ?? "";
  const agentId = body.agentId?.trim().toLowerCase() ?? "";

  if (!tenantId || !agentId) {
    return NextResponse.json(
      { error: "missing_parameters", message: "tenantId et agentId sont requis." },
      { status: 400 },
    );
  }

  const agent = agentOf(agentId);
  if (!agent) {
    return NextResponse.json(
      { error: "unknown_agent", message: `Agent « ${agentId} » inconnu.` },
      { status: 404 },
    );
  }

  const promptTokens = Math.max(0, Math.floor(body.promptTokens ?? 0));
  const completionTokens = Math.max(0, Math.floor(body.completionTokens ?? 0));

  // Un rapport sans jetons est légitime — l'agent a pu répondre depuis son cache
  // ou échouer avant tout appel au modèle. On n'écrit alors pas de ligne de
  // coût, qui serait un zéro trompeur dans la répartition par modèle.
  if (promptTokens > 0 || completionTokens > 0) {
    await recordLlmUsage({
      tenantId,
      userId: body.userId ?? null,
      // Préfixé : dans le tableau de bord, `agent:crm` se distingue d'un
      // appel de conversation, alors que le modèle utilisé peut être le même.
      feature: `agent:${agent.id}`,
      provider: body.provider?.trim() || "mistral",
      model: body.model?.trim() || "inconnu",
      promptTokens,
      completionTokens,
      latencyMs: body.latencyMs ?? null,
    });
  }

  let refunded = false;

  if (body.succeeded === false && body.ref) {
    try {
      await refundCredits({
        tenantId,
        // `userId` est requis : le remboursement est rattaché à la personne qui
        // a été débitée, pas à un compte de service anonyme.
        userId: body.userId ?? "",
        ref: body.ref,
        reason: `agent_${agent.id}_failed`,
      });
      refunded = true;
      console.warn(
        `[agent] ${agent.id} en échec pour le tenant ${tenantId} — crédits remboursés ` +
          `(ref=${body.ref})${body.failureReason ? ` : ${body.failureReason}` : ""}`,
      );
    } catch (err) {
      // Le remboursement compte plus que le rapport : on le signale fort, sans
      // faire échouer l'appel, sans quoi la plateforme d'agents réessaierait et
      // recréerait des lignes de consommation en double.
      console.error(
        `[agent] REMBOURSEMENT ÉCHOUÉ ref=${body.ref} tenant=${tenantId} — ` +
          "intervention manuelle requise",
        err,
      );
    }
  }

  return NextResponse.json({ recorded: true, refunded });
}
