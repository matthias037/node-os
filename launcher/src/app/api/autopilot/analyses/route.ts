import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { RefusDeDocument } from "@/lib/documents-entreprise/service";
import { rangementPossible, rangerEnDocument } from "@/lib/documents-entreprise/ranger-analyse";

/**
 * Garder une analyse de l'atelier dans les Documents d'entreprise (26/10/2026).
 *
 * Demande de l'éditeur : « Autopilot génère des analyses à la demande ; il
 * faudrait qu'il pose la question s'il doit générer directement un document
 * pour avoir un suivi, et qu'il se range automatiquement dans Documents
 * d'entreprise ».
 *
 * GET dit si la question a lieu d'être : il faut la fonction Documents (forfait
 * ET ouverture de l'espace) et être Dirigeant — déposer lui est réservé, et le
 * service le revérifie. POST crée le document Word et le range dans le dossier
 * « Analyses d'Autopilot », créé la première fois.
 *
 * ⚠️  Rien ne se fait sans que la personne ait répondu « oui » à l'écran : ce
 *     n'est pas l'agent qui dépose, c'est elle.
 */

export const dynamic = "force-dynamic";

const DOSSIER_ANALYSES = "Analyses d'Autopilot";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const possible = planAllows(session.plan, "autopilot") && rangementPossible(session);
  return NextResponse.json({ possible });
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  if (!planAllows(session.plan, "autopilot")) return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });

  let corps: { consigne?: unknown; texte?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }
  const consigne = String(corps.consigne ?? "").trim().slice(0, 2000);
  const texte = String(corps.texte ?? "").trim().slice(0, 60_000);
  if (!consigne || texte.length < 40) return NextResponse.json({ error: "Il n'y a pas d'analyse à ranger." }, { status: 400 });

  try {
    const r = await rangerEnDocument(session, { consigne, texte, dossier: DOSSIER_ANALYSES });
    return NextResponse.json(r, { status: 201 });
  } catch (err) {
    if (err instanceof RefusDeDocument) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[autopilot] analyse non rangée", err);
    return NextResponse.json({ error: "Le document n'a pas pu être créé." }, { status: 500 });
  }
}
