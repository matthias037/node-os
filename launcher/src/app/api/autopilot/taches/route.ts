import { NextResponse, type NextRequest } from "next/server";
import { requireSession, requireManager } from "@/lib/auth/session";
import { listerTaches, creerTache, TacheInvalideError } from "@/lib/autopilot/depot";
import { toutesLesActions, ParametresInvalidesError } from "@/lib/autopilot/actions";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { planAllows } from "@/config/plans";

/**
 * Les automatisations d'une entreprise.
 *
 * ── Lire est ouvert à l'équipe, créer est réservé au Dirigeant ─────────────
 *
 * Un salarié a le droit de savoir ce qui tourne automatiquement dans son
 * entreprise — c'est ce qui explique les e-mails qu'il reçoit à 8 h. Mais une
 * automatisation engage les crédits de l'entreprise et s'exécute sans
 * surveillance : la créer relève du Dirigeant, comme les boîtes partagées et le
 * retrait d'un collaborateur.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "autopilot")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  try {
    return NextResponse.json({
      taches: await listerTaches(session.tenantId),
      // Le catalogue est FILTRÉ PAR LE FORFAIT côté serveur : ce qui n'est pas
      // envoyé ne peut pas être choisi, même en trafiquant la page.
      actions: toutesLesActions()
        .filter((a) => planAllows(session.plan, a.featureRequise))
        .map((a) => ({
          cle: a.cle,
          libelle: a.libelle,
          description: a.description,
          coutCredits: a.coutCredits,
          gratuite: Boolean(a.gratuite),
          parametres: a.parametres,
        })),
      peutCreer: session.isManager,
      // ⚠️  Les boîtes d'envoi voyagent avec le catalogue : le formulaire doit
      //     proposer une LISTE, jamais un champ libre. On ne tape pas une
      //     adresse d'expéditeur, on la choisit parmi celles auxquelles on a
      //     droit — et ce droit vit dans PostgreSQL, que le navigateur ne peut
      //     pas interroger.
      boites: await boitesProposables(session.tenantId, session.userId),
    });
  } catch (err) {
    console.error("[autopilot] lecture impossible", err);
    return NextResponse.json(
      { error: "Vos automatisations n'ont pas pu être chargées." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "autopilot")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  try {
    const cree = await creerTache(session, {
      nom: String(corps.nom ?? ""),
      description: corps.description ? String(corps.description) : undefined,
      action: String(corps.action ?? ""),
      parametres: (corps.parametres as Record<string, unknown>) ?? {},
      cron: String(corps.cron ?? ""),
      fuseau: String(corps.fuseau ?? "Europe/Paris"),
      plafondCreditsJour: corps.plafondCreditsJour
        ? Number(corps.plafondCreditsJour)
        : undefined,
    });
    return NextResponse.json({ success: true, ...cree }, { status: 201 });
  } catch (err) {
    // Les refus métier portent une phrase compréhensible : ils sont lus par la
    // personne qui vient de saisir, pas par un développeur.
    if (err instanceof TacheInvalideError || err instanceof ParametresInvalidesError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[autopilot] création impossible", err);
    return NextResponse.json(
      { error: "L'automatisation n'a pas pu être enregistrée." },
      { status: 500 },
    );
  }
}
