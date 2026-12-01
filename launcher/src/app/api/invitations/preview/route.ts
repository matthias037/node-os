import { NextResponse, type NextRequest } from "next/server";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { tenantUrl } from "@/lib/tenancy/site-name";

/**
 * POST /api/invitations/preview — à quoi correspond ce lien d'invitation ?
 *
 * ── Pourquoi cet endpoint existe ─────────────────────────────────────────────
 *
 * Sans lui, la personne invitée arrive sur un formulaire qui lui demande un mot
 * de passe sans lui dire QUELLE entreprise elle rejoint ni SOUS QUELLE adresse.
 * Elle n'a alors aucun moyen de distinguer une invitation légitime d'un lien
 * d'hameçonnage — et c'est précisément l'écran où elle choisit un mot de passe.
 *
 * ── Ce qu'il révèle, et pourquoi c'est acceptable ────────────────────────────
 *
 * Le nom de l'entreprise, l'adresse invitée et le rôle. Le jeton fait 256 bits
 * et EST la preuve d'appartenance : quiconque le détient est déjà censé
 * connaître ces informations, puisqu'il a reçu le message d'invitation.
 *
 * Le jeton passe par le CORPS de la requête, jamais par la chaîne de requête :
 * les URL se retrouvent dans les journaux de serveur et l'historique du
 * navigateur.
 *
 * Rate limit par IP, au même titre que l'acceptation : c'est l'autre endroit où
 * une énumération de jetons serait tentée.
 */
export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit("register", callerIp(request));
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as { token?: string };
  const token = body.token?.trim() ?? "";

  if (!token) {
    return NextResponse.json({ error: "Lien d'invitation manquant." }, { status: 400 });
  }

  // Amorçage : l'invité n'a pas de tenant, donc `invitations` lui est invisible
  // sous RLS. `invitation_lookup` (hors RLS, alimenté par trigger) ne rend que
  // le tenant porteur du jeton — rien d'autre.
  const lookup = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM invitation_lookup WHERE token = $1",
      [token],
    ),
  );
  const tenantId = lookup.rows[0]?.tenant_id;

  // Message UNIQUE pour « inconnu », « déjà consommé » et « expiré » : les
  // distinguer indiquerait à un attaquant qu'un jeton a existé.
  const invalid = NextResponse.json(
    { error: "Cette invitation est invalide, déjà utilisée ou expirée." },
    { status: 404 },
  );

  if (!tenantId) return invalid;

  const found = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      role: "manager" | "employee";
      expires_at: Date;
      company_name: string;
      frappe_site: string | null;
    }>(
      `SELECT i.email, i.role, i.expires_at, t.name AS company_name, t.frappe_site
         FROM invitations i
         JOIN tenants t ON t.id = i.tenant_id
        WHERE i.token = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
      [token],
    );
    return rows[0] ?? null;
  });

  if (!found) return invalid;

  return NextResponse.json({
    email: found.email,
    role: found.role,
    companyName: found.company_name,
    expiresAt: found.expires_at.toISOString(),
    // Adresse de connexion de cette entreprise. La donner tout de suite évite
    // que l'invité tente l'adresse racine, où la garde hôte↔tenant le renverrait
    // sans qu'il comprenne pourquoi.
    //
    // `tenantUrl()` et non une concaténation `https://` : en développement le
    // protocole et le port diffèrent, et une adresse codée en dur enverrait
    // l'invité sur un hôte injoignable.
    workspaceUrl: found.frappe_site ? tenantUrl(found.frappe_site, "/login") : null,
  });
}
