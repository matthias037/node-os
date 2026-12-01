import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import {
  AiPreferenceError,
  loadAiPreferences,
  resolveAiConfig,
  saveAiPreferences,
} from "@/lib/ai/preferences";

/**
 * Configuration IA — lecture et écriture.
 *
 * ── Deux portées sur une seule route ────────────────────────────────────────
 *
 * `scope: "company"` vise la ligne d'entreprise (Dirigeant seul),
 * `scope: "personal"` la ligne de l'appelant. La cible n'est JAMAIS un
 * identifiant reçu du client : c'est `session.userId`. Sans cela, n'importe qui
 * réglerait le ton de l'agent d'un collègue.
 *
 * Le refus des champs réservés à l'entreprise (`businessContext`, `guardrails`)
 * est prononcé dans `saveAiPreferences`, qui est aussi le point d'entrée des
 * futurs appelants — le placer ici seulement laisserait la règle contournable.
 */

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const [rows, effective] = await Promise.all([
    loadAiPreferences({ tenantId: session.tenantId, userId: session.userId }),
    // La configuration EFFECTIVE est renvoyée en plus des lignes brutes :
    // l'écran doit pouvoir montrer « ce qui s'applique réellement », sinon
    // l'utilisateur ne sait pas ce qu'il hérite de son entreprise.
    resolveAiConfig({
      tenantId: session.tenantId,
      userId: session.userId,
      plan: session.plan,
    }),
  ]);

  return NextResponse.json({
    company: rows.company,
    personal: rows.personal,
    effective: {
      tone: effective.tone,
      language: effective.language,
      model: effective.model,
    },
    viewer: { isManager: session.isManager, plan: session.plan },
  });
}

export async function PUT(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const body = (await request.json().catch(() => ({}))) as {
    scope?: string;
    tone?: unknown;
    language?: unknown;
    model?: unknown;
    businessContext?: unknown;
    guardrails?: unknown;
  };

  const scope = body.scope === "company" ? "company" : "personal";

  try {
    await saveAiPreferences({
      tenantId: session.tenantId,
      userId: session.userId,
      plan: session.plan,
      scope,
      isManager: session.isManager,
      patch: {
        tone: body.tone,
        language: body.language,
        model: body.model,
        businessContext: body.businessContext,
        guardrails: body.guardrails,
      },
    });
  } catch (error) {
    if (error instanceof AiPreferenceError) {
      // 400 et non 403 même pour le refus « Dirigeant seul » : le message dit
      // déjà précisément ce qui bloque, et l'écran l'affiche tel quel.
      return NextResponse.json({ error: "invalid", message: error.message }, { status: 400 });
    }
    console.error("[ia/preferences] écriture impossible", error);
    return NextResponse.json(
      { error: "server_error", message: "Enregistrement impossible." },
      { status: 500 },
    );
  }

  const [rows, effective] = await Promise.all([
    loadAiPreferences({ tenantId: session.tenantId, userId: session.userId }),
    resolveAiConfig({
      tenantId: session.tenantId,
      userId: session.userId,
      plan: session.plan,
    }),
  ]);

  return NextResponse.json({
    success: true,
    company: rows.company,
    personal: rows.personal,
    effective: {
      tone: effective.tone,
      language: effective.language,
      model: effective.model,
    },
  });
}
