import { NextResponse, type NextRequest } from "next/server";
import { pointer, type ModePointage } from "@/lib/pointage/service";
import type { ActionProduction } from "@/lib/pointage/production";

/**
 * POST /api/pointage — la seule route qu'une borne peut appeler.
 *
 * ⚠️  PUBLIQUE, ET C'EST VOULU : il n'y a personne de connecté sur le PC de
 *     l'entrée. Le jeton de borne EST l'authentification, et il n'ouvre que
 *     ceci — aucun écran, aucune lecture, aucune autre route.
 *
 * ⚠️  ELLE NE RÉPOND JAMAIS « borne inconnue » NI « code inconnu » séparément.
 *     Distinguer les deux dirait à qui essaie s'il tient au moins un jeton
 *     valide, et ferait de la borne un oracle. Voir `pointer()`.
 */

export const dynamic = "force-dynamic";

/** Les seules actions admises. Voir la validation plus bas. */
const ACTIONS: ActionProduction[] = ["identifier", "terminer", "masque", "arret"];

export async function POST(request: NextRequest) {
  let corps: {
    jeton?: unknown;
    code?: unknown;
    mode?: unknown;
    action?: unknown;
    numero?: unknown;
    bonnes?: unknown;
    rebutees?: unknown;
    cause?: unknown;
  };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ ok: false, motif: "Requête illisible." }, { status: 400 });
  }

  const jeton = String(corps.jeton ?? "").slice(0, 100);
  const code = String(corps.code ?? "").slice(0, 12);
  if (!jeton || !code) {
    return NextResponse.json({ ok: false, motif: "Code non reconnu." }, { status: 400 });
  }

  // Tout ce qui n'est pas « production » est de la présence : un mode inconnu ne
  // doit pas faire échouer un pointage d'arrivée devant vingt personnes.
  const mode: ModePointage = corps.mode === "production" ? "production" : "presence";

  // ⚠️  L'ACTION EST VALIDÉE CONTRE UNE LISTE, jamais transmise telle quelle.
  //     Une valeur inattendue retombe sur `identifier`, qui n'inscrit de pièces
  //     nulle part : le pire qu'un appel forgé puisse obtenir est l'ouverture
  //     d'une production, visible et refermable.
  const brute = String(corps.action ?? "identifier");
  const action = (ACTIONS as string[]).includes(brute)
    ? (brute as ActionProduction)
    : "identifier";

  try {
    const r = await pointer(jeton, code, {
      mode,
      production:
        mode === "production"
          ? {
              action,
              numero: String(corps.numero ?? "").slice(0, 40),
              bonnes: Number(corps.bonnes ?? 0),
              rebutees: Number(corps.rebutees ?? 0),
              // Validée contre la liste dans `basculerArret`, jamais écrite telle quelle.
              cause: typeof corps.cause === "string" ? corps.cause.slice(0, 40) : undefined,
            }
          : undefined,
    });
    // ⚠️  Toujours 200, même sur un refus. Un 401 ou un 403 permettrait de
    //     distinguer les cas depuis un script sans même lire le corps.
    return NextResponse.json(r);
  } catch (err) {
    console.error("[pointage] échec inattendu", err);
    return NextResponse.json(
      { ok: false, motif: "Le pointage n'a pas pu être enregistré. Réessayez." },
      { status: 500 },
    );
  }
}
