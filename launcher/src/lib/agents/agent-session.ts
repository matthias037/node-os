import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { defaultSite, tenantIdForSite } from "@/lib/tenancy/frappe-target";
import { siteFromHost } from "@/lib/tenancy/site-name";
import { isPlanId, planAllows, planOf, type PlanId } from "@/config/plans";
import { pagesRefusees } from "@/lib/tenancy/acces-pages";
import { TOUTES_RESSOURCES, cheminsMasquesParConformite } from "@/config/ressources";
import { agentOf, creditsFor, CONVERSATION_ID, type AgentDefinition } from "@/config/agents";

/**
 * Pont d'identité entre une plateforme d'agents et NØDE OS.
 *
 * ── Le problème que ça résout ───────────────────────────────────────────────
 *
 * `NODE-ai-agent-platform` ne connaît ni les tenants, ni les forfaits, ni les
 * crédits — et il ne DOIT pas les connaître. Les y recopier garantirait la
 * divergence : deux tables de prix, deux notions de forfait, et un client
 * facturé différemment selon la porte par laquelle il entre.
 *
 * Elle reçoit donc d'un utilisateur : un site (le sous-domaine de son
 * entreprise) et un cookie de session Frappe. Elle les présente ici, et reçoit
 * un verdict.
 *
 * ── Pourquoi la session, et non une clé de service ──────────────────────────
 *
 * La plateforme d'agents pourrait porter une clé privilégiée. Ce serait un
 * mauvais échange : cette clé ouvre TOUTE la base d'un client, alors qu'un agent
 * n'a besoin que de ce que son utilisateur peut déjà voir.
 *
 * En passant par la session, l'agent hérite exactement des droits de l'appelant.
 * Un commercial ne peut pas se faire lire la paie par l'agent, et une faille
 * dans la plateforme d'agents ne donne pas plus que ce que la victime avait.
 *
 * C'est aussi ce qui rend l'usurpation de tenant impossible : la session est
 * validée PAR FRAPPE, sur le site demandé. Présenter le site d'un autre client
 * avec sa propre session ne donne rien — Frappe n'y connaît pas cette session.
 */

export interface AgentContext {
  tenantId: string;
  userId: string;
  email: string;
  tenantName: string;
  plan: PlanId;
  planLabel: string;
  role: "manager" | "employee";
  site: string | null;
  creditsBalance: number;
  /**
   * Enveloppe du forfait, pour situer le solde.
   *
   * Un nombre nu (« 340 ») ne dit rien : 340 sur 500 inquiète, 340 sur 3 000
   * rassure. `creditsSnapshot` calculait déjà les deux, mais l'agent ne les
   * recevait pas — il ne pouvait donc répondre qu'à moitié.
   */
  creditsIncluded: number;
  /** Prochain rechargement, en ISO. `null` en Freemium : aucun abonnement. */
  renewsOn: string | null;
  agent: AgentDefinition;
  /** Action nommée par l'appelant, et coût retenu par NØDE OS. */
  action: string | null;
  creditsRequired: number;
  /** Écrans retirés à cette personne par son Dirigeant. Vide pour un Dirigeant. */
  ecransRefuses: EcranRefuse[];
}

/**
 * Écran auquel la personne n'a pas accès, tel que l'agent doit le comprendre.
 *
 * Le `doctype` est ce qui compte : un agent raisonne en documents, pas en URLs.
 * Le `libelle` sert à ce qu'il puisse l'expliquer en français plutôt que de
 * répondre « Sales Invoice n'est pas autorisé ».
 */
export interface EcranRefuse {
  doctype: string;
  libelle: string;
}

export type AgentAuthorization =
  | { ok: true; context: AgentContext }
  | { ok: false; error: string; message: string; status: number };

function deny(
  error: string,
  message: string,
  status: number,
): { ok: false; error: string; message: string; status: number } {
  return { ok: false, error, message, status };
}

/**
 * Qui est derrière ce cookie, sur CE site ?
 *
 * Frappe est la seule autorité sur la validité d'une session — le launcher n'en
 * fabrique ni n'en valide aucune. On lui repose donc la question, en nommant
 * explicitement le site : sans cet en-tête, la requête partirait sur le site par
 * défaut et validerait la session du mauvais client.
 */
