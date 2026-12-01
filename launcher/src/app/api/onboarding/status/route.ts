import { NextResponse, type NextRequest } from "next/server";
import { withoutTenant, withTenant } from "@/lib/db/tenant";
import { isDatabaseConfigured } from "@/lib/db/pool";
import { planOf, isPlanId } from "@/config/plans";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { planIncludesErpnext } from "@/lib/tenancy/site-apps";

/**
 * GET /api/onboarding/status?token=… — avancement du provisionnement.
 *
 * ── Pourquoi un jeton et non la session ──────────────────────────────────────
 *
 * À la fin du tunnel d'inscription, l'utilisateur ne peut PAS encore se
 * connecter : c'est Frappe qui délivre la session, et son compte n'y existe pas
 * tant que la file de synchronisation n'a pas abouti. Il n'y a donc aucune
 * session sur laquelle s'appuyer, alors même que c'est le moment où il a le plus
 * besoin de savoir où en est son espace.
 *
 * D'où ce jeton opaque de 256 bits, émis par l'inscription, valable une heure, et
 * porté par la ligne du tenant. Même logique que `invitation_lookup` : le
 * connaître est la preuve d'autorisation.
 *
 * ── Ce que la réponse expose, et ce qu'elle n'expose pas ─────────────────────
 *
 * Uniquement l'état d'avancement et ce que l'utilisateur vient lui-même de
 * saisir. Aucune donnée d'un autre tenant, aucun secret, aucun identifiant
 * interne exploitable.
 */

/** Étape présentée à l'utilisateur, dans l'ordre où elle se déroule. */
interface ProvisioningStep {
  key: string;
  label: string;
  status: "done" | "pending" | "failed";
  detail?: string;
}

