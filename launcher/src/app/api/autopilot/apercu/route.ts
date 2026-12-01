import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { actionParCle, validerParametres, ParametresInvalidesError } from "@/lib/autopilot/actions";
import { enTetesDuCreateur } from "@/lib/autopilot/identite";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { ExpediteurIntrouvableError } from "@/lib/autopilot/expediteur";
import type { ContexteExecution } from "@/lib/autopilot/registre";

/**
 * POST /api/autopilot/apercu — le message tel qu'il partira.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  CETTE ROUTE N'ENVOIE RIEN ET N'ÉCRIT RIEN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Elle lit les données du jour et compose le message. C'est tout, et le contrat
 * doit le rester : un aperçu avec le moindre effet de bord serait déclenché à
 * chaque ouverture d'un écran.
 *
 * ⚠️  ELLE NE DÉBITE AUCUN CRÉDIT, et c'est pourquoi aucun handler n'a le droit
 *     d'y faire tourner un agent. Voir la réserve de `executer_consigne` : son
 *     aperçu montre la FORME du message, jamais la réponse — la calculer
 *     coûterait des crédits pour un écran, et montrerait la réponse
 *     d'aujourd'hui pour un envoi de lundi prochain.
 *
 * ⚠️  Les paramètres arrivent du FORMULAIRE, pas de la base : c'est ce qui
 *     permet de voir l'effet d'une modification avant d'enregistrer. Ils
 *     passent donc par la même validation qu'à la création — sans quoi un appel
 *     forgé ferait lire des factures avec des bornes aberrantes.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "autopilot")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: { action?: unknown; parametres?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }

  const action = actionParCle(String(corps.action ?? ""));
  if (!action) return NextResponse.json({ error: "Cette action n'existe pas." }, { status: 400 });
  if (!action.apercu) {
    return NextResponse.json(
      { error: "Cette action n'envoie pas de message." },
      { status: 400 },
    );
  }
  if (!planAllows(session.plan, action.featureRequise)) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  try {
    const parametres = validerParametres(
      action,
      (corps.parametres as Record<string, unknown>) ?? {},
    );

    // ⚠️  L'aperçu emprunte l'identité de CELUI QUI REGARDE, pas celle du
    //     créateur de la tâche. Deux raisons : il n'y a pas encore de tâche
    //     quand on prépare une création, et surtout, montrer des factures lues
    //     avec les droits de quelqu'un d'autre ferait de cet écran un moyen de
    //     voir ce qu'on n'a pas le droit de voir.
    const frappe = await enTetesDuCreateur(session.tenantId, session.userId);
    if (!frappe) {
      return NextResponse.json(
        {
          error:
            "Votre clé d'accès n'est pas encore créée. Enregistrez d'abord " +
            "l'automatisation : l'aperçu sera disponible ensuite.",
        },
        { status: 409 },
      );
    }

    const apercu = await action.apercu({
      tenantId: session.tenantId,
      tenantNom: session.tenantName,
      createur: {
        userId: session.userId,
        email: session.email,
        nomComplet: session.fullName,
      },
      frappe,
      frappeUrl: frappeBaseUrl(),
      parametres,
      executionId: "apercu",
      // Un aperçu n'a pas de journal d'exécution : il n'exécute rien.
      journal: () => {},
      // …ni de budget : il ne consomme aucun crédit.
      creditsRestantsJour: 0,
      plan: session.plan,
    } satisfies ContexteExecution);

    return NextResponse.json({ apercu });
  } catch (err) {
    if (err instanceof ParametresInvalidesError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    // ⚠️  Le refus de l'expéditeur est rendu TEL QUEL : c'est lui qui nomme les
    //     boîtes possibles, et c'est exactement ce que l'écran doit montrer.
    if (err instanceof ExpediteurIntrouvableError) {
      return NextResponse.json({ error: err.message, choix: err.choix }, { status: 409 });
    }
    console.error("[autopilot] aperçu impossible", err);
    return NextResponse.json({ error: "L'aperçu n'a pas pu être composé." }, { status: 500 });
  }
}
