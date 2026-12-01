import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import { estUnEtat, noterVisite, visitesOuvertesA, visitesVues } from "@/lib/visites/suivi";

export const dynamic = "force-dynamic";

/**
 * GET /api/visites — les visites guidées que la personne connectée a déjà
 * suivies ou passées. L'écran s'en sert pour ne proposer que les autres.
 *
 * ── Sans bride, et c'est voulu ──────────────────────────────────────────────
 *
 * L'écran appelle cette route une fois par chargement de page, sur l'accueil et
 * à l'entrée de chaque logiciel. Une bride y rendrait tôt ou tard un 429 à
 * quelqu'un qui travaille normalement — et le serveur bannit l'adresse qui en
 * reçoit (voir la note des connecteurs). La lecture ne coûte qu'une ligne
 * indexée, pour la seule personne connectée.
 *
 * ⚠️  Au mieux : une visite guidée n'est jamais une raison de montrer une
 *     erreur. Si la base ne répond pas, l'écran reçoit une liste vide marquée
 *     `incertain`, et ne propose RIEN — mieux vaut pas de visite qu'une visite
 *     reproposée à chaque page.
 */
export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Fermé à cet espace : l'écran ne propose rien, et le menu ne montre pas l'entrée.
  if (!visitesOuvertesA(session.tenantId)) return NextResponse.json({ vues: [], ferme: true });

  try {
    return NextResponse.json({ vues: await visitesVues(session.tenantId, session.userId) });
  } catch (err) {
    console.error("[visites] lecture impossible", err);
    return NextResponse.json({ vues: [], incertain: true });
  }
}

/**
 * POST /api/visites — `{ visite, etat }` : la personne vient de finir une
 * visite (« faite ») ou de la refuser (« passee »).
 *
 * N'écrit que pour la personne connectée, et seulement une visite que le code
 * connaît : le nom vient du navigateur, il n'est pas cru sur parole.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Large : une personne en note une poignée dans sa vie. Ne protège que d'une
  // boucle folle côté navigateur.
  const trop = await enforceRateLimit("audience", `visites:${session.userId}`);
  if (trop) return trop;

  if (!visitesOuvertesA(session.tenantId)) return NextResponse.json({ error: "ferme" }, { status: 404 });

  const corps = (await request.json().catch(() => ({}))) as { visite?: unknown; etat?: unknown };
  if (typeof corps.visite !== "string" || !estUnEtat(corps.etat)) {
    return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  }

  try {
    const notee = await noterVisite(session.tenantId, session.userId, corps.visite, corps.etat);
    if (!notee) return NextResponse.json({ error: "visite_inconnue" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[visites] écriture impossible", err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
