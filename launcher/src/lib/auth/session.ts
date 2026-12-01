import { NextResponse } from "next/server";
import { cache } from "react";
import {
  currentUser,
  requestTenantSite,
  isFrappeServerConfigured,
  FrappeServerError,
} from "@/lib/frappe-server";
import { tenantIdForSite } from "@/lib/tenancy/frappe-target";
import { isDatabaseConfigured } from "@/lib/db/pool";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { isPlanId, planAllows, planOf, type FeatureId, type PlanId } from "@/config/plans";

/**
 * Session serveur : identité Frappe + contexte tenant issu de PostgreSQL.
 *
 * ── Le principe, qui était exactement inversé avant ──────────────────────────
 *
 * Tout ce qui décide d'une autorisation — tenant, rôle, forfait — est lu ICI,
 * côté serveur. Rien de tout cela n'est accepté depuis le client. Les routes
 * n'ont plus à faire confiance à un `isManager` ou un `userPlan` de corps de
 * requête : ces champs sont désormais ignorés partout.
 *
 * ── Chaîne de résolution ─────────────────────────────────────────────────────
 *
 *   cookie `sid` → Frappe (`frappe.auth.get_logged_user`) → e-mail
 *                → user_directory (hors RLS, cf. migration 003) → tenant_id
 *                → withTenant() → ligne `users` + ligne `tenants` sous RLS
 *
 * Frappe reste l'unique autorité sur « qui est connecté » ; PostgreSQL est
 * l'unique autorité sur « à quoi il a droit ».
 */

export interface ServerSession {
  /** Identifiant Frappe (une adresse e-mail). */
  frappeUser: string;
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: "manager" | "employee";
  isManager: boolean;
  plan: PlanId;
  tenantName: string;
  creditsBalance: number;
  creditsIncluded: number;
  maxSeats: number;
  currentPeriodEnd: string | null;
}

export type Guard<T> = { ok: true; session: T } | { ok: false; response: NextResponse };

function deny(error: string, status: number): { ok: false; response: NextResponse } {
  return { ok: false, response: NextResponse.json({ error }, { status }) };
}

/** Identité Frappe seule, sans contexte tenant. */
async function resolveFrappeUser(): Promise<
  { ok: true; user: string } | { ok: false; response: NextResponse }
> {
  if (!isFrappeServerConfigured()) {
    console.error(
      "[session] FRAPPE_INTERNAL_URL/FRAPPE_SERVER_URL absent : session invérifiable.",
    );
    return deny("auth_unavailable", 503);
  }

  try {
    const user = await currentUser();
    if (!user) return deny("unauthorized", 401);
    return { ok: true, user };
  } catch (error) {
    if (error instanceof FrappeServerError) {
      // 401/403 côté Frappe = pas de session. Le reste = Frappe injoignable, ce
      // qui ne doit pas se lire comme « non autorisé ».
      if (error.status === 401 || error.status === 403) return deny("unauthorized", 401);
      return deny("auth_backend_unreachable", 502);
    }
    return deny("unauthorized", 401);
  }
}

/**
 * Résolution de session SANS construire de réponse HTTP.
 *
 * ── Pourquoi cette variante existe ───────────────────────────────────────────
 *
 * `requireSession()` renvoie des `NextResponse`, ce qui est adapté à un route
 * handler mais n'a aucun sens pendant le rendu d'un layout ou d'une page : on n'y
 * renvoie pas une réponse, on rend du JSX. Construire un `NextResponse` dans ce
 * contexte fait échouer le rendu, et Next sert alors sa page d'erreur — un corps
 * vide, sans message en production, et sans trace côté serveur.
 *
 * Les composants serveur doivent donc appeler CETTE fonction ; les route handlers
 * gardent `requireSession()` / `requireManager()` / `requireFeature()`.
 */
/**
 * Session de l'utilisateur, ou `null`. Mémoïsée PAR REQUÊTE.
 *
 * ── Pourquoi la mémoïsation ────────────────────────────────────────────────
 *
 * Le gabarit l'appelle, puis chaque page l'appelle à son tour : la chaîne
 * complète — annuaire hors RLS, résolution du site, jointure users/tenants —
 * partait DEUX fois par rendu. Toute garde ajoutée dans un gabarit serait donc
 * payée deux fois.
 *
 * `cache` de React est à portée de REQUÊTE, jamais de processus : deux
 * visiteurs ne partagent jamais une session. La fonction lit déjà les cookies,
 * elle était donc déjà par requête — la mémoïsation ne change aucune
 * sémantique, elle supprime seulement le doublon.
 *
 * ⚠️  Ne JAMAIS envelopper `requireSession` de la même façon : elle construit
 *     des `NextResponse`, et un objet réponse mémoïsé serait consommé deux
 *     fois. Seule cette variante, qui ne rend que des données, s'y prête.
 */
export const getSessionOrNull = cache(async (): Promise<ServerSession | null> => {
  try {
    const guard = await requireSession();
    return guard.ok ? guard.session : null;
  } catch (error) {
    // Un composant serveur ne doit jamais casser la page à cause de la session :
    // `proxy.ts` filtre déjà les visiteurs anonymes et `RequireAuth` prend le
    // relais côté client.
    console.error("[session] résolution impossible dans un composant serveur", error);
    return null;
  }
});

