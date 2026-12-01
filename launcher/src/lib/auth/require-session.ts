import { NextResponse } from "next/server";
import {
  currentUser,
  isFrappeServerConfigured,
  FrappeServerError,
} from "@/lib/frappe-server";

/**
 * Garde d'authentification **côté serveur** pour les route handlers.
 *
 * ── Pourquoi cette garde existe ──────────────────────────────────────────────
 *
 * `RequireAuth` est un composant client : il masque une page, il ne protège
 * rien. Tant qu'une route API ne vérifie pas la session elle-même, elle est
 * atteignable directement au `curl`, sans passer par l'interface.
 *
 * ── Sur quoi elle s'appuie ───────────────────────────────────────────────────
 *
 * La seule session réelle du produit est celle de Frappe, portée par le cookie
 * `sid` et partagée par origine unique (cf. Caddyfile). On la fait valider par
 * Frappe lui-même via `frappe.auth.get_logged_user` : c'est la seule source
 * d'autorité, et un cookie forgé ne passe pas.
 *
 * ⚠️  Cette garde répond à « qui appelle ? », pas à « a-t-il le droit ? ».
 *     Le tenant, le forfait et le rôle ne sont pas encore dérivables d'une
 *     session : ils n'existent nulle part côté serveur (aucune base). Toute
 *     route qui a besoin de ces informations reste à sécuriser en phase 1 —
 *     s'appuyer sur des valeurs envoyées par le client revient à n'avoir aucun
 *     contrôle.
 */

export type SessionGuardResult =
  | { ok: true; user: string }
  | { ok: false; response: NextResponse };

export async function requireSession(): Promise<SessionGuardResult> {
  if (!isFrappeServerConfigured()) {
    // Sans URL serveur, la session n'est pas vérifiable. On refuse plutôt que
    // de laisser passer : un contrôle qui ne peut pas s'exécuter doit bloquer.
    console.error(
      "[requireSession] FRAPPE_INTERNAL_URL/FRAPPE_SERVER_URL absent : session invérifiable, requête refusée.",
    );
    return {
      ok: false,
      response: NextResponse.json(
        { error: "auth_unavailable" },
        { status: 503 },
      ),
    };
  }

  try {
    const user = await currentUser();
    if (!user) {
      return {
        ok: false,
        response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
      };
    }
    return { ok: true, user };
  } catch (error) {
    // Cookie `sid` absent, expiré, ou rejeté par Frappe → 401.
    if (error instanceof FrappeServerError) {
      const status = error.status === 401 || error.status === 403 ? 401 : 502;
      return {
        ok: false,
        response: NextResponse.json(
          { error: status === 401 ? "unauthorized" : "auth_backend_unreachable" },
          { status },
        ),
      };
    }
    return {
      ok: false,
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    };
  }
}
