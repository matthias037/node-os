import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { etatDesModeles } from "@/lib/llm/regulateur";

/**
 * GET /api/internal/ia — l'état du régulateur de modèles.
 *
 * ── Pourquoi ce point existe ──────────────────────────────────────────────
 *
 * ⚠️  La panne réparée ce jour — deux chaînes d'IA appelant un modèle refusé en
 *     403 — a duré des semaines SANS ÊTRE VUE, parce que rien ne disait quel
 *     modèle répondait vraiment. L'utilisateur lisait « la réponse n'a pas pu
 *     être produite » et concluait que l'IA était mauvaise.
 *
 *     Un mécanisme qui bascule silencieusement est un mécanisme dont on ne sait
 *     plus, six mois plus tard, sur quoi il tourne réellement. Ce point de
 *     contrôle rend la dégradation LISIBLE : quel modèle est écarté, pourquoi,
 *     et pour combien de temps encore.
 *
 * ⚠️  L'état est LOCAL AU PROCESSUS, comme le régulateur lui-même. Il décrit ce
 *     que CE conteneur a observé — pas le compte entier, dont la plateforme
 *     d'agents Python consomme aussi le quota.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  const modeles = etatDesModeles();
  return NextResponse.json({
    modeles,
    ecartes: modeles.filter((m) => m.ecarte).map((m) => `${m.id} — ${m.motif}`),
  });
}
