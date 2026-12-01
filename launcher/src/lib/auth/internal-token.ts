import { NextResponse, type NextRequest } from "next/server";

/**
 * Garde des routes de service à service (`/api/internal/*`).
 *
 * ── Ce qu'elle protège, et ce qu'elle ne protège pas ────────────────────────
 *
 * Un jeton partagé n'identifie pas un utilisateur : il atteste qu'un service de
 * la stack appelle. C'est suffisant ici parce que ces routes sont, en plus :
 *
 *   • injoignables depuis Internet — le Caddyfile répond 404 sur
 *     `/api/internal/*` ;
 *   • sans effet propre — elles n'accordent rien qu'un appelant ne prouve par
 *     ailleurs. Le pont d'identité, par exemple, exige une session Frappe VALIDE
 *     sur le site visé : connaître le jeton ne permet pas de se faire passer
 *     pour un client.
 *
 * ── Refuser plutôt que s'ouvrir ─────────────────────────────────────────────
 *
 * Sans jeton configuré, la route répond 503. L'inverse — laisser passer quand
 * la configuration manque — transformerait un oubli de déploiement en API
 * d'administration ouverte, sans que rien ne le signale.
 */

/** Comparaison sans fuite de temps : une comparaison naïve révèle le préfixe. */
function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Renvoie une réponse d'erreur si l'appel n'est pas légitime, `null` sinon.
 *
 * Forme volontairement identique à `enforceRateLimit` : `const denied = …; if
 * (denied) return denied;` se lit d'un coup d'œil au début d'un handler, et on
 * voit immédiatement si la garde manque.
 */
export function enforceInternalToken(request: NextRequest): NextResponse | null {
  const expected = process.env.INTERNAL_TASK_TOKEN ?? "";

  if (!expected) {
    console.error(
      "[internal] INTERNAL_TASK_TOKEN absent : les appels de service à service " +
        "sont refusés. Définir la variable pour les activer.",
    );
    return NextResponse.json(
      { error: "internal_token_not_configured" },
      { status: 503 },
    );
  }

  const provided = request.headers.get("x-internal-token") ?? "";
  if (!constantTimeEquals(provided, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  return null;
}
