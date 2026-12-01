import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { enqueueSync } from "@/lib/frappe-sync/queue";
import { loadRoleCatalog } from "@/lib/tenancy/provisioning";
import { rolesFrappeDe } from "@/lib/tenancy/roles-frappe";
import { planMeets } from "@/config/plans";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * POST /api/settings/team/roles — rôle d'un utilisateur pour un logiciel donné.
 *
 * ── Les quatre défauts corrigés ──────────────────────────────────────────────
 *
 * Cette route était désactivée (503) depuis la phase 0. Elle cumulait :
 *
 *   1. aucune authentification — un `curl` anonyme modifiait n'importe quel rôle ;
 *   2. `isManager` et `userPlan` lus DANS LE CORPS de la requête — le garde-fou
 *      `min_plan` se contournait en envoyant `userPlan: "enterprise"` ;
 *   3. le garde-fou anti-verrouillage admin ne se déclenchait que si
 *      `appKey === "admin"`, valeur que l'interface n'émet jamais ;
 *   4. `planHierarchy[userPlan] || 1` — `freemium` valant 0 (falsy) était
 *      silencieusement traité comme `starter`.
 *
 * Aucune vérification d'appartenance au tenant n'existait : la cible était
 * désignée par un `targetEmail` arbitraire.
 *
 * ── Ce qui les remplace ──────────────────────────────────────────────────────
 *
 *   • `requireManager()` : session serveur, rôle lu en base ;
 *   • la cible est désignée par un `userId` résolu SOUS RLS — un identifiant
 *     appartenant à un autre tenant est simplement introuvable ;
 *   • le forfait vient de `session.plan`, et la comparaison passe par
 *     `planMeets()` (qui utilise `??`) ;
 *   • le catalogue de référence est lu en base, et un rôle hors catalogue est
 *     REFUSÉ au lieu d'échapper au contrôle ;
 *   • l'écriture Frappe passe par la file de synchro, avec `/api/resource/User`
 *     — `frappe.client.set_value` n'est pas whitelisté (HTTP 403 vérifié).
 */