export async function GET(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: "database_unavailable" }, { status: 503 });
  }

  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return NextResponse.json(
      { error: "missing_token", message: "Jeton de suivi manquant." },
      { status: 400 },
    );
  }

  // Résolution hors contexte de tenant : l'appelant n'a pas de session.
  //
  // ⚠️  La lecture passe par `onboarding_lookup`, PAS par `tenants` — cette
  //     dernière est protégée par RLS avec FORCE, donc une requête sans contexte
  //     y renvoie zéro ligne. C'est le même amorçage que `invitation_lookup` :
  //     détenir le jeton EST l'autorisation.
  const found = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM onboarding_lookup WHERE token = $1 AND expires_at > now()",
      [token],
    ),
  );

  const tenantId = found.rows[0]?.tenant_id;
  if (!tenantId) {
    // Jeton inconnu ou expiré : message unique, pour ne pas permettre de
    // distinguer les deux cas.
    return NextResponse.json(
      { error: "invalid_token", message: "Ce lien de suivi n'est plus valide." },
      { status: 404 },
    );
  }

  const snapshot = await withTenant(tenantId, async (tx) => {
    const tenant = await tx.query<{
      name: string;
      plan: string;
      frappe_company: string | null;
      onboarding_completed_at: Date | null;
      credits_pool_balance: number;
      max_seats: number;
      frappe_site: string | null;
    }>(
      `SELECT name, plan, frappe_company, onboarding_completed_at,
              credits_pool_balance, max_seats, frappe_site
         FROM tenants WHERE id = $1`,
      [tenantId],
    );

    const manager = await tx.query<{
      email: string;
      frappe_synced: boolean;
    }>(
      "SELECT email, frappe_synced FROM users WHERE role = 'manager' ORDER BY created_at LIMIT 1",
    );

    const queue = await tx.query<{ status: string; last_error: string | null }>(
      `SELECT status, last_error FROM frappe_sync_queue
        WHERE operation = 'provision_tenant'
        ORDER BY created_at DESC LIMIT 1`,
    );

    const modules = await tx.query<{ app_key: string }>(
      "SELECT app_key FROM tenant_modules ORDER BY app_key",
    );

    const invitations = await tx.query<{ email: string; accepted_at: Date | null }>(
      "SELECT email, accepted_at FROM invitations ORDER BY created_at",
    );

    return {
      tenant: tenant.rows[0],
      manager: manager.rows[0],
      queue: queue.rows[0],
      modules: modules.rows.map((r) => r.app_key),
      invitations: invitations.rows,
    };
  });

  if (!snapshot.tenant) {
    return NextResponse.json({ error: "invalid_token" }, { status: 404 });
  }

  // Le forfait décide de ce que le provisionnement a réellement à faire.
  const withErpnext =
    isPlanId(snapshot.tenant.plan) && planIncludesErpnext(snapshot.tenant.plan);

  const queueStatus = snapshot.queue?.status;
  const provisioned = snapshot.tenant.onboarding_completed_at !== null;
  const failed = queueStatus === "failed";

  // Les étapes sont dérivées de l'ÉTAT RÉEL, pas d'une progression simulée :
  // chacune reflète une ligne effectivement écrite en base ou dans l'ERP.
  const steps: ProvisioningStep[] = [
    {
      key: "workspace",
      label: "Espace de travail créé",
      status: "done",
      detail: snapshot.tenant.name,
    },
    {
      key: "site",
      label: "Adresse dédiée réservée",
      // La création du site est ce qui prend le plus de temps (~35 s mesurées) :
      // l'annoncer comme une étape à part entière évite que l'attente passe pour
      // un blocage.
      status: snapshot.tenant.frappe_site ? "done" : failed ? "failed" : "pending",
      detail: snapshot.tenant.frappe_site ?? undefined,
    },
    // Étape présentée UNIQUEMENT si le forfait comprend l'ERP.
    //
    // Un client Freemium n'a ni ERPNext installé ni société à y créer : lui
    // annoncer « Société créée dans l'ERP » lui faisait attendre — et payer du
    // temps de provisionnement pour — un logiciel auquel il n'a pas droit.
    ...(withErpnext
      ? [
          {
            key: "company",
            label: "Société créée dans l'ERP",
            status: (snapshot.tenant.frappe_company
              ? "done"
              : failed
                ? "failed"
                : "pending") as ProvisioningStep["status"],
            detail: snapshot.tenant.frappe_company ?? undefined,
          },
        ]
      : []),
    {
      key: "account",
      label: "Accès aux logiciels activés",
      status: snapshot.manager?.frappe_synced ? "done" : failed ? "failed" : "pending",
    },
    {
      key: "modules",
      label: "Logiciels configurés",
      status: provisioned ? "done" : failed ? "failed" : "pending",
      detail:
        snapshot.modules.length > 0
          ? `${snapshot.modules.length} logiciel(s)`
          : "aucun logiciel sélectionné",
    },
  ];

  if (snapshot.invitations.length > 0) {
    steps.push({
      key: "invitations",
      label: "Invitations préparées",
      status: "done",
      detail: `${snapshot.invitations.length} collaborateur(s)`,
    });
  }

  return NextResponse.json(
    {
      ready: provisioned && Boolean(snapshot.manager?.frappe_synced),
      failed,
      // Message d'échec volontairement générique côté client : le détail
      // technique reste dans les logs et dans la file, pas dans la réponse.
      failureHint: failed
        ? "La configuration automatique de vos logiciels a échoué. Notre équipe en est informée ; votre espace et vos données sont intacts."
        : undefined,
      steps,
      tenant: {
        name: snapshot.tenant.name,
        planLabel: isPlanId(snapshot.tenant.plan)
          ? planOf(snapshot.tenant.plan).labelFr
          : snapshot.tenant.plan,
        credits: snapshot.tenant.credits_pool_balance,
        maxSeats: snapshot.tenant.max_seats,
        // Adresse personnalisée de l'entreprise. C'est par là que ses membres
        // entrent : la session Frappe est liée au site, donc au sous-domaine.
        site: snapshot.tenant.frappe_site,
        url: snapshot.tenant.frappe_site
          ? tenantUrl(snapshot.tenant.frappe_site, "/login")
          : null,
      },
      modules: snapshot.modules,
      invitations: snapshot.invitations.map((i) => ({
        email: i.email,
        accepted: i.accepted_at !== null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