async function frappeUserFor(site: string | null, sid: string): Promise<string | null> {
  const base = frappeBaseUrl();
  if (!base) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);

  try {
    const response = await fetch(`${base}/api/method/frappe.auth.get_logged_user`, {
      headers: {
        Accept: "application/json",
        Cookie: `sid=${sid}`,
        ...(site ? { "X-Frappe-Site-Name": site } : {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    const user = body?.message;
    return user && user !== "Guest" ? user : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Autorise — ou refuse — une sollicitation d'agent.
 *
 * Ne débite RIEN : la vérification et le débit sont deux opérations distinctes,
 * pour que l'appelant puisse afficher un refus de forfait sans avoir prélevé de
 * crédits, et pour que le débit reste atomique et idempotent de son côté.
 */
export async function authorizeAgentCall(params: {
  agentId: string;
  /** Action au tarif particulier (ex. `daily_analysis`). */
  action?: string | null;
  /** Hôte d'où vient l'utilisateur, ou nom de site direct. */
  site?: string | null;
  host?: string | null;
  sid: string;
}): Promise<AgentAuthorization> {
  const agentId = params.agentId.trim().toLowerCase();

  // La conversation n'est pas un agent spécialisé : c'est un LLM généraliste,
  // servi par l'orchestrateur du launcher avec sa propre tarification. La router
  // ici produirait un second circuit de facturation pour la même chose.
  if (agentId === CONVERSATION_ID) {
    return deny(
      "not_an_agent",
      "La conversation est un modèle généraliste, pas un agent spécialisé : " +
        "elle passe par /api/conversation/chat.",
      400,
    );
  }

  const agent = agentOf(agentId);
  if (!agent) {
    return deny("unknown_agent", `Agent « ${agentId} » inconnu.`, 404);
  }

  if (!params.sid) {
    return deny("missing_session", "Session absente.", 401);
  }

  // Site explicite, sinon dérivé de l'hôte, sinon site d'héritage.
  const site =
    params.site?.trim().toLowerCase() ||
    siteFromHost(params.host) ||
    defaultSite();

  const email = await frappeUserFor(site, params.sid);
  if (!email) {
    return deny("unauthorized", "Session invalide sur ce site.", 401);
  }

  // Amorçage hors RLS : la seule lecture possible sans contexte de tenant.
  const directory = await withoutTenant((tx) =>
    tx.query<{ user_id: string; tenant_id: string }>(
      "SELECT user_id, tenant_id FROM user_directory WHERE email = $1",
      [email.toLowerCase()],
    ),
  );
  const entry = directory.rows[0];
  if (!entry) {
    return deny(
      "tenant_not_provisioned",
      "Ce compte Frappe n'est rattaché à aucun espace NØDE OS.",
      409,
    );
  }

  // ── Cohérence entre le site demandé et le tenant de la session ────────────
  //
  // Même garde que `requireSession`. Elle ferme le cas où un appelant
  // présenterait une session valide en nommant le site d'un autre client :
  // Frappe le refuserait déjà, mais cette vérification ne coûte qu'une lecture
  // d'index et ne dépend pas du comportement d'un tiers.
  if (site) {
    const siteTenant = await tenantIdForSite(site);
    if (siteTenant && siteTenant !== entry.tenant_id) {
      console.error(
        `[agent] site ${site} (tenant ${siteTenant}) sollicité avec une session ` +
          `du tenant ${entry.tenant_id} : refus.`,
      );
      return deny("wrong_tenant_site", "Site et session incohérents.", 403);
    }
  }

  const loaded = await withTenant(entry.tenant_id, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      full_name: string;
      role: "manager" | "employee";
      deactivated_at: Date | null;
      tenant_name: string;
      plan: string;
      credits_pool_balance: number;
      credits_included: number;
      current_period_end: Date | null;
      frappe_site: string | null;
    }>(
      `SELECT u.email, u.full_name, u.role, u.deactivated_at,
              t.name AS tenant_name, t.plan, t.credits_pool_balance, t.frappe_site,
              -- Deux colonnes de plus dans une requete qui lit DEJA la table
              -- tenants. Appeler creditsSnapshot aurait coute un second
              -- aller-retour PostgreSQL sur le chemin critique, pendant que
              -- l'utilisateur attend sa reponse.
              t.credits_included, t.current_period_end
         FROM users u JOIN tenants t ON t.id = u.tenant_id
        WHERE u.id = $1`,
      [entry.user_id],
    );
    return rows[0] ?? null;
  });

  if (!loaded) {
    return deny("tenant_not_provisioned", "Espace introuvable.", 409);
  }
  if (loaded.deactivated_at) {
    return deny("account_deactivated", "Ce compte est désactivé.", 403);
  }
  if (!isPlanId(loaded.plan)) {
    console.error(`[agent] forfait inconnu en base : ${loaded.plan}`);
    return deny("invalid_plan", "Forfait invalide.", 500);
  }

  // ── Le forfait couvre-t-il le LOGICIEL de cet agent ? ─────────────────────
  //
  // Volontairement la fonctionnalité du logiciel, et non une fonctionnalité
  // « IA » séparée : un client sans l'ERP dans son forfait n'a aucune raison
  // d'accéder à l'agent ERP, même s'il paie l'IA par ailleurs.
  if (!planAllows(loaded.plan, agent.feature)) {
    return deny(
      "plan_upgrade_required",
      `${agent.labelFr} n'est pas inclus dans le forfait ${planOf(loaded.plan).labelFr}.`,
      403,
    );
  }

  // ── Ce que le Dirigeant a retiré à cette personne ──────────────────────────
  //
  // L'agent doit s'y conformer, sans quoi il proposerait à un commercial de
  // passer une écriture comptable dont l'écran lui est masqué — une promesse
  // qu'il ne pourrait pas tenir, et une incohérence visible pour le client.
  //
  // Un Dirigeant n'est jamais restreint : inutile d'interroger la base pour lui.
  const ecransRefuses = await ecransRefusesPour(
    entry.tenant_id,
    entry.user_id,
    loaded.role,
  );

  return {
    ok: true,
    context: {
      tenantId: entry.tenant_id,
      userId: entry.user_id,
      email: loaded.email,
      tenantName: loaded.tenant_name,
      plan: loaded.plan,
      planLabel: planOf(loaded.plan).labelFr,
      role: loaded.role,
      site: loaded.frappe_site ?? site,
      creditsBalance: loaded.credits_pool_balance,
      // Même repli que `creditsSnapshot` : la colonne peut être nulle avant le
      // premier passage de Stripe.
      creditsIncluded: loaded.credits_included ?? planOf(loaded.plan).monthlyCredits,
      // `null` en Freemium, et il doit le rester : inventer une date de
      // rechargement pour un forfait qui n'en a pas serait pire que se taire.
      renewsOn: loaded.current_period_end?.toISOString() ?? null,
      agent,
      action: params.action?.trim().toLowerCase() || null,
      creditsRequired: creditsFor(agent, params.action),
      ecransRefuses,
    },
  };
}

/**
 * Traduit les refus d'écran en doctypes, pour l'agent.
 *
 * Plusieurs écrans peuvent viser le même doctype (l'ERP et le RH partagent des
 * ressources) : on ne retire un doctype que si TOUS les écrans qui l'exposent
 * sont refusés. Retirer au premier refus priverait la personne d'un document
 * qu'elle atteint encore par un autre écran.
 */
async function ecransRefusesPour(
  tenantId: string,
  userId: string,
  role: "manager" | "employee",
): Promise<EcranRefuse[]> {
  // ── Deux sources, pas une ─────────────────────────────────────────────────
  //
  // Le masquage RÉGLEMENTAIRE vaut pour tout le monde, Dirigeant compris : ce
  // n'est pas une question de droits, mais de ce que le produit accepte de
  // mettre entre les mains d'un client. Il était pourtant absent d'ici, et le
  // retour anticipé du Dirigeant l'écartait doublement.
  //
  // Conséquence mesurable : le prompt RH propose `/rh/bulletins-paie`, écran qui
  // répond 404 sous `NODE_OS_MODULES_NON_CONFORMES=masquer`. L'assistant
  // envoyait donc les gens sur une page morte, sans jamais en être informé.
  const refuses = new Set(cheminsMasquesParConformite());

  // Le Dirigeant n'est jamais restreint PAR LUI-MÊME : on évite la requête,
  // mais on garde le masquage réglementaire calculé ci-dessus.
  if (role !== "manager") {
    for (const chemin of await pagesRefusees(tenantId, userId)) refuses.add(chemin);
  }
  if (refuses.size === 0) return [];

  const parDoctype = new Map<string, { total: number; refuses: number; libelle: string }>();
  for (const r of TOUTES_RESSOURCES) {
    const e = parDoctype.get(r.doctype) ?? { total: 0, refuses: 0, libelle: r.libelle };
    e.total += 1;
    if (refuses.has(`${r.base}/${r.slug}`)) e.refuses += 1;
    parDoctype.set(r.doctype, e);
  }

  return [...parDoctype.entries()]
    .filter(([, e]) => e.refuses > 0 && e.refuses === e.total)
    .map(([doctype, e]) => ({ doctype, libelle: e.libelle }));
}
