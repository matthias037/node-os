import { NextResponse, type NextRequest } from "next/server";

import { constater, type Constatation, type Personne } from "@/lib/accompagnement/constats";
import { actionDe, appliquer, type Avancee } from "@/lib/accompagnement/parcours";
import { accompagnementPour, parcoursDe } from "@/lib/accompagnement/parcours-de";
import { enregistrerAvancee, lireAvancee, retenirConstatees } from "@/lib/accompagnement/suivi";
import { requireSession, type ServerSession } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * L'accompagnement de la mise en route (sa demande du 19/10/2026).
 *
 * ── Pour qui ────────────────────────────────────────────────────────────────
 *
 * Le DIRIGEANT : paramétrer l'entreprise, inviter l'équipe, relier une boîte —
 * ce sont ses écrans, un salarié n'y a pas accès. Et pas avant le choix du
 * forfait : tant qu'il n'est pas pris, l'espace n'a aucun logiciel à remplir.
 *
 * ── Ce que la route rend ────────────────────────────────────────────────────
 *
 * Les IDENTIFIANTS des étapes de son parcours (son forfait, les écrans de son
 * métier), son avancée, et ce qui est constaté fait dans ses données. Les
 * textes, eux, sont dans `config/accompagnement.ts`, que la fenêtre lit
 * directement : ils ne voyagent pas à chaque ouverture.
 */

function ferme() {
  return NextResponse.json({ ferme: true });
}

const ouvertA = accompagnementPour;

function personneDe(session: ServerSession): Personne {
  return { tenantId: session.tenantId, tenantName: session.tenantName, userId: session.userId };
}

/**
 * Compte ces étapes, et retient celles qui sont faites : elles ne se
 * recompteront plus (`constatees`, migration 090).
 *
 * Retenir est un « au mieux » : s'il échoue, l'écran a quand même sa réponse,
 * et l'étape se recomptera à la prochaine ouverture.
 */
async function compterEtRetenir(
  session: ServerSession,
  avancee: Avancee,
  etapes: Parameters<typeof constater>[0],
): Promise<Record<string, Constatation>> {
  const constats = await constater(etapes, personneDe(session));
  const faites = Object.entries(constats)
    .filter(([, c]) => c.fait === true)
    .map(([id]) => id);
  await retenirConstatees(session.tenantId, session.userId, avancee, faites).catch((err) =>
    console.error("[accompagnement] constats non retenus", err),
  );
  return constats;
}

/**
 * GET /api/accompagnement — le parcours, l'avancée, et ce qui est fait.
 * GET /api/accompagnement?constat=<étape> — ce qui est constaté pour CETTE
 * étape seulement : la fenêtre la relit quand la personne change d'écran,
 * sans recompter tout le parcours.
 *
 * ── Ce qui se compte, et quand ──────────────────────────────────────────────
 *
 * Une étape déjà constatée faite ne se recompte jamais : elle est retenue. Une
 * étape cochée à la main non plus. Et rien ne se compte tant que la fenêtre
 * est en pause ou fermée : la pastille n'a besoin que de ce qui est retenu.
 * Au fil du parcours, la lecture s'allège d'elle-même.
 *
 * ⚠️  Au mieux : l'accompagnement n'est jamais une raison de montrer une
 *     erreur. Si la base ne répond pas, la fenêtre ne s'affiche pas.
 */
export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  if (!ouvertA(session)) return ferme();

  try {
    const etapes = await parcoursDe(session);
    const ids = etapes.map((e) => e.id);
    const { avancee, constatees } = await lireAvancee(session.tenantId, session.userId);
    const retenues = constatees.filter((id) => ids.includes(id));
    const sansCache = { headers: { "Cache-Control": "no-store" } };

    const seule = request.nextUrl.searchParams.get("constat");
    if (seule) {
      const etape = etapes.find((e) => e.id === seule);
      if (!etape) return NextResponse.json({ error: "etape_inconnue" }, { status: 404 });
      if (retenues.includes(seule)) return NextResponse.json({ constats: { [seule]: { fait: true } } }, sansCache);
      return NextResponse.json({ constats: await compterEtRetenir(session, avancee, [etape]) }, sansCache);
    }

    const constats: Record<string, Constatation> = Object.fromEntries(retenues.map((id) => [id, { fait: true }]));
    if (avancee.etat === "ouvert") {
      const aCompter = etapes.filter((e) => e.constat && !retenues.includes(e.id) && !avancee.faites.includes(e.id));
      Object.assign(constats, await compterEtRetenir(session, avancee, aCompter));
    }
    return NextResponse.json({ avancee, ids, constats }, sansCache);
  } catch (err) {
    console.error("[accompagnement] lecture impossible", err);
    return NextResponse.json({ ferme: true, incertain: true });
  }
}

/**
 * POST /api/accompagnement — `{ type, etape? }` : un bouton de la fenêtre
 * (`ActionAccompagnement`). Rend l'avancée enregistrée.
 *
 * N'écrit que pour la personne connectée, et seulement une étape de SON
 * parcours : le nom vient du navigateur, il n'est pas cru sur parole.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Large : une personne clique quelques centaines de fois dans tout son
  // parcours. Ne protège que d'une boucle folle côté navigateur.
  const trop = await enforceRateLimit("audience", `accompagnement:${session.userId}`);
  if (trop) return trop;

  if (!ouvertA(session)) return NextResponse.json({ error: "ferme" }, { status: 404 });

  const action = actionDe(await request.json().catch(() => null));
  if (!action) return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  try {
    const etapes = await parcoursDe(session);
    const { avancee } = await lireAvancee(session.tenantId, session.userId);
    const nouvelle = appliquer(
      avancee,
      action,
      etapes.map((e) => e.id),
      new Set(etapes.filter((e) => e.lecture).map((e) => e.id)),
    );
    if (!nouvelle) return NextResponse.json({ error: "etape_inconnue" }, { status: 400 });
    await enregistrerAvancee(session.tenantId, session.userId, nouvelle);
    return NextResponse.json({ avancee: nouvelle });
  } catch (err) {
    console.error("[accompagnement] écriture impossible", err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