/**
 * Session complète, sous forme de garde renvoyant une réponse HTTP.
 *
 * ⚠️  Réservé aux ROUTE HANDLERS. Dans un composant serveur (page ou layout),
 *     utiliser `getSessionOrNull()` : voir son commentaire.
 *
 * Un utilisateur authentifié chez Frappe mais absent de PostgreSQL n'a pas de
 * tenant : il est traité comme non provisionné (409), et non comme non
 * authentifié — la distinction compte pour le diagnostic.
 */
export async function requireSession(): Promise<Guard<ServerSession>> {
  if (!isDatabaseConfigured()) {
    console.error("[session] DATABASE_URL absent : contexte tenant introuvable.");
    return deny("database_unavailable", 503);
  }

  const frappe = await resolveFrappeUser();
  if (!frappe.ok) return frappe;

  const email = frappe.user.toLowerCase();

  // Étape 1 — amorçage : la seule lecture hors contexte de tenant.
  const directory = await withoutTenant((tx) =>
    tx.query<{ user_id: string; tenant_id: string }>(
      "SELECT user_id, tenant_id FROM user_directory WHERE email = $1",
      [email],
    ),
  );

  const entry = directory.rows[0];
  if (!entry) {
    // Cas courant et légitime : le compte Administrator de Frappe, ou un
    // utilisateur créé directement dans l'ERP sans passer par l'inscription.
    return deny("tenant_not_provisioned", 409);
  }

  // ── Cohérence entre l'hôte demandé et le tenant de la session ──────────────
  //
  // Chaque entreprise a son sous-domaine. Le cookie `sid` étant posé par Frappe
  // sans attribut `Domain`, il est déjà propre à l'hôte : une session de
  // `acme.localhost` n'est pas transmise à `beta.localhost`. Cette vérification
  // est donc une SECONDE barrière, pas la première.
  //
  // Elle sert dans le cas où la première tombe : un cookie recopié à la main, un
  // reverse proxy mal configuré qui réécrirait le domaine, ou un futur SSO qui
  // élargirait la portée du cookie. Le coût est une lecture d'index ; le défaut
  // qu'elle empêche est un utilisateur consultant l'espace d'un autre client.
  const requestSite = await requestTenantSite();
  if (requestSite) {
    const siteTenant = await tenantIdForSite(requestSite);
    if (siteTenant && siteTenant !== entry.tenant_id) {
      console.error(
        `[session] hôte ${requestSite} (tenant ${siteTenant}) demandé avec une ` +
          `session du tenant ${entry.tenant_id} : refus.`,
      );
      return deny("wrong_tenant_host", 403);
    }
  }

  // Étape 2 — sous RLS : seules les lignes de ce tenant sont visibles.
  const loaded = await withTenant(entry.tenant_id, async (tx) => {
    const { rows } = await tx.query<{
      user_id: string;
      email: string;
      full_name: string;
      role: "manager" | "employee";
      deactivated_at: Date | null;
      tenant_name: string;
      plan: string;
      credits_pool_balance: number;
      credits_included: number;
      max_seats: number;
      current_period_end: Date | null;
    }>(
      `SELECT u.id            AS user_id,
              u.email,
              u.full_name,
              u.role,
              u.deactivated_at,
              t.name          AS tenant_name,
              t.plan,
              t.credits_pool_balance,
              t.credits_included,
              t.max_seats,
              t.current_period_end
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
        WHERE u.id = $1`,
      [entry.user_id],
    );
    return rows[0] ?? null;
  });

  if (!loaded) return deny("tenant_not_provisioned", 409);

  // Un compte désactivé (rétrogradation de forfait, départ) conserve sa session
  // Frappe mais perd l'accès à NØDE OS.
  if (loaded.deactivated_at) return deny("account_deactivated", 403);

  if (!isPlanId(loaded.plan)) {
    // Valeur de plan inconnue en base : refuser plutôt que de deviner des droits.
    console.error(`[session] forfait inconnu en base : ${loaded.plan}`);
    return deny("invalid_plan", 500);
  }

  return {
    ok: true,
    session: {
      frappeUser: frappe.user,
      userId: loaded.user_id,
      tenantId: entry.tenant_id,
      email: loaded.email,
      fullName: loaded.full_name,
      role: loaded.role,
      isManager: loaded.role === "manager",
      plan: loaded.plan,
      tenantName: loaded.tenant_name,
      creditsBalance: loaded.credits_pool_balance,
      creditsIncluded: loaded.credits_included,
      maxSeats: loaded.max_seats,
      currentPeriodEnd: loaded.current_period_end?.toISOString() ?? null,
    },
  };
}

/**
 * Session + rôle Dirigeant.
 *
 * C'est ce qui manquait aux endpoints de facturation et de rechargement de
 * crédits : le masquage était purement visuel côté client, un employé pouvait
 * appeler l'API directement.
 */
export async function requireManager(): Promise<Guard<ServerSession>> {
  const guard = await requireSession();
  if (!guard.ok) return guard;
  if (!guard.session.isManager) {
    return deny("forbidden_manager_only", 403);
  }
  return guard;
}

/**
 * Session + droit d'accès à une fonctionnalité, selon le forfait du tenant.
 *
 * Vérifié à CHAQUE appel, et non seulement à l'affichage du hub : c'est la
 * différence entre un verrou et une décoration.
 */
export async function requireFeature(
  feature: FeatureId,
): Promise<Guard<ServerSession>> {
  const guard = await requireSession();
  if (!guard.ok) return guard;

  const { plan } = guard.session;
  if (!planAllows(plan, feature)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "plan_upgrade_required",
          feature,
          currentPlan: plan,
          currentPlanLabel: planOf(plan).labelFr,
        },
        { status: 403 },
      ),
    };
  }
  return guard;
}
