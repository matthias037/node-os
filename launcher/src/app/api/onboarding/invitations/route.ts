import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { inviteUser, SeatLimitReachedError } from "@/lib/tenancy/provisioning";
import { envoyerInvitation } from "@/lib/mail/invitation";
import { planOf, type PlanId } from "@/config/plans";

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/onboarding/invitations — inviter son équipe pendant que l'espace
 * se prépare.
 *
 * ── Pourquoi cette route existe, alors que /api/tenant/team/invite existe ───
 *
 * L'autre exige une session. Or à cet instant précis le compte vient d'être
 * créé, la file de synchronisation n'a pas encore posé l'utilisateur dans
 * Frappe, et personne ne peut donc être connecté. Attendre la fin du
 * provisionnement pour proposer les invitations, c'est les proposer après que
 * la personne a quitté l'écran.
 *
 * ── Ce qui remplace la session ──────────────────────────────────────────────
 *
 * Le jeton d'onboarding, déjà utilisé par l'écran de suivi. Il vit une heure,
 * n'est connu que de la personne qui vient de s'inscrire, et ne donne accès à
 * rien d'autre qu'à SON tenant — `onboarding_lookup` est un index d'amorçage,
 * hors RLS, précisément pour ce moment où aucun contexte n'existe encore.
 */
export async function POST(request: NextRequest) {
  const limite = await enforceRateLimit("invite", callerIp(request));
  if (limite) return limite;

  const corps = (await request.json().catch(() => ({}))) as {
    token?: string;
    emails?: unknown;
  };
  const token = (corps.token ?? "").trim();
  if (!token) {
    return NextResponse.json({ error: "jeton_manquant" }, { status: 400 });
  }

  const { rows } = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM onboarding_lookup WHERE token = $1 AND expires_at > now()",
      [token],
    ),
  );
  const tenantId = rows[0]?.tenant_id;
  if (!tenantId) {
    return NextResponse.json({ error: "jeton_invalide" }, { status: 410 });
  }

  // Adresses : normalisées, dédoublonnées, plafonnées. Le plafond de SIÈGES est
  // appliqué plus bas par `inviteUser` ; celui-ci ne borne que la taille de la
  // requête.
  const adresses = [
    ...new Set(
      (Array.isArray(corps.emails) ? corps.emails : [])
        .map((e) => String(e).trim().toLowerCase())
        .filter((e) => EMAIL.test(e))
        .slice(0, 20),
    ),
  ];
  if (adresses.length === 0) {
    return NextResponse.json({ invitees: [], ignorees: [] });
  }

  // Le Dirigeant est l'auteur des invitations. Il vient d'être créé, c'est le
  // seul utilisateur du tenant à cet instant.
  const contexte = await withTenant(tenantId, async (tx) => {
    const { rows: u } = await tx.query<{ id: string; full_name: string }>(
      "SELECT id, full_name FROM users WHERE role = 'manager' ORDER BY created_at LIMIT 1",
      [],
    );
    const { rows: t } = await tx.query<{ name: string; plan: string }>(
      "SELECT name, plan FROM tenants WHERE id = $1",
      [tenantId],
    );
    return { manager: u[0], tenant: t[0] };
  });

  if (!contexte.manager || !contexte.tenant) {
    return NextResponse.json({ error: "espace_incomplet" }, { status: 409 });
  }

  const maxSeats = planOf(contexte.tenant.plan as PlanId).maxSeats;
  const base = process.env.NODE_OS_PUBLIC_URL ?? "";

  const invitees: string[] = [];
  const ignorees: string[] = [];

  for (const email of adresses) {
    try {
      const invitation = await inviteUser({
        tenantId,
        invitedBy: contexte.manager.id,
        email,
        role: "employee",
        maxSeats,
      });
      invitees.push(email);
      await envoyerInvitation({
        destinataire: email,
        entreprise: contexte.tenant.name,
        invitePar: contexte.manager.full_name,
        lien: `${base}/register?invitation=${invitation.token}`,
        expiresAt: new Date(invitation.expiresAt),
      });
    } catch (err) {
      // Plafond atteint ou adresse déjà prise : on ÉCARTE et on le dit, plutôt
      // que d'interrompre. Une adresse fautive ne doit pas faire perdre les
      // autres, à un moment où la personne ne reviendra pas réessayer.
      ignorees.push(email);
      if (!(err instanceof SeatLimitReachedError)) {
        console.error("[onboarding] invitation écartée.", err);
      }
    }
  }

  return NextResponse.json({ invitees, ignorees, maxSeats });
}
