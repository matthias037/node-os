import { NextResponse, type NextRequest } from "next/server";
import { configurationBorne } from "@/lib/pointage/service";

/**
 * POST /api/pointage/configuration — ce que la borne affiche avant toute saisie.
 *
 * ⚠️  POURQUOI UN POST, ET NON UN GET. Le jeton est un secret : dans une URL, il
 *     finirait dans les journaux du serveur, dans l'historique du navigateur du
 *     poste de l'entrée, et dans l'en-tête `Referer` de toute ressource externe.
 *     Dans un corps de requête, il ne va nulle part.
 *
 * ⚠️  Même politique de refus que le pointage : 200 et un corps muet. Un 401
 *     dirait, depuis un script, qu'un jeton essayé n'est pas le bon.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let corps: { jeton?: unknown };
  try {
    corps = (await request.json()) as { jeton?: unknown };
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const jeton = String(corps.jeton ?? "").slice(0, 100);
  if (!jeton) return NextResponse.json({ ok: false });

  try {
    const config = await configurationBorne(jeton);
    return NextResponse.json(config ? { ok: true, ...config } : { ok: false });
  } catch (err) {
    console.error("[pointage] configuration", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