export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const body = (await request.json().catch(() => ({}))) as {
    targetUserId?: string;
    appKey?: string;
    newFrappeRole?: string;
    // `isManager`, `userPlan` et `targetEmail` sont IGNORÉS s'ils sont envoyés :
    // c'étaient les vecteurs de contournement.
  };

  const targetUserId = body.targetUserId?.trim() ?? "";
  const appKey = body.appKey?.trim() ?? "";
  const newFrappeRole = body.newFrappeRole?.trim() ?? "";

  if (!targetUserId || !appKey || !newFrappeRole) {
    return NextResponse.json({ error: "Paramètres manquants." }, { status: 400 });
  }

  // Un identifiant malformé est une erreur du CLIENT, pas du serveur.
  //
  // Sans cette validation, la valeur partait telle quelle dans un `WHERE id = $1`
  // sur une colonne `uuid` : PostgreSQL lève `invalid input syntax for type uuid`,
  // l'exception remonte au catch générique et l'appelant reçoit un 500. Constaté
  // en testant l'interface de gestion d'équipe, qui envoyait des identifiants
  // factices (`usr_emp_1`).
  if (!UUID_PATTERN.test(targetUserId)) {
    return NextResponse.json(
      { error: "invalid_user_id", message: "Identifiant d'utilisateur invalide." },
      { status: 400 },
    );
  }

  // ── Garde-fou 2 : le forfait autorise-t-il ce rôle ? ───────────────────────
  const catalog = await loadRoleCatalog();
  const entry = catalog.find(
    (c) => c.appKey === appKey && c.frappeRole === newFrappeRole,
  );

  if (!entry) {
    // Refus explicite. L'ancienne implémentation ne testait le forfait que
    // « si le rôle figure au catalogue » — un rôle inconnu passait donc sans
    // aucun contrôle.
    return NextResponse.json(
      { error: `Rôle inconnu au catalogue : ${appKey} / ${newFrappeRole}.` },
      { status: 400 },
    );
  }

  if (!planMeets(session.plan, entry.minPlan)) {
    return NextResponse.json(
      {
        error: "plan_upgrade_required",
        message: `Ce rôle nécessite le forfait ${entry.minPlan}. Votre forfait actuel est ${session.plan}.`,
      },
      { status: 403 },
    );
  }

  try {
    const result = await withTenant(session.tenantId, async (tx) => {
      // La cible est cherchée SOUS RLS : un utilisateur d'un autre tenant est
      // introuvable, sans qu'aucune comparaison de tenant_id soit à écrire ici.
      const target = await tx.query<{
        id: string;
        email: string;
        role: "manager" | "employee";
      }>(
        "SELECT id, email, role FROM users WHERE id = $1 AND deactivated_at IS NULL",
        [targetUserId],
      );
      const user = target.rows[0];
      if (!user) return { notFound: true as const };

      // ── Garde-fou 1 : anti-verrouillage administrateur ──────────────────────
      // Un Dirigeant ne doit pas pouvoir se retirer son propre accès
      // d'administration. Le contrôle porte sur l'état réel (le rôle de la cible
      // en base), et non sur un `appKey === "admin"` que rien n'émettait.
      if (user.role === "manager" && user.id === session.userId) {
        const managerRoles = catalog.filter(
          (c) => c.appKey === appKey && c.frappeRole.endsWith("Manager"),
        );
        const losesManagement =
          managerRoles.length > 0 && !newFrappeRole.endsWith("Manager");

        if (losesManagement) {
          return { selfDemotion: true as const };
        }
      }

      await tx.query(
        `INSERT INTO user_app_roles (user_id, tenant_id, app_key, frappe_role, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (user_id, app_key)
           DO UPDATE SET frappe_role = EXCLUDED.frappe_role,
                         updated_by  = EXCLUDED.updated_by,
                         updated_at  = now()`,
        [user.id, session.tenantId, appKey, newFrappeRole, session.userId],
      );

      // L'ensemble complet des rôles est recalculé : l'API Frappe remplace la
      // table enfant `roles` en entier, donc un envoi partiel effacerait le reste.
      const all = await tx.query<{ frappe_role: string }>(
        "SELECT frappe_role FROM user_app_roles WHERE user_id = $1",
        [user.id],
      );
      //
      // ⚠️  Avec ce que ces rôles IMPLIQUENT (13/10/2026). Les rôles choisis
      //     partaient tels quels : un membre nommé « Responsable » perdait le
      //     droit de créer un client ou de lire une tâche, que son rôle de la
      //     veille lui donnait — voir `lib/tenancy/roles-frappe.ts`.
      const frappeRoles = rolesFrappeDe(
        all.rows.map((r) => r.frappe_role),
        user.role,
      );

      await enqueueSync(tx, {
        tenantId: session.tenantId,
        userId: user.id,
        operation: "update_app_roles",
        payload: { email: user.email, roles: frappeRoles },
      });

      return { ok: true as const, email: user.email };
    });

    if ("notFound" in result) {
      return NextResponse.json(
        { error: "Utilisateur introuvable dans votre entreprise." },
        { status: 404 },
      );
    }
    if ("selfDemotion" in result) {
      return NextResponse.json(
        {
          error:
            "Vous ne pouvez pas retirer votre propre rôle d'administration. Demandez à un autre Dirigeant de le faire.",
        },
        { status: 403 },
      );
    }

    return NextResponse.json({
      success: true,
      message: `Rôle mis à jour pour ${appKey} : ${newFrappeRole}. La synchronisation avec l'ERP est en cours.`,
      updatedRole: { appKey, frappeRole: newFrappeRole },
    });
  } catch (error) {
    console.error("[Roles API]", error);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour des rôles." },
      { status: 500 },
    );
  }
}
