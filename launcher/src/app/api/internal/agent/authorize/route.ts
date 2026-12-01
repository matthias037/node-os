import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { authorizeAgentCall } from "@/lib/agents/agent-session";
import { debitCredits, InsufficientCreditsError } from "@/lib/credits/credits-service";
import { resolveAiConfig } from "@/lib/ai/preferences";

/**
 * POST /api/internal/agent/authorize
 *
 * Porte d'entrée unique des plateformes d'agents (`NODE-ai-agent-platform` et
 * consorts). En un appel : qui parle, à quel espace, avec quel forfait, et
 * a-t-il les crédits ?
 *
 * ── Pourquoi autorisation ET débit dans le même appel ───────────────────────
 *
 * Les séparer laisserait une fenêtre entre le « oui » et le prélèvement.
 * Plusieurs sollicitations lancées en parallèle passeraient toutes la
 * vérification avant qu'aucune n'ait débité, et le solde tomberait sous zéro —
 * c'est le défaut classique du compteur lu puis écrit.
 *
 * `debitCredits` fait le contrôle et le prélèvement dans un `UPDATE …
 * WHERE balance >= amount` : une seule requête, donc pas de fenêtre.
 *
 * ── Le `ref` est la pièce maîtresse ─────────────────────────────────────────
 *
 * Renvoyé à l'appelant, il sert à REMBOURSER si l'agent échoue ensuite. Sans
 * lui, un incident côté agent ferait payer au client une réponse qu'il n'a
 * jamais reçue. Il rend aussi le débit idempotent : rejouer le même `ref` ne
 * prélève pas deux fois.
 */
export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => ({}))) as {
    agentId?: string;
    /** Action au tarif particulier. Le PRIX reste décidé ici, pas par l'appelant. */
    action?: string;
    site?: string;
    host?: string;
    sid?: string;
    /** `true` pour connaître le verdict SANS prélever (affichage d'un écran). */
    dryRun?: boolean;
  };

  const agentId = body.agentId?.trim() ?? "";
  const sid = body.sid?.trim() ?? "";

  if (!agentId || !sid) {
    return NextResponse.json(
      { error: "missing_parameters", message: "agentId et sid sont requis." },
      { status: 400 },
    );
  }

  const auth = await authorizeAgentCall({
    agentId,
    action: body.action,
    site: body.site,
    host: body.host,
    sid,
  });

  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, message: auth.message },
      { status: auth.status },
    );
  }

  const { context } = auth;

  // ── Configuration IA, résolue côté serveur ────────────────────────────────
  //
  // Renvoyée ICI plutôt que lue par la plateforme d'agents pour trois raisons :
  //
  //   • le tenant ET l'utilisateur viennent d'être authentifiés (site + sid
  //     revalidés par Frappe) — un second appel devrait refaire ce travail ;
  //   • la plateforme n'a aucun accès à PostgreSQL, et ne doit pas en avoir :
  //     NØDE OS reste seul détenteur des données de facturation et de réglages ;
  //   • surtout, le CLIENT ne peut pas la falsifier. Si l'agent acceptait un ton
  //     ou des garde-fous envoyés dans le corps de la requête, n'importe qui
  //     lèverait les règles posées par sa direction depuis la console du
  //     navigateur.
  //
  // Un échec de lecture ne bloque PAS la sollicitation : l'agent répondra avec
  // ses réglages par défaut plutôt que de refuser de servir.
  let aiConfig: Awaited<ReturnType<typeof resolveAiConfig>> | null = null;
  try {
    aiConfig = await resolveAiConfig({
      tenantId: context.tenantId,
      userId: context.userId,
      plan: context.plan,
    });
  } catch (err) {
    console.error("[agent] configuration IA illisible, repli sur les défauts", err);
  }

  // Consultation seule : le verdict, sans prélèvement.
  if (body.dryRun) {
    return NextResponse.json({
      allowed: true,
      dryRun: true,
      tenantId: context.tenantId,
      tenantName: context.tenantName,
      userId: context.userId,
      email: context.email,
      role: context.role,
      plan: context.plan,
      planLabel: context.planLabel,
      site: context.site,
      creditsBalance: context.creditsBalance,
      // ⚠️  Les DEUX branches. `/api/agent/chat` — l'endroit même où l'on
      //     demande ses crédits — autorise à blanc : n'enrichir que la branche
      //     débitée laisserait le chat inchangé.
      creditsIncluded: context.creditsIncluded,
      renewsOn: context.renewsOn,
      creditsRequired: context.creditsRequired,
      aiConfig,
      // Écrans retirés à cette personne. L'agent s'y conforme : il n'a pas à
      // proposer une action sur un document dont l'écran est masqué.
      ecransRefuses: context.ecransRefuses,
    });
  }

  const ref = `agent:${context.agent.id}:${context.action ?? "call"}:${randomUUID()}`;

  try {
    const debit = await debitCredits({
      tenantId: context.tenantId,
      userId: context.userId,
      amount: context.creditsRequired,
      reason: context.action
        ? `agent_${context.agent.id}_${context.action}`
        : `agent_${context.agent.id}`,
      feature: context.agent.feature,
      model: context.agent.id,
      ref,
    });

    return NextResponse.json({
      allowed: true,
      ref,
      tenantId: context.tenantId,
      tenantName: context.tenantName,
      userId: context.userId,
      email: context.email,
      role: context.role,
      plan: context.plan,
      planLabel: context.planLabel,
      site: context.site,
      creditsCharged: context.creditsRequired,
      creditsBalance: debit.balanceAfter,
      creditsIncluded: context.creditsIncluded,
      renewsOn: context.renewsOn,
      aiConfig,
      // Écrans retirés à cette personne. L'agent s'y conforme : il n'a pas à
      // proposer une action sur un document dont l'écran est masqué.
      ecransRefuses: context.ecransRefuses,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        {
          error: "insufficient_credits",
          message: `Crédits insuffisants : ${err.balance} disponible(s), ${err.required} nécessaire(s).`,
          balance: err.balance,
          required: err.required,
        },
        { status: 402 },
      );
    }
    throw err;
  }
}
