import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { lireDemande } from "@/lib/demo/demande";
import { traiterDemande } from "@/lib/demo/service";

/**
 * POST /api/demo — une demande de démo du site public (16/10/2026).
 *
 * Sans session, et c'est voulu : c'est un visiteur. D'où trois gardes :
 *   • la bride par adresse (`demo`, cinq demandes par heure) ;
 *   • la relecture de chaque réponse contre la liste fermée des choix
 *     (`lib/demo/demande.ts`) ;
 *   • le robot (champ piège rempli, envoi trop rapide) reçoit un « reçu » sans
 *     que rien ne soit fait — lui dire non lui apprendrait quoi changer.
 *
 * La demande est enregistrée AVANT tout appel au CRM ou à l'e-mail : seule
 * cette écriture peut faire répondre une erreur (`lib/demo/service.ts`).
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const limite = await enforceRateLimit("demo", callerIp(request));
  if (limite) return limite;

  let corps: unknown;
  try {
    corps = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const lecture = lireDemande(corps, new Date());
  if (!lecture.ok) {
    return NextResponse.json(
      { error: "Quelques réponses manquent.", erreurs: lecture.erreurs },
      { status: 400 },
    );
  }
  if (lecture.suspecte) {
    console.warn("[demo] demande écartée sans suite (champ piège ou envoi trop rapide).");
    return NextResponse.json({ ok: true });
  }

  try {
    await traiterDemande(lecture.demande);
  } catch (err) {
    console.error("[demo] demande non enregistrée :", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Votre demande n'a pas pu être enregistrée. Réessayez dans un instant, ou écrivez à support@node-os.fr." },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true });
}
