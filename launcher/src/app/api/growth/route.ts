import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { AUDIENCES, COUT_MESSAGE, COUT_REDACTION, ETAPES_MAX, PLAFOND_JOUR_MAX } from "@/config/growth";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { creerSequence, listerSequences, statistiques } from "@/lib/growth/depot";
import {
  audiencesProposables,
  normaliserAudience,
  normaliserBoite,
  normaliserEtapes,
  normaliserNom,
  normaliserRegles,
  SequenceInvalideError,
} from "@/lib/growth/validation";

/**
 * Les séquences d'une entreprise.
 *
 * Lire est ouvert à toute l'équipe ; créer aussi — une séquence se crée en
 * BROUILLON, elle n'envoie rien tant que son créateur ou le dirigeant ne l'a
 * pas activée. C'est l'activation qui pose la clé d'exécution et engage des
 * crédits, pas la création.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const [sequences, stats, boites] = await Promise.all([
    listerSequences(session.tenantId, 100),
    statistiques(session.tenantId),
    boitesProposables(session.tenantId, session.userId),
  ]);
  const bases = { crm: planAllows(session.plan, "crm"), erp: planAllows(session.plan, "erp") };

  return NextResponse.json({
    sequences,
    stats,
    boites,
    audiences: audiencesProposables(bases).map((a) => a.cle),
    couts: { message: COUT_MESSAGE, redaction: COUT_REDACTION },
    limites: { etapes: ETAPES_MAX, plafondJour: PLAFOND_JOUR_MAX, audiences: AUDIENCES.length },
  });
}

export async function POST(request: NextRequest) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  try {
    const audience = normaliserAudience(corps.audience);
    const bases = { crm: planAllows(session.plan, "crm"), erp: planAllows(session.plan, "erp") };
    if (!audiencesProposables(bases).some((a) => a.cle === audience.type)) {
      return NextResponse.json(
        { error: "Cette audience lit les données d'un logiciel qui n'est pas compris dans votre forfait." },
        { status: 403 },
      );
    }
    const id = await creerSequence({
      tenantId: session.tenantId,
      userId: session.userId,
      createurNom: session.fullName,
      nom: normaliserNom(corps.nom),
      objectif: String(corps.objectif ?? "").trim(),
      audience,
      etapes: normaliserEtapes(corps.etapes, audience),
      regles: normaliserRegles(corps.regles),
      boite: normaliserBoite(corps.boite),
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    if (err instanceof SequenceInvalideError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[growth] création impossible", err);
    return NextResponse.json({ error: "La séquence n'a pas pu être créée." }, { status: 500 });
  }
}
