import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { listerConversations, creerConversation } from "@/lib/atelier/depot";
import { planAllows } from "@/config/plans";
import { estOrigine, featureDe, type Origine } from "@/lib/atelier/logiciels";
import { niveauxProposes } from "@/lib/atelier/niveaux";

/**
 * Les conversations de l'atelier, et celles de l'assistant de chaque logiciel.
 *
 * ⚠️  Chacun ne voit QUE LES SIENNES, y compris le dirigeant. Ce n'est pas un
 *     oubli de fonctionnalité : une conversation de travail porte des brouillons,
 *     des essais et des questions qu'on ne pose pas devant l'équipe. Le jour où
 *     un dirigeant devra rendre des comptes sur un geste précis, c'est
 *     l'historique de l'ACTION qu'il faudra ouvrir, pas la conversation.
 *
 * ── Une origine, un forfait ───────────────────────────────────────────────
 *
 * L'atelier appartient à Autopilot ; l'assistant du CRM appartient au CRM. Le
 * contrôle porte donc sur le forfait du LOGICIEL d'où l'on parle — sinon un
 * client Freemium, qui a le CRM, n'aurait pas eu d'assistant dans son CRM, et
 * un client sans les Projets en aurait eu un pour les Projets.
 */

export const dynamic = "force-dynamic";

function origineDe(valeur: unknown): Origine | null {
  if (valeur === null || valeur === undefined || valeur === "") return "atelier";
  return estOrigine(valeur) ? valeur : null;
}

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const origine = origineDe(request.nextUrl.searchParams.get("origine"));
  if (!origine) return NextResponse.json({ error: "Origine inconnue." }, { status: 400 });

  if (!planAllows(session.plan, featureDe(origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  try {
    return NextResponse.json({
      conversations: await listerConversations(session.tenantId, session.userId, origine),
      // Pour préremplir « à qui envoyer » quand on planifie un travail : c'est
      // sa propre adresse, et la lui faire retaper serait gratuit.
      email: session.frappeUser,
      // Créer une automatisation engage les crédits de l'entreprise : c'est un
      // geste de Dirigeant, comme ailleurs dans Autopilot.
      peutPlanifier: session.isManager,
      // Les niveaux réellement servis, avec leur prix : l'écran n'en invente pas.
      niveaux: await niveauxProposes(),
    });
  } catch (err) {
    console.error("[atelier] lecture des conversations impossible", err);
    return NextResponse.json(
      { error: "Vos conversations n'ont pas pu être chargées." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  // Le corps est facultatif : l'atelier crée sa conversation sans rien envoyer.
  const corps = (await request.json().catch(() => ({}))) as { origine?: unknown };
  const origine = origineDe(corps?.origine);
  if (!origine) return NextResponse.json({ error: "Origine inconnue." }, { status: 400 });

  if (!planAllows(session.plan, featureDe(origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  try {
    const id = await creerConversation(session.tenantId, session.userId, origine);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    console.error("[atelier] création de conversation impossible", err);
    return NextResponse.json({ error: "La conversation n'a pas pu être ouverte." }, { status: 500 });
  }
}
